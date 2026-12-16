import crypto from "node:crypto";
import http from "node:http";
import type { Settings } from "../../web/src/types/domain.ts";
import {
  fetchAvailableModelsOnServer,
  getRecentAILogs,
  testAIConnection,
  type GenerateOptions,
} from "./ai.ts";
import { mergeAISettings, type GenerateJobManager } from "./jobs.ts";
import type { CloudStore } from "./store.ts";

const MAX_BODY_BYTES = 20 * 1024 * 1024;

export type AppServerDeps = {
  store: CloudStore;
  jobs: GenerateJobManager;
  syncToken: string;
  aiTest?: (settings: Settings) => Promise<string>;
  aiModels?: (settings: Settings) => Promise<string[]>;
};

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  });
  res.end(JSON.stringify(payload));
}

function isAuthorized(req: http.IncomingMessage, syncToken: string): boolean {
  const auth = req.headers.authorization ?? "";
  const expected = `Bearer ${syncToken}`;
  if (auth.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(auth), Buffer.from(expected));
}

async function readBodyJson(req: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw new Error("Payload too large");
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf-8").trim();
  return raw ? (JSON.parse(raw) as unknown) : {};
}

async function handleSyncRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  store: CloudStore,
): Promise<boolean> {
  if (req.method === "GET") {
    const snap = store.getSnapshot();
    sendJson(res, 200, {
      revision: snap.revision,
      updatedAt: snap.updatedAt,
      doc: snap.doc,
    });
    return true;
  }

  if (req.method === "PUT") {
    try {
      const body = (await readBodyJson(req)) as {
        baseRevision?: number;
        doc?: unknown;
        force?: boolean;
      };
      if (typeof body.baseRevision !== "number" || !body.doc) {
        sendJson(res, 400, { error: "Missing baseRevision or doc" });
        return true;
      }
      const result = await store.applySync({
        baseRevision: body.baseRevision,
        doc: body.doc as never,
        force: body.force === true,
      });
      if (!result.ok) {
        sendJson(res, 409, {
          error: "Revision conflict",
          revision: result.state.revision,
          updatedAt: result.state.updatedAt,
          doc: result.state.doc,
        });
        return true;
      }
      sendJson(res, 200, {
        revision: result.state.revision,
        updatedAt: result.state.updatedAt,
        doc: result.state.doc,
      });
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : "Bad request" });
    }
    return true;
  }

  return false;
}

async function handleAiRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  urlPath: string,
  deps: AppServerDeps,
): Promise<boolean> {
  const aiTest = deps.aiTest ?? ((s: Settings) => testAIConnection(s));
  const aiModels = deps.aiModels ?? ((s: Settings) => fetchAvailableModelsOnServer(s));

  if (req.method === "GET" && urlPath === "/api/ai/logs") {
    sendJson(res, 200, { logs: getRecentAILogs() });
    return true;
  }

  if (req.method === "POST" && urlPath === "/api/ai/test") {
    try {
      const body = (await readBodyJson(req)) as { settingsOverride?: Partial<Settings> };
      const effective = mergeAISettings(deps.store.getSnapshot().doc.settings, body.settingsOverride);
      const reply = await aiTest(effective);
      sendJson(res, 200, { ok: true, reply });
    } catch (err) {
      sendJson(res, 502, { error: err instanceof Error ? err.message : "AI 连接测试失败" });
    }
    return true;
  }

  if (req.method === "POST" && urlPath === "/api/ai/models") {
    try {
      const body = (await readBodyJson(req)) as { settingsOverride?: Partial<Settings> };
      const effective = mergeAISettings(deps.store.getSnapshot().doc.settings, body.settingsOverride);
      const models = await aiModels(effective);
      sendJson(res, 200, { models });
    } catch (err) {
      sendJson(res, 502, { error: err instanceof Error ? err.message : "拉取模型失败" });
    }
    return true;
  }

  if (urlPath === "/api/ai/generate") {
    if (req.method === "POST") {
      try {
        const body = (await readBodyJson(req)) as {
          options?: GenerateOptions;
          settingsOverride?: Partial<Settings>;
        };
        const job = deps.jobs.start(body.options ?? {}, body.settingsOverride);
        sendJson(res, 202, { job });
      } catch (err) {
        sendJson(res, 400, { error: err instanceof Error ? err.message : "Bad request" });
      }
      return true;
    }
    if (req.method === "GET") {
      sendJson(res, 200, { job: deps.jobs.getLatest() });
      return true;
    }
  }

  const cancelMatch = urlPath.match(/^\/api\/ai\/generate\/([^/]+)\/cancel$/);
  if (req.method === "POST" && cancelMatch) {
    const jobId = decodeURIComponent(cancelMatch[1]);
    const job = deps.jobs.cancel(jobId);
    if (!job) {
      sendJson(res, 404, { error: "Job not found" });
      return true;
    }
    sendJson(res, 200, { job });
    return true;
  }

  const jobMatch = urlPath.match(/^\/api\/ai\/generate\/([^/]+)$/);
  if (req.method === "GET" && jobMatch) {
    const jobId = decodeURIComponent(jobMatch[1]);
    const job = deps.jobs.getById(jobId);
    if (!job) {
      sendJson(res, 404, { error: "Job not found" });
      return true;
    }
    sendJson(res, 200, { job });
    return true;
  }

  return false;
}

export function createAppServer(deps: AppServerDeps): http.Server {
  return http.createServer(async (req, res) => {
    if (req.method === "OPTIONS") {
      sendJson(res, 204, {});
      return;
    }

    const urlPath = (req.url ?? "/").split("?")[0];

    if (req.method === "GET" && urlPath === "/api/health") {
      const snap = deps.store.getSnapshot();
      sendJson(res, 200, {
        ok: true,
        revision: snap.revision,
        updatedAt: snap.updatedAt,
        scheduleEnabled: snap.doc.settings.bot.enabled,
        scheduleTime: snap.doc.settings.bot.pushTime,
        lastAutoPushDate: snap.lastAutoPushDate,
      });
      return;
    }

    if (urlPath === "/api/sync") {
      if (!isAuthorized(req, deps.syncToken)) {
        sendJson(res, 401, { error: "Unauthorized" });
        return;
      }
      if (await handleSyncRoute(req, res, deps.store)) return;
    }

    if (urlPath.startsWith("/api/ai/")) {
      if (!isAuthorized(req, deps.syncToken)) {
        sendJson(res, 401, { error: "Unauthorized" });
        return;
      }
      if (await handleAiRoute(req, res, urlPath, deps)) return;
    }

    sendJson(res, 404, { error: "Not found" });
  });
}
