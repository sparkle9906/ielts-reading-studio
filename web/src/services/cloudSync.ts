import type { AILogEntry } from "../core/aiShared.ts";
import { mergeDoc } from "../core/merge.ts";
import { parseDoc } from "../core/parse.ts";
import type { AIRouteMode, Doc, Passage, Settings } from "../types/domain.ts";
import type { GenerateOptions } from "./aiClient.ts";

export const CLOUD_CONFIG_KEY = "ielts-reading-cloud";
export const DEFAULT_CLOUD_ENDPOINT = "https://35-194-132-233.sslip.io";

export type CloudSyncConfig = {
  enabled: boolean;
  endpoint: string;
  token: string;
  lastRevision: number | null;
  lastSyncedAt: number | null;
};

export function defaultCloudConfig(): CloudSyncConfig {
  return {
    enabled: false,
    endpoint: DEFAULT_CLOUD_ENDPOINT,
    token: "",
    lastRevision: null,
    lastSyncedAt: null,
  };
}

export function loadCloudConfig(): CloudSyncConfig {
  const base = defaultCloudConfig();
  try {
    const raw = localStorage.getItem(CLOUD_CONFIG_KEY);
    if (!raw) return base;
    const row = JSON.parse(raw) as Partial<CloudSyncConfig>;
    return {
      enabled: row.enabled === true,
      endpoint:
        typeof row.endpoint === "string" && row.endpoint.trim()
          ? row.endpoint.trim().replace(/\/$/, "")
          : base.endpoint,
      token: typeof row.token === "string" ? row.token.trim() : "",
      lastRevision: typeof row.lastRevision === "number" ? row.lastRevision : null,
      lastSyncedAt: typeof row.lastSyncedAt === "number" ? row.lastSyncedAt : null,
    };
  } catch {
    return base;
  }
}

export function saveCloudConfig(config: CloudSyncConfig): void {
  try {
    localStorage.setItem(CLOUD_CONFIG_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

type RemoteSyncPayload = {
  revision: number;
  updatedAt: number;
  doc: unknown;
};

function apiUrl(endpoint: string, path: string): string {
  const base = endpoint.trim().replace(/\/$/, "");
  return `${base}${path}`;
}

function authHeaders(token: string, hasJsonBody = false): Record<string, string> {
  return {
    ...(hasJsonBody ? { "Content-Type": "application/json" } : {}),
    Authorization: `Bearer ${token.trim()}`,
  };
}

function assertAuthorized(status: number): void {
  if (status === 401) throw new Error("同步密钥 (SYNC_TOKEN) 不正确");
}

async function fetchRemote(endpoint: string, token: string): Promise<RemoteSyncPayload> {
  const res = await fetch(apiUrl(endpoint, "/api/sync"), {
    method: "GET",
    headers: authHeaders(token),
  });
  assertAuthorized(res.status);
  if (!res.ok) throw new Error(`拉取云端失败 (${res.status})`);
  return (await res.json()) as RemoteSyncPayload;
}

async function pushRemote(
  endpoint: string,
  token: string,
  baseRevision: number,
  doc: Doc,
  force = false,
): Promise<{ status: number; payload: RemoteSyncPayload }> {
  const res = await fetch(apiUrl(endpoint, "/api/sync"), {
    method: "PUT",
    headers: authHeaders(token, true),
    body: JSON.stringify({ baseRevision, doc, force }),
  });
  assertAuthorized(res.status);
  if (res.status !== 200 && res.status !== 409) {
    throw new Error(`上传云端失败 (${res.status})`);
  }
  const payload = (await res.json()) as RemoteSyncPayload;
  return { status: res.status, payload };
}

export async function testCloudConnection(endpoint: string, token: string): Promise<string> {
  if (!endpoint.trim()) throw new Error("请填写服务器地址");
  if (!token.trim()) throw new Error("请填写同步密钥");
  const remote = await fetchRemote(endpoint, token);
  return `连接成功（云端版本 r${remote.revision}）`;
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((v, idx) => deepEqual(v, b[idx]));
  }
  if (typeof a === "object" && typeof b === "object") {
    const aObj = a as Record<string, unknown>;
    const bObj = b as Record<string, unknown>;
    const aKeys = Object.keys(aObj).filter((k) => aObj[k] !== undefined);
    const bKeys = Object.keys(bObj).filter((k) => bObj[k] !== undefined);
    if (aKeys.length !== bKeys.length) return false;
    return aKeys.every((k) => Object.prototype.hasOwnProperty.call(bObj, k) && deepEqual(aObj[k], bObj[k]));
  }
  return false;
}

export async function syncWithCloud(
  localDoc: Doc,
  config: CloudSyncConfig,
): Promise<{ doc: Doc; revision: number; syncedAt: number }> {
  if (!config.endpoint.trim() || !config.token.trim()) {
    throw new Error("请先填写服务器地址与同步密钥");
  }

  let currentLocal = localDoc;
  let remote = await fetchRemote(config.endpoint, config.token);

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const remoteDoc = parseDoc(remote.doc);
    const merged = mergeDoc(remoteDoc, currentLocal);
    if (deepEqual(merged, remoteDoc)) {
      return {
        doc: remoteDoc,
        revision: remote.revision,
        syncedAt: Date.now(),
      };
    }
    const { status, payload } = await pushRemote(
      config.endpoint,
      config.token,
      remote.revision,
      merged,
      false,
    );
    if (status === 200) {
      return {
        doc: parseDoc(payload.doc),
        revision: payload.revision,
        syncedAt: Date.now(),
      };
    }
    // 409 conflict: update remote and local, retry merge
    currentLocal = merged;
    remote = payload;
  }

  throw new Error("云端并发冲突次数过多，请稍后重试");
}

export async function forcePushCloud(
  doc: Doc,
  config: CloudSyncConfig,
): Promise<{ revision: number; syncedAt: number }> {
  if (!config.endpoint.trim() || !config.token.trim()) {
    throw new Error("请先填写服务器地址与同步密钥");
  }
  const { payload } = await pushRemote(config.endpoint, config.token, 0, doc, true);
  return {
    revision: payload.revision,
    syncedAt: Date.now(),
  };
}

export type CloudGenerateJob = {
  id: string;
  status: "running" | "done" | "error" | "cancelled";
  createdAt: number;
  updatedAt: number;
  finishedAt?: number;
  passage?: Passage;
  error?: string;
  revision?: number;
};

export function isCloudReady(config: CloudSyncConfig): boolean {
  return config.enabled && Boolean(config.endpoint.trim()) && Boolean(config.token.trim());
}

export type ResolvedAIRoute = {
  viaCloud: boolean;
  mode: AIRouteMode;
  cloudReady: boolean;
  blockedReason?: string;
};

export function resolveAIRoute(
  config: CloudSyncConfig,
  settings?: Pick<Settings, "aiRoute">,
): ResolvedAIRoute {
  const mode: AIRouteMode = settings?.aiRoute ?? "auto";
  const cloudReady = isCloudReady(config);
  if (mode === "direct") {
    return { viaCloud: false, mode, cloudReady };
  }
  if (mode === "cloud") {
    return cloudReady
      ? { viaCloud: true, mode, cloudReady }
      : {
          viaCloud: true,
          mode,
          cloudReady: false,
          blockedReason: "已设为经云端转发 AI 请求，请先开启云端同步并填写服务器地址与 SYNC_TOKEN",
        };
  }
  return { viaCloud: cloudReady, mode, cloudReady };
}

function aiSettingsPayload(settings?: Partial<Settings>): Partial<Settings> | undefined {
  if (!settings) return undefined;
  return {
    apiBase: settings.apiBase,
    model: settings.model,
    apiKey: settings.apiKey,
    apiMode: settings.apiMode,
    reasoningEffort: settings.reasoningEffort,
  };
}

async function cloudAiFetch<T>(
  config: CloudSyncConfig,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  if (!isCloudReady(config)) {
    throw new Error("云端同步未开启或配置不完整");
  }
  const headers = new Headers(init.headers);
  for (const [key, value] of Object.entries(authHeaders(config.token, Boolean(init.body) && !headers.has("Content-Type")))) {
    if (!headers.has(key)) headers.set(key, value);
  }
  const res = await fetch(apiUrl(config.endpoint, path), { ...init, headers });
  assertAuthorized(res.status);
  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  if (text.trim()) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      // Ignore non-JSON error body
    }
  }
  if (!res.ok) {
    const errMsg = typeof parsed.error === "string" && parsed.error ? parsed.error : `云端请求失败 (${res.status})`;
    throw new Error(errMsg);
  }
  return parsed as T;
}

export async function testCloudAI(
  config: CloudSyncConfig,
  settingsOverride?: Partial<Settings>,
): Promise<string> {
  const data = await cloudAiFetch<{ ok?: boolean; reply?: string }>(config, "/api/ai/test", {
    method: "POST",
    body: JSON.stringify({ settingsOverride: aiSettingsPayload(settingsOverride) }),
  });
  return data.reply?.trim() || "OK";
}

export async function fetchCloudModels(
  config: CloudSyncConfig,
  settingsOverride?: Partial<Settings>,
  signal?: AbortSignal,
): Promise<string[]> {
  const data = await cloudAiFetch<{ models?: string[] }>(config, "/api/ai/models", {
    method: "POST",
    signal,
    body: JSON.stringify({ settingsOverride: aiSettingsPayload(settingsOverride) }),
  });
  return Array.isArray(data.models) ? data.models : [];
}

export async function startCloudGenerate(
  config: CloudSyncConfig,
  options: GenerateOptions,
  settingsOverride?: Partial<Settings>,
): Promise<CloudGenerateJob> {
  const data = await cloudAiFetch<{ job: CloudGenerateJob }>(config, "/api/ai/generate", {
    method: "POST",
    body: JSON.stringify({
      options,
      settingsOverride: aiSettingsPayload(settingsOverride),
    }),
  });
  return data.job;
}

export async function getCloudGenerateJob(
  config: CloudSyncConfig,
  jobId?: string,
): Promise<CloudGenerateJob | null> {
  const path = jobId ? `/api/ai/generate/${encodeURIComponent(jobId)}` : "/api/ai/generate";
  const data = await cloudAiFetch<{ job: CloudGenerateJob | null }>(config, path, {
    method: "GET",
  });
  return data.job ?? null;
}

export async function cancelCloudGenerate(
  config: CloudSyncConfig,
  jobId: string,
): Promise<CloudGenerateJob> {
  const data = await cloudAiFetch<{ job: CloudGenerateJob }>(
    config,
    `/api/ai/generate/${encodeURIComponent(jobId)}/cancel`,
    { method: "POST" },
  );
  return data.job;
}

export async function fetchCloudAILogs(config: CloudSyncConfig): Promise<AILogEntry[]> {
  const data = await cloudAiFetch<{ logs?: AILogEntry[] }>(config, "/api/ai/logs", {
    method: "GET",
  });
  return Array.isArray(data.logs) ? data.logs : [];
}
