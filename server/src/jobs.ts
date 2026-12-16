import crypto from "node:crypto";
import type { Passage, Settings } from "../../web/src/types/domain.ts";
import { generatePassageWithOptions, type GenerateOptions } from "./ai.ts";
import type { CloudStore } from "./store.ts";

export type GenerateJobStatus = "running" | "done" | "error" | "cancelled";

export type GenerateJob = {
  id: string;
  status: GenerateJobStatus;
  createdAt: number;
  updatedAt: number;
  finishedAt?: number;
  passage?: Passage;
  error?: string;
  revision?: number;
};

export type PassageGeneratorFn = (
  settings: Settings,
  options?: GenerateOptions,
  signal?: AbortSignal,
) => Promise<Passage>;

export function mergeAISettings(
  base: Settings,
  override?: Partial<Settings> | null,
): Settings {
  if (!override) return base;
  const next: Settings = { ...base };
  if (override.apiBase !== undefined) next.apiBase = override.apiBase;
  if (override.model !== undefined) next.model = override.model;
  if (override.apiKey !== undefined) next.apiKey = override.apiKey;
  if (override.apiMode !== undefined) next.apiMode = override.apiMode;
  if (override.reasoningEffort !== undefined) next.reasoningEffort = override.reasoningEffort;
  return next;
}

const MAX_JOB_HISTORY = 20;

export class GenerateJobManager {
  private jobs = new Map<string, GenerateJob>();
  private controllers = new Map<string, AbortController>();
  private latestJobId: string | null = null;
  private store: CloudStore;
  private generator: PassageGeneratorFn;

  constructor(store: CloudStore, generator: PassageGeneratorFn = generatePassageWithOptions) {
    this.store = store;
    this.generator = generator;
  }

  getLatest(): GenerateJob | null {
    if (!this.latestJobId) return null;
    return this.jobs.get(this.latestJobId) ?? null;
  }

  getById(id: string): GenerateJob | null {
    return this.jobs.get(id) ?? null;
  }

  start(options: GenerateOptions = {}, settingsOverride?: Partial<Settings> | null): GenerateJob {
    const running = this.findRunningJob();
    if (running) {
      return running;
    }

    const now = Date.now();
    const id = crypto.randomUUID();
    const job: GenerateJob = {
      id,
      status: "running",
      createdAt: now,
      updatedAt: now,
    };
    this.jobs.set(id, job);
    this.latestJobId = id;
    this.pruneOldJobs();

    const controller = new AbortController();
    this.controllers.set(id, controller);

    const baseSettings = this.store.getSnapshot().doc.settings;
    const effectiveSettings = mergeAISettings(baseSettings, settingsOverride);

    void this.runJob(id, effectiveSettings, options, controller);
    return job;
  }

  cancel(id: string): GenerateJob | null {
    const job = this.jobs.get(id);
    if (!job) return null;
    if (job.status !== "running") {
      return job;
    }
    const now = Date.now();
    job.status = "cancelled";
    job.updatedAt = now;
    job.finishedAt = now;
    const controller = this.controllers.get(id);
    this.controllers.delete(id);
    controller?.abort();
    return job;
  }

  private findRunningJob(): GenerateJob | null {
    if (this.latestJobId) {
      const latest = this.jobs.get(this.latestJobId);
      if (latest?.status === "running") return latest;
    }
    for (const job of this.jobs.values()) {
      if (job.status === "running") return job;
    }
    return null;
  }

  private async runJob(
    id: string,
    settings: Settings,
    options: GenerateOptions,
    controller: AbortController,
  ): Promise<void> {
    try {
      const passage = await this.generator(settings, options, controller.signal);
      if (controller.signal.aborted) {
        return;
      }
      const snapshot = await this.store.mutateState((cur) => {
        const nextDeleted = { ...cur.doc.deletedPassages };
        delete nextDeleted[passage.id];
        return {
          ...cur,
          doc: {
            ...cur.doc,
            passages: [passage, ...cur.doc.passages.filter((p) => p.id !== passage.id)],
            deletedPassages: nextDeleted,
          },
        };
      });
      const job = this.jobs.get(id);
      if (job && job.status === "running") {
        const now = Date.now();
        job.status = "done";
        job.updatedAt = now;
        job.finishedAt = now;
        job.passage = passage;
        job.revision = snapshot.revision;
      }
    } catch (err) {
      const job = this.jobs.get(id);
      if (!job || job.status === "cancelled" || controller.signal.aborted) {
        return;
      }
      const now = Date.now();
      job.status = "error";
      job.updatedAt = now;
      job.finishedAt = now;
      job.error = err instanceof Error ? err.message : String(err);
    } finally {
      this.controllers.delete(id);
    }
  }

  private pruneOldJobs(): void {
    if (this.jobs.size <= MAX_JOB_HISTORY) return;
    for (const [id, job] of this.jobs) {
      if (this.jobs.size <= MAX_JOB_HISTORY) break;
      if (id !== this.latestJobId && job.status !== "running") {
        this.jobs.delete(id);
      }
    }
  }
}
