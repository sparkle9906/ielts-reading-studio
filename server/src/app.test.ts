import fs from "node:fs";
import type http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { emptyDoc } from "../../web/src/core/parse.ts";
import type { Passage } from "../../web/src/types/domain.ts";
import { createAppServer } from "./app.ts";
import { GenerateJobManager } from "./jobs.ts";
import { CloudStore } from "./store.ts";

function samplePassage(id: string): Passage {
  return {
    id,
    date: "2026-12-15",
    titleEn: `Sample ${id}`,
    titleZh: "示例文章",
    suggestedMinutes: 20,
    difficulty: "passage-2",
    paragraphs: [{ label: "A", en: "Alpha evidence text.", zh: "示例译文。" }],
    groups: [
      {
        kind: "true-false",
        reuse: false,
        questions: [{ number: 1, stemEn: "Claim", stemZh: "陈述", answer: "TRUE", explanation: "Exact." }],
      },
    ],
    vocab: [],
    patterns: [],
  };
}

const cleanups: (() => Promise<void> | void)[] = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

async function startTestServer() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ielts-http-test-"));
  const store = new CloudStore(dir);
  const jobs = new GenerateJobManager(store, async () => samplePassage("g-http-1"));
  const server = createAppServer({
    store,
    jobs,
    syncToken: "secret-token",
    aiTest: async () => "OK",
    aiModels: async () => ["gemini-3.5-flash", "gpt-5.4"],
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  cleanups.push(async () => {
    await new Promise<void>((resolve) => (server as http.Server).close(() => resolve()));
    fs.rmSync(dir, { recursive: true, force: true });
  });

  return { baseUrl, store };
}

describe("HTTP API server", () => {
  it("exposes /api/health without auth and enforces Bearer token on /api/sync", async () => {
    const { baseUrl } = await startTestServer();

    const healthRes = await fetch(`${baseUrl}/api/health`);
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { ok: boolean; revision: number };
    expect(health.ok).toBe(true);
    expect(health.revision).toBe(0);

    const unauthRes = await fetch(`${baseUrl}/api/sync`);
    expect(unauthRes.status).toBe(401);

    const authHeaders = { Authorization: "Bearer secret-token", "Content-Type": "application/json" };
    const doc = emptyDoc();
    doc.passages = [samplePassage("p-http")];

    const putRes = await fetch(`${baseUrl}/api/sync`, {
      method: "PUT",
      headers: authHeaders,
      body: JSON.stringify({ baseRevision: 0, doc }),
    });
    expect(putRes.status).toBe(200);
    const putBody = (await putRes.json()) as { revision: number };
    expect(putBody.revision).toBe(1);

    const conflictRes = await fetch(`${baseUrl}/api/sync`, {
      method: "PUT",
      headers: authHeaders,
      body: JSON.stringify({ baseRevision: 0, doc }),
    });
    expect(conflictRes.status).toBe(409);
  });

  it("handles /api/ai/test, /api/ai/models and async /api/ai/generate lifecycle", async () => {
    const { baseUrl } = await startTestServer();
    const authHeaders = { Authorization: "Bearer secret-token", "Content-Type": "application/json" };

    const testRes = await fetch(`${baseUrl}/api/ai/test`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({}),
    });
    expect(testRes.status).toBe(200);
    expect(await testRes.json()).toEqual({ ok: true, reply: "OK" });

    const modelsRes = await fetch(`${baseUrl}/api/ai/models`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({}),
    });
    expect(modelsRes.status).toBe(200);
    expect(await modelsRes.json()).toEqual({ models: ["gemini-3.5-flash", "gpt-5.4"] });

    const genRes = await fetch(`${baseUrl}/api/ai/generate`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ options: { difficulty: "passage-2" } }),
    });
    expect(genRes.status).toBe(202);
    const { job } = (await genRes.json()) as { job: { id: string } };

    await new Promise((r) => setTimeout(r, 20));
    const pollRes = await fetch(`${baseUrl}/api/ai/generate/${job.id}`, {
      headers: { Authorization: "Bearer secret-token" },
    });
    expect(pollRes.status).toBe(200);
    const polled = (await pollRes.json()) as { job: { status: string; passage?: Passage } };
    expect(polled.job.status).toBe("done");
    expect(polled.job.passage?.id).toBe("g-http-1");

    const logsRes = await fetch(`${baseUrl}/api/ai/logs`, {
      headers: { Authorization: "Bearer secret-token" },
    });
    expect(logsRes.status).toBe(200);
    const logsPayload = (await logsRes.json()) as { logs: unknown[] };
    expect(Array.isArray(logsPayload.logs)).toBe(true);
  });
});
