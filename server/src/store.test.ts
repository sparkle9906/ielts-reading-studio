import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { mergeDoc } from "../../web/src/core/merge.ts";
import { emptyDoc } from "../../web/src/core/parse.ts";
import type { Passage } from "../../web/src/types/domain.ts";
import { isAnthropicBase, sanitizeApiKey } from "./ai.ts";
import { GenerateJobManager } from "./jobs.ts";
import { PushScheduler } from "./scheduler.ts";
import { CloudStore } from "./store.ts";

function samplePassage(id: string): Passage {
  return {
    id,
    date: "2026-12-12",
    titleEn: `Sample ${id}`,
    titleZh: "示例",
    suggestedMinutes: 15,
    difficulty: "passage-1",
    paragraphs: [{ label: "A", en: "Alpha text.", zh: "甲" }],
    groups: [
      {
        kind: "true-false",
        reuse: false,
        questions: [{ number: 1, stemEn: "Claim", stemZh: "", answer: "TRUE", explanation: "Exact." }],
      },
    ],
    vocab: [],
    patterns: [],
  };
}

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ielts-server-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("CloudStore & merge semantics", () => {
  it("enforces optimistic locking revision and resolves tombstone + settingsUpdatedAt", async () => {
    const dir = createTempDir();
    const store = new CloudStore(dir);
    expect(store.getSnapshot().revision).toBe(0);

    const doc1 = emptyDoc();
    doc1.passages = [samplePassage("p-1"), samplePassage("p-2")];
    doc1.settings.bot.pushTime = "08:00";
    doc1.settingsUpdatedAt = 1000;

    const push1 = await store.applySync({ baseRevision: 0, doc: doc1 });
    assert.equal(push1.ok, true);
    expect(push1.state.revision).toBe(1);

    // Outdated client gets 409 conflict
    const stalePush = await store.applySync({ baseRevision: 0, doc: emptyDoc() });
    assert.equal(stalePush.ok, false);
    expect(stalePush.conflict).toBe(true);
    expect(stalePush.state.revision).toBe(1);

    // Client B deletes p-2 and updates pushTime later
    const clientB = emptyDoc();
    clientB.passages = [samplePassage("p-1")];
    clientB.deletedPassages = { "p-2": 2500 };
    clientB.settings.bot.pushTime = "21:30";
    clientB.settingsUpdatedAt = 3000;

    const merged = mergeDoc(push1.state.doc, clientB);
    expect(merged.passages.map((p) => p.id)).toEqual(["p-1"]);
    expect(merged.deletedPassages["p-2"]).toBe(2500);
    expect(merged.settings.bot.pushTime).toBe("21:30");

    // Verify daily backup file was written
    const backups = fs.readdirSync(path.join(dir, "backups"));
    expect(backups.length).toBe(1);
  });

  it("sanitizes zombie active drafts and protects completed attempts from stale client pushes", async () => {
    const dir = createTempDir();
    const store = new CloudStore(dir);
    const passage = samplePassage("g-cloud-1");
    const initDoc = emptyDoc();
    initDoc.passages = [passage];
    initDoc.progress["g-cloud-1"] = {
      active: null,
      activeClearedAt: "2026-12-12T12:13:17Z",
      attempts: [
        {
          id: "att-done",
          completedAt: "2026-12-12T12:13:17Z",
          answers: { 1: "TRUE" },
          elapsedSec: 120,
          correct: 1,
          total: 1,
          errorTags: {},
        },
      ],
    };
    await store.applySync({ baseRevision: 0, doc: initDoc });

    // Stale client based on revision 1 accidentally omits att-done and sends an older active draft
    const stalePayload = emptyDoc();
    stalePayload.passages = [passage];
    stalePayload.progress["g-cloud-1"] = {
      active: { answers: { 1: "FALSE" }, flags: [], elapsedSec: 50, startedAt: "2026-12-12T11:50:00Z" },
      attempts: [],
    };
    const push2 = await store.applySync({ baseRevision: 1, doc: stalePayload });
    assert.equal(push2.ok, true);
    const saved = push2.state.doc.progress["g-cloud-1"];
    expect(saved?.active).toBeNull();
    expect(saved?.attempts).toHaveLength(1);
    expect(saved?.attempts[0]?.id).toBe("att-done");
    expect(saved?.attempts[0]?.correct).toBe(1);
  });

  it("auto-generates daily passage into store, backs off for 30m on failure, and resets on settings update", async () => {
    const dir = createTempDir();
    const store = new CloudStore(dir);

    let genCalls = 0;
    let shouldFail = true;
    const scheduler = new PushScheduler(store, async () => {
      genCalls += 1;
      if (shouldFail) {
        throw new Error("unknown provider for model grok-4.7");
      }
      return samplePassage("g-daily-1");
    });

    const doc = emptyDoc();
    doc.settingsUpdatedAt = 1000;
    doc.settings.bot = {
      enabled: true,
      pushTime: "00:00",
      timezone: "Asia/Shanghai",
      chatId: "",
    };
    await store.applySync({ baseRevision: 0, doc });

    // 1. First tick fails without throwing
    await scheduler.tick(10_000);
    expect(genCalls).toBe(1);
    expect(store.getSnapshot().doc.passages).toHaveLength(0);

    // 2. Within 30m backoff window: skipped
    await scheduler.tick(10_000 + 5 * 60_000);
    expect(genCalls).toBe(1);

    // 3. After 30m: retries once (2/2)
    await scheduler.tick(10_000 + 31 * 60_000);
    expect(genCalls).toBe(2);

    // 4. Reached daily limit (2/2): skipped even after another 30m
    await scheduler.tick(10_000 + 62 * 60_000);
    expect(genCalls).toBe(2);

    // 5. Updating settings resets backoff and allows immediate generation into library
    shouldFail = false;
    await store.mutateState((cur) => ({
      ...cur,
      doc: { ...cur.doc, settingsUpdatedAt: 2000 },
    }));
    await scheduler.tick(10_000 + 63 * 60_000);
    expect(genCalls).toBe(3);
    const snap = store.getSnapshot();
    expect(snap.doc.passages.some((p) => p.id === "g-daily-1")).toBe(true);
    expect(snap.lastAutoPushDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    // 6. Same day second tick is deduplicated
    await scheduler.tick(10_000 + 64 * 60_000);
    expect(genCalls).toBe(3);

    // Anthropic endpoint detection & x-api-key extraction
    expect(isAnthropicBase("https://api.anthropic.com")).toBe(true);
    expect(isAnthropicBase("https://api.openai.com/v1")).toBe(false);
    expect(
      sanitizeApiKey(
        "curl https://api.anthropic.com/v1/messages -H 'x-api-key: sk-ant-test-123'",
      ),
    ).toBe("sk-ant-test-123");
  });

  it("GenerateJobManager manages lifecycle, deduplication, cancel and error states", async () => {
    const dir = createTempDir();
    const store = new CloudStore(dir);

    let resolveFirst!: (p: Passage) => void;
    let calls = 0;
    const manager = new GenerateJobManager(store, async (_settings, _opts, signal) => {
      calls += 1;
      return new Promise<Passage>((resolve, reject) => {
        if (signal) {
          signal.addEventListener("abort", () => reject(new Error("已取消请求")), { once: true });
        }
        resolveFirst = resolve;
      });
    });

    const job1 = manager.start({});
    expect(job1.status).toBe("running");
    expect(calls).toBe(1);

    // Concurrent start reuses the running job
    const jobDup = manager.start({});
    expect(jobDup.id).toBe(job1.id);
    expect(calls).toBe(1);

    const p1 = samplePassage("g-job-1");
    resolveFirst(p1);
    await new Promise((r) => setTimeout(r, 20));

    const doneJob = manager.getById(job1.id);
    expect(doneJob?.status).toBe("done");
    expect(doneJob?.passage?.id).toBe("g-job-1");
    expect(store.getSnapshot().revision).toBe(1);
    expect(store.getSnapshot().doc.passages.some((p) => p.id === "g-job-1")).toBe(true);

    // Cancel running job aborts and prevents store mutation
    let aborted = false;
    const cancelMgr = new GenerateJobManager(store, async (_settings, _opts, signal) => {
      return new Promise<Passage>((_resolve, reject) => {
        signal?.addEventListener("abort", () => {
          aborted = true;
          reject(new Error("已取消请求"));
        });
      });
    });
    const job2 = cancelMgr.start({});
    const cancelled = cancelMgr.cancel(job2.id);
    expect(cancelled?.status).toBe("cancelled");
    expect(aborted).toBe(true);
    await new Promise((r) => setTimeout(r, 20));
    expect(store.getSnapshot().revision).toBe(1);

    // Error propagation
    const errMgr = new GenerateJobManager(store, async () => {
      throw new Error("upstream 502 error");
    });
    const job3 = errMgr.start({});
    await new Promise((r) => setTimeout(r, 20));
    const failed = errMgr.getById(job3.id);
    expect(failed?.status).toBe("error");
    expect(failed?.error).toContain("upstream 502 error");
  });
});
