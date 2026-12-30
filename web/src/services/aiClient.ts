import {
  PASSAGE_SYSTEM,
  buildGenerateUserPrompt,
  cleanModelIds,
  createAILogger,
  executeAIRequest,
  extractModelIdsFromPayload,
  fetchApiJson,
  isAnthropicBase,
  isPackyBase,
  normalizeBase,
  parseGeneratedPassage,
  sanitizeApiKey,
  type AILogEntry,
  type AIRequestKind,
  type GenerateOptions,
} from "../core/aiShared.ts";
import { today } from "../core/format.ts";
import { inferProviderFromBase } from "../core/parse.ts";
import type { AIProvider, Passage, Settings } from "../types/domain.ts";

export type { AILogEntry, AIProvider, GenerateOptions };
export { cleanModelIds, sanitizeApiKey };

const localLogger = createAILogger("[AI Direct]", 80);

export function getLocalAILogs(): AILogEntry[] {
  return localLogger.getLogs();
}

export function clearLocalAILogs(): void {
  localLogger.clear();
}

export function subscribeLocalAILogs(listener: () => void): () => void {
  return localLogger.subscribe(listener);
}

export const GOOGLE_GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/openai";
export const OPENAI_BASE = "https://api.openai.com/v1";
export const ANTHROPIC_BASE = "https://api.anthropic.com/v1";

export const GOOGLE_GEMINI_MODELS = [
  "gemini-3.5-flash",
  "gemini-3.5-flash-lite",
  "gemini-flash-latest",
  "gemini-pro-latest",
  "gemini-3.8-flash",
  "gemini-4-hydrogen",
];

export const OPENAI_MODELS = ["gpt-5.4", "gpt-5.4-mini", "gpt-5.3", "gpt-4.1", "o4-mini"];
export const ANTHROPIC_MODELS = ["claude-sonnet-4-6", "claude-opus-4-6", "claude-haiku-4-5"];

export const PROVIDER_PRESETS: Record<
  Exclude<AIProvider, "custom">,
  { label: string; apiBase: string; apiMode: "auto" | "chat"; models: string[] }
> = {
  gemini: {
    label: "Gemini",
    apiBase: GOOGLE_GEMINI_BASE,
    apiMode: "chat",
    models: GOOGLE_GEMINI_MODELS,
  },
  openai: {
    label: "OpenAI",
    apiBase: OPENAI_BASE,
    apiMode: "auto",
    models: OPENAI_MODELS,
  },
  anthropic: {
    label: "Anthropic",
    apiBase: ANTHROPIC_BASE,
    apiMode: "chat",
    models: ANTHROPIC_MODELS,
  },
};

const ANTHROPIC_BROWSER_HEADERS: Record<string, string> = {
  "anthropic-dangerous-direct-browser-access": "true",
};

export function detectProvider(apiBase: string): AIProvider {
  return inferProviderFromBase(apiBase);
}

function endpointFor(apiBase: string, kind: "responses" | "chat"): string {
  const base = normalizeBase(apiBase);
  if (isPackyBase(base)) {
    return kind === "responses" ? "/packy/v1/responses" : "/packy/v1/chat/completions";
  }
  return kind === "responses" ? `${base}/responses` : `${base}/chat/completions`;
}

function modelsEndpointFor(apiBase: string): string {
  const base = normalizeBase(apiBase);
  if (isPackyBase(base)) return "/packy/v1/models";
  return `${base}/models`;
}

function friendlyError(err: unknown, status?: number): Error {
  if (err instanceof DOMException && err.name === "AbortError") {
    return new Error("已取消请求");
  }
  const msg = err instanceof Error ? err.message : String(err ?? "");
  if (status === 401 || status === 403) return new Error("API Key 无效或无权限，请检查设置");
  if (status === 404) {
    const clean = msg.trim();
    const isHtml = /<html|<!doctype/i.test(clean);
    return new Error(clean && !isHtml ? `接口地址或模型名不存在 (404)：${clean}` : "接口地址或模型名不存在 (404)");
  }
  if (status === 429) return new Error("请求过于频繁或额度不足 (429)");
  if (/failed to fetch|load failed|network/i.test(msg)) return new Error("网络连接失败，请检查 Base URL 或网络代理");
  return new Error(msg || "请求失败");
}

function buildAuthHeaders(apiBase: string, apiKey: string): Record<string, string> {
  if (isAnthropicBase(apiBase)) {
    return {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      ...ANTHROPIC_BROWSER_HEADERS,
    };
  }
  return { Authorization: `Bearer ${apiKey}` };
}

function fetchJsonWeb(url: string, init: RequestInit, kind: AIRequestKind): Promise<unknown> {
  return fetchApiJson(url, init, kind, {
    recordLog: (level, event, detail) => localLogger.record(level, event, detail),
    formatNetworkError: (err) => friendlyError(err),
    formatHttpError: (detail, status) => friendlyError(new Error(detail), status),
  });
}

export async function fetchAvailableModels(settings: Settings, signal?: AbortSignal): Promise<string[]> {
  const apiKey = sanitizeApiKey(settings.apiKey);
  if (!apiKey) throw new Error("请先填写 API Key");
  if (!settings.apiBase.trim()) throw new Error("请先填写 API Base URL");

  const url = modelsEndpointFor(settings.apiBase);
  const anthropic = isAnthropicBase(settings.apiBase);
  localLogger.record("info", "models_start", { base: normalizeBase(settings.apiBase), anthropic });
  const payload = await fetchJsonWeb(
    url,
    {
      method: "GET",
      signal,
      headers: buildAuthHeaders(settings.apiBase, apiKey),
    },
    "models",
  );

  const cleaned = extractModelIdsFromPayload(payload);
  if (cleaned.length === 0) {
    throw new Error("接口未返回可用的对话模型");
  }
  return cleaned;
}

function requestWithFallback(
  settings: Settings,
  systemPrompt: string,
  userPrompt: string,
  signal?: AbortSignal,
  maxTokens?: number,
  expectJson = false,
): Promise<{ text: string; finishReason: string }> {
  return executeAIRequest({
    apiBase: settings.apiBase,
    apiKey: sanitizeApiKey(settings.apiKey),
    model: settings.model,
    apiMode: settings.apiMode,
    reasoningEffort: settings.reasoningEffort,
    systemPrompt,
    userPrompt,
    maxTokens,
    signal,
    expectJson,
    missingKeyMessage: "请先在设置中填写 API Key",
    extraAnthropicHeaders: ANTHROPIC_BROWSER_HEADERS,
    resolveEndpointUrl: endpointFor,
    recordLog: (level, event, detail) => localLogger.record(level, event, detail),
    fetchJson: fetchJsonWeb,
  });
}

export async function generatePassage(
  settings: Settings,
  options: GenerateOptions = {},
  signal?: AbortSignal,
): Promise<Passage> {
  localLogger.record("info", "generate_start", {
    base: normalizeBase(settings.apiBase),
    model: settings.model,
    apiMode: settings.apiMode,
    effort: settings.reasoningEffort,
    difficulty: options.difficulty ?? "auto",
    hasTopic: Boolean(options.topic?.trim()),
    focusKinds: options.focusKinds ?? [],
  });

  const { text: content, finishReason } = await requestWithFallback(
    settings,
    PASSAGE_SYSTEM,
    buildGenerateUserPrompt(options),
    signal,
    undefined,
    true,
  );

  const date = today();
  return parseGeneratedPassage({
    content,
    finishReason,
    id: `g-${date}-${crypto.randomUUID().slice(0, 8)}`,
    date,
    apiBase: settings.apiBase,
    model: settings.model,
    recordLog: (level, event, detail) => localLogger.record(level, event, detail),
  });
}

export async function testConnection(settings: Settings, signal?: AbortSignal): Promise<string> {
  localLogger.record("info", "test_start", {
    base: normalizeBase(settings.apiBase),
    model: settings.model,
    apiMode: settings.apiMode,
  });
  const { text } = await requestWithFallback(
    { ...settings, reasoningEffort: "none" },
    "Reply with a short confirmation.",
    "Say OK.",
    signal,
    256,
    false,
  );
  return text.trim().slice(0, 40) || "OK";
}
