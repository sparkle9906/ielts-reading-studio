import {
  buildAnthropicRequestBody,
  buildEndpointRequestBody,
  buildGenerateUserPrompt,
  cleanModelIds,
  extractAnthropicText,
  extractChatText,
  extractJsonObject,
  extractModelIdsFromPayload,
  extractResponsesText,
  isAnthropicBase,
  isPackyBase,
  normalizeBase,
  parseApiResponseBody,
  PASSAGE_SYSTEM,
  runProtocolFallback,
  sanitizeApiKey,
  type GenerateOptions,
} from "../core/aiShared.ts";
import { today } from "../core/format.ts";
import { inferProviderFromBase, parseModelPassage } from "../core/parse.ts";
import type { AIProvider, Passage, Settings } from "../types/domain.ts";

export type { AIProvider, GenerateOptions };
export { cleanModelIds, sanitizeApiKey };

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

async function fetchJsonWeb(
  url: string,
  init: RequestInit,
  kind: "responses" | "chat" | "anthropic" | "models",
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (err) {
    throw friendlyError(err);
  }
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 140);
    const err = friendlyError(new Error(detail || `HTTP ${response.status}`), response.status);
    (err as Error & { status?: number }).status = response.status;
    throw err;
  }
  const rawText = await response.text();
  return parseApiResponseBody(rawText, kind);
}

export async function fetchAvailableModels(settings: Settings, signal?: AbortSignal): Promise<string[]> {
  const apiKey = sanitizeApiKey(settings.apiKey);
  if (!apiKey) {
    throw new Error("请先填写 API Key");
  }
  if (!settings.apiBase.trim()) {
    throw new Error("请先填写 API Base URL");
  }
  const url = modelsEndpointFor(settings.apiBase);
  const anthropic = isAnthropicBase(settings.apiBase);
  const payload = await fetchJsonWeb(
    url,
    {
      method: "GET",
      signal,
      headers: anthropic
        ? {
            "x-api-key": apiKey,
            "anthropic-version": "2023-06-01",
            "anthropic-dangerous-direct-browser-access": "true",
          }
        : {
            Authorization: `Bearer ${apiKey}`,
          },
    },
    "models",
  );

  const cleaned = extractModelIdsFromPayload(payload);
  if (cleaned.length === 0) {
    throw new Error("接口未返回可用的对话模型");
  }
  return cleaned;
}

async function requestWithFallback(
  settings: Settings,
  systemPrompt: string,
  userPrompt: string,
  signal?: AbortSignal,
  maxTokens?: number,
  expectJson = false,
): Promise<string> {
  const apiKey = sanitizeApiKey(settings.apiKey);
  if (!apiKey) {
    throw new Error("请先在设置中填写 API Key");
  }

  return runProtocolFallback({
    apiBase: settings.apiBase,
    apiMode: settings.apiMode,
    reasoningEffort: settings.reasoningEffort,
    expectJson,
    signal,
    callAnthropic: async () => {
      const url = `${normalizeBase(settings.apiBase)}/messages`;
      const body = buildAnthropicRequestBody({
        model: settings.model,
        systemPrompt,
        userPrompt,
        reasoningEffort: settings.reasoningEffort,
        maxTokens,
      });
      const payload = await fetchJsonWeb(
        url,
        {
          method: "POST",
          signal,
          headers: {
            "Content-Type": "application/json",
            "x-api-key": apiKey,
            "anthropic-version": "2023-06-01",
            "anthropic-dangerous-direct-browser-access": "true",
          },
          body: JSON.stringify(body),
        },
        "anthropic",
      );
      return extractAnthropicText(payload);
    },
    callEndpoint: async (kind, omitReasoningEffort, omitResponseFormat) => {
      const url = endpointFor(settings.apiBase, kind);
      const body = buildEndpointRequestBody({
        kind,
        model: settings.model,
        systemPrompt,
        userPrompt,
        reasoningEffort: settings.reasoningEffort,
        maxTokens,
        omitReasoningEffort,
        expectJson,
        omitResponseFormat,
      });
      const payload = await fetchJsonWeb(
        url,
        {
          method: "POST",
          signal,
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify(body),
        },
        kind,
      );
      return kind === "responses" ? extractResponsesText(payload) : extractChatText(payload);
    },
  });
}

export async function generatePassage(
  settings: Settings,
  options: GenerateOptions = {},
  signal?: AbortSignal,
): Promise<Passage> {
  const content = await requestWithFallback(
    settings,
    PASSAGE_SYSTEM,
    buildGenerateUserPrompt(options),
    signal,
    undefined,
    true,
  );
  const raw = extractJsonObject(content);
  const date = today();
  return parseModelPassage(raw, `g-${date}-${crypto.randomUUID().slice(0, 8)}`, date);
}

export async function testConnection(settings: Settings, signal?: AbortSignal): Promise<string> {
  const text = await requestWithFallback(
    { ...settings, reasoningEffort: "none" },
    "Reply with a short confirmation.",
    "Say OK.",
    signal,
    256,
  );
  return text.trim().slice(0, 40) || "OK";
}
