import crypto from "node:crypto";
import http from "node:http";
import type { Settings } from "../../web/src/types/domain.ts";
import {
  fetchAvailableModelsOnServer,
  getRecentAILogs,
  testAIConnection,
  type GenerateOptions,
} from "./ai.ts";
import { mergeAISettings, type GenerateJob, type GenerateJobManager } from "./jobs.ts";
import type { CloudState, CloudStore } from "./store.ts";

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

function syncSnapshotPayload(state: CloudState) {
  return {
    revision: state.revision,
    updatedAt: state.updatedAt,
    doc: state.doc,
  };
}

function sendJobResponse(res: http.ServerResponse, job: GenerateJob | null): void {
  if (!job) {
    sendJson(res, 404, { error: "Job not found" });
    return;
  }
  sendJson(res, 200, { job });
}

async function handleSyncRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  store: CloudStore,
): Promise<boolean> {
  if (req.method === "GET") {
    sendJson(res, 200, syncSnapshotPayload(store.getSnapshot()));
    return true;
  }

  if (req.method !== "PUT") return false;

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
      sendJson(res, 409, { error: "Revision conflict", ...syncSnapshotPayload(result.state) });
      return true;
    }
    sendJson(res, 200, syncSnapshotPayload(result.state));
  } catch (err) {
    sendJson(res, 400, { error: err instanceof Error ? err.message : "Bad request" });
  }
  return true;
}

async function handleAiSettingsAction(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  store: CloudStore,
  fallbackError: string,
  action: (settings: Settings) => Promise<unknown>,
): Promise<void> {
  try {
    const body = (await readBodyJson(req)) as { settingsOverride?: Partial<Settings> };
    const effective = mergeAISettings(store.getSnapshot().doc.settings, body.settingsOverride);
    sendJson(res, 200, await action(effective));
  } catch (err) {
    sendJson(res, 502, { error: err instanceof Error ? err.message : fallbackError });
  }
}

async function handleGenerateRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  urlPath: string,
  jobs: GenerateJobManager,
): Promise<boolean> {
  if (urlPath === "/api/ai/generate") {
    if (req.method === "POST") {
      try {
        const body = (await readBodyJson(req)) as {
          options?: GenerateOptions;
          settingsOverride?: Partial<Settings>;
        };
        sendJson(res, 202, { job: jobs.start(body.options ?? {}, body.settingsOverride) });
      } catch (err) {
        sendJson(res, 400, { error: err instanceof Error ? err.message : "Bad request" });
      }
      return true;
    }
    if (req.method === "GET") {
      sendJson(res, 200, { job: jobs.getLatest() });
      return true;
    }
    return false;
  }

  const cancelMatch = urlPath.match(/^\/api\/ai\/generate\/([^/]+)\/cancel$/);
  if (req.method === "POST" && cancelMatch) {
    sendJobResponse(res, jobs.cancel(decodeURIComponent(cancelMatch[1])));
    return true;
  }

  const jobMatch = urlPath.match(/^\/api\/ai\/generate\/([^/]+)$/);
  if (req.method === "GET" && jobMatch) {
    sendJobResponse(res, jobs.getById(decodeURIComponent(jobMatch[1])));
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
  const aiTest = deps.aiTest ?? testAIConnection;
  const aiModels = deps.aiModels ?? fetchAvailableModelsOnServer;

  if (req.method === "GET" && urlPath === "/api/ai/logs") {
    sendJson(res, 200, { logs: getRecentAILogs() });
    return true;
  }

  if (req.method === "POST" && urlPath === "/api/ai/test") {
    await handleAiSettingsAction(req, res, deps.store, "AI 连接测试失败", async (effective) => ({
      ok: true,
      reply: await aiTest(effective),
    }));
    return true;
  }

  if (req.method === "POST" && urlPath === "/api/ai/models") {
    await handleAiSettingsAction(req, res, deps.store, "拉取模型失败", async (effective) => ({
      models: await aiModels(effective),
    }));
    return true;
  }

  return handleGenerateRoute(req, res, urlPath, deps.jobs);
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

    const isProtected = urlPath === "/api/sync" || urlPath.startsWith("/api/ai/");
    if (isProtected && !isAuthorized(req, deps.syncToken)) {
      sendJson(res, 401, { error: "Unauthorized" });
      return;
    }

    if (urlPath === "/api/sync" && (await handleSyncRoute(req, res, deps.store))) return;
    if (urlPath.startsWith("/api/ai/") && (await handleAiRoute(req, res, urlPath, deps))) return;

    sendJson(res, 404, { error: "Not found" });
  });
}
