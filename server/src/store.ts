import fs from "node:fs";
import path from "node:path";
import { grade, wordCount } from "../../web/src/core/grade.ts";
import { mergePassageTranslations, sanitizeProgressEntry } from "../../web/src/core/merge.ts";
import { emptyDoc, parseDoc } from "../../web/src/core/parse.ts";
import type { Doc, Passage } from "../../web/src/types/domain.ts";

export type CloudState = {
  revision: number;
  updatedAt: number;
  lastAutoPushDate: string;
  doc: Doc;
};

export type SyncPushInput = {
  baseRevision: number;
  doc: Doc;
  force?: boolean;
};

export type SyncPushResult =
  | { ok: true; state: CloudState }
  | { ok: false; conflict: true; state: CloudState };

function writeAtomicJson(targetPath: string, payload: unknown): void {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), "utf-8");
  fs.renameSync(tmpPath, targetPath);
}

function hasOverLimitCompletionAnswer(passage: Passage): boolean {
  for (const g of passage.groups) {
    if (g.kind === "completion" && g.wordLimit != null) {
      for (const q of g.questions) {
        if (wordCount(q.answer) > g.wordLimit) return true;
      }
    }
  }
  return false;
}

function stabilizeIncomingDoc(currentDoc: Doc, incomingDoc: Doc): Doc {
  const curPassageById = new Map(currentDoc.passages.map((p) => [p.id, p]));
  const passages = incomingDoc.passages.map((p) => {
    const curP = curPassageById.get(p.id);
    if (!curP) return p;
    const picked =
      hasOverLimitCompletionAnswer(p) && !hasOverLimitCompletionAnswer(curP) ? curP : p;
    const other = picked === curP ? p : curP;
    return mergePassageTranslations(picked, other);
  });
  const passageById = new Map(passages.map((p) => [p.id, p]));

  const progress = { ...incomingDoc.progress };
  for (const [passageId, curEntry] of Object.entries(currentDoc.progress)) {
    if (incomingDoc.deletedPassages[passageId] !== undefined) continue;
    const target = progress[passageId];
    if (!target) {
      if (curEntry.attempts.length > 0 || curEntry.activeClearedAt) {
        progress[passageId] = curEntry;
      }
      continue;
    }
    const existingIds = new Set(target.attempts.map((a) => a.id));
    const missingAttempts = curEntry.attempts.filter((a) => !existingIds.has(a.id));
    if (missingAttempts.length > 0) {
      progress[passageId] = {
        ...target,
        attempts: [...target.attempts, ...missingAttempts].sort((a, b) =>
          a.completedAt.localeCompare(b.completedAt),
        ),
      };
    }
  }

  for (const [passageId, entry] of Object.entries(progress)) {
    progress[passageId] = sanitizeProgressEntry(entry, passageById.get(passageId));
  }

  return {
    ...incomingDoc,
    passages,
    progress,
  };
}

export class CloudStore {
  private readonly filePath: string;
  private readonly backupDir: string;
  private state: CloudState;
  private lockQueue: Promise<unknown> = Promise.resolve();

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, "cloud-state.json");
    this.backupDir = path.join(dataDir, "backups");
    this.state = this.loadInitial();
  }

  private loadInitial(): CloudState {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = JSON.parse(fs.readFileSync(this.filePath, "utf-8")) as Record<string, unknown>;
        return {
          revision: typeof raw.revision === "number" ? raw.revision : 0,
          updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : Date.now(),
          lastAutoPushDate: typeof raw.lastAutoPushDate === "string" ? raw.lastAutoPushDate : "",
          doc: parseDoc(raw.doc),
        };
      }
    } catch {
      // Fall back to clean empty state if corrupted
    }
    const fresh: CloudState = {
      revision: 0,
      updatedAt: Date.now(),
      lastAutoPushDate: "",
      doc: emptyDoc(),
    };
    this.persist(fresh);
    return fresh;
  }

  private persist(next: CloudState): void {
    writeAtomicJson(this.filePath, next);
    this.writeDailyBackup(next);
  }

  private writeDailyBackup(next: CloudState): void {
    try {
      fs.mkdirSync(this.backupDir, { recursive: true });
      const dateStr = new Date().toISOString().slice(0, 10);
      const snapshotPath = path.join(this.backupDir, `${dateStr}.json`);
      writeAtomicJson(snapshotPath, next);

      // Retain only most recent 14 daily snapshots
      const files = fs
        .readdirSync(this.backupDir)
        .filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f))
        .sort();
      while (files.length > 14) {
        const oldest = files.shift();
        if (oldest) fs.unlinkSync(path.join(this.backupDir, oldest));
      }
    } catch {
      // Non-fatal backup failure
    }
  }

  getSnapshot(): CloudState {
    return this.state;
  }

  private runExclusive<T>(fn: () => Promise<T> | T): Promise<T> {
    const run = this.lockQueue.then(fn, fn);
    this.lockQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async applySync(input: SyncPushInput): Promise<SyncPushResult> {
    return this.runExclusive(() => {
      if (!input.force && input.baseRevision !== this.state.revision) {
        return { ok: false, conflict: true, state: this.state };
      }

      const parsedDoc = parseDoc(input.doc);
      const nextDoc = input.force ? parsedDoc : stabilizeIncomingDoc(this.state.doc, parsedDoc);

      const next: CloudState = {
        ...this.state,
        revision: this.state.revision + 1,
        updatedAt: Date.now(),
        doc: nextDoc,
      };
      this.state = next;
      this.persist(next);
      return { ok: true, state: next };
    });
  }

  async mutateState(
    mutator: (current: CloudState) => CloudState | Promise<CloudState>,
  ): Promise<CloudState> {
    return this.runExclusive(async () => {
      const updated = await mutator(this.state);
      const next: CloudState = {
        ...updated,
        revision: this.state.revision + 1,
        updatedAt: Date.now(),
      };
      this.state = next;
      this.persist(next);
      return next;
    });
  }
}
