import crypto from "node:crypto";
import {
  buildAnthropicRequestBody,
  buildEndpointRequestBody,
  buildGenerateUserPrompt,
  cleanModelIds,
  extractAnthropicText,
  extractChatText,
  extractJsonObject,
  extractModelIdsFromPayload,
  extractResponseMeta,
  extractResponsesText,
  isAnthropicBase,
  normalizeBase,
  parseApiResponseBody,
  PASSAGE_SYSTEM,
  runProtocolFallback,
  sanitizeApiKey,
  type GenerateOptions,
} from "../../web/src/core/aiShared.ts";
import { parseModelPassage } from "../../web/src/core/parse.ts";
import type {
  Difficulty,
  Passage,
  QuestionKind,
  ReasoningEffort,
  Settings,
} from "../../web/src/types/domain.ts";

export type { GenerateOptions };
export { cleanModelIds, isAnthropicBase, sanitizeApiKey };

export type AILogEntry = {
  ts: string;
  level: "info" | "error";
  event: string;
  detail: Record<string, unknown>;
};

const MAX_AI_LOGS = 80;
const recentAILogs: AILogEntry[] = [];

export function getRecentAILogs(): AILogEntry[] {
  return [...recentAILogs];
}

function previewSnippet(text: string, headLen = 280, tailLen = 180): string {
  const compact = text.replace(/\s+/g, " ").trim();
  if (compact.length <= headLen + tailLen + 10) return compact;
  return `${compact.slice(0, headLen)} ... ${compact.slice(-tailLen)}`;
}

export function recordAILog(
  level: "info" | "error",
  event: string,
  detail: Record<string, unknown>,
): void {
  const entry: AILogEntry = {
    ts: new Date().toISOString(),
    level,
    event,
    detail,
  };
  recentAILogs.push(entry);
  if (recentAILogs.length > MAX_AI_LOGS) {
    recentAILogs.shift();
  }
  const line = `[AI] ${event} ${JSON.stringify(detail)}`;
  if (level === "error") console.error(line);
  else console.log(line);
}

const TOPICS = [
  "urban vertical wetlands and sponge cities",
  "history of mechanical marine chronometers",
  "deep-sea hydrothermal vent chemosynthesis",
  "cognitive bias in eyewitness testimony",
  "ancient Roman pozzolana self-healing concrete",
  "acoustic ecology of humpback whale songs",
  "economics of the 17th-century Dutch tulip market",
  "mycelium networks and forest resource sharing",
  "evolution of Polynesian star-path navigation",
  "microbial fermentation in artisanal food science",
  "geothermal district heating in Nordic architecture",
  "sleep spindle oscillations and memory consolidation",
  "linguistic relativity and spatial orientation",
  "paleoclimate clues trapped in Antarctic ice cores",
  "biomimicry in high-speed rail aerodynamics",
  "archaeology of the Silk Road oasis irrigation",
  "neuroplasticity in bilingual musicians",
  "glassmaking chemistry from Venice to modern optics",
];

const DIFFICULTIES: Difficulty[] = ["passage-1", "passage-2", "passage-3"];
const KINDS: QuestionKind[] = [
  "true-false",
  "yes-no",
  "headings",
  "information",
  "features",
  "choice",
  "completion",
];

export type ResolvedAI = {
  apiBase: string;
  model: string;
  apiKey: string;
  apiMode: "auto" | "chat" | "responses";
  reasoningEffort: ReasoningEffort;
};

export function resolveAISettings(settings: Settings): ResolvedAI {
  const cleanedKey = sanitizeApiKey(settings.apiKey);
  const apiBase =
    cleanedKey || !process.env.AI_API_BASE
      ? settings.apiBase.trim() || "https://www.packyapi.ai/v1"
      : process.env.AI_API_BASE.trim();
  const model =
    cleanedKey || !process.env.AI_MODEL
      ? settings.model.trim() || "grok-4.7"
      : process.env.AI_MODEL.trim();
  const apiKey = cleanedKey || sanitizeApiKey(process.env.AI_API_KEY ?? "");
  const envMode = process.env.AI_API_MODE;
  const apiMode =
    cleanedKey || (envMode !== "auto" && envMode !== "chat" && envMode !== "responses")
      ? settings.apiMode
      : envMode;
  const envEffort = process.env.AI_REASONING_EFFORT;
  const reasoningEffort: ReasoningEffort =
    cleanedKey ||
    (envEffort !== "auto" &&
      envEffort !== "none" &&
      envEffort !== "low" &&
      envEffort !== "medium" &&
      envEffort !== "high")
      ? settings.reasoningEffort
      : envEffort;
  return { apiBase, model, apiKey, apiMode, reasoningEffort };
}

function mergeSignal(signal?: AbortSignal, timeoutMs?: number): AbortSignal | undefined {
  const timeoutSig = timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined;
  if (signal && timeoutSig) return AbortSignal.any([signal, timeoutSig]);
  return signal ?? timeoutSig;
}

async function fetchJsonServer(
  url: string,
  init: RequestInit,
  signal: AbortSignal | undefined,
  abortMessage: string,
  kind: "responses" | "chat" | "anthropic" | "models",
): Promise<unknown> {
  const startedAt = Date.now();
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal });
  } catch (err) {
    if (signal?.aborted || (err instanceof Error && err.name === "AbortError")) {
      recordAILog("error", "http_abort", { kind, url, elapsedMs: Date.now() - startedAt });
      throw new Error(abortMessage);
    }
    const cause = (err as { cause?: unknown })?.cause;
    const causeMsg = cause instanceof Error ? cause.message : cause ? String(cause) : "";
    const detail = err instanceof Error ? err.message : String(err);
    recordAILog("error", "http_network_error", {
      kind,
      url,
      elapsedMs: Date.now() - startedAt,
      error: causeMsg ? `${detail} (${causeMsg})` : detail,
    });
    throw new Error(causeMsg ? `${detail} (${causeMsg})` : detail);
  }

  const contentType = res.headers.get("content-type") ?? "";
  const rawText = await res.text().catch(() => "");

  if (!res.ok) {
    const detail = rawText.replace(/\s+/g, " ").slice(0, 200);
    recordAILog("error", "http_error", {
      kind,
      url,
      status: res.status,
      contentType,
      elapsedMs: Date.now() - startedAt,
      bodyPreview: detail,
    });
    const err = new Error(detail.slice(0, 140) || `HTTP ${res.status}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  try {
    const payload = parseApiResponseBody(rawText, kind);
    const meta = extractResponseMeta(payload);
    recordAILog("info", "http_ok", {
      kind,
      url,
      status: res.status,
      contentType,
      bytes: rawText.length,
      elapsedMs: Date.now() - startedAt,
      topKeys: meta.topKeys,
      finishReason: meta.finishReason || undefined,
    });
    return payload;
  } catch (err) {
    recordAILog("error", "http_body_parse_error", {
      kind,
      url,
      status: res.status,
      contentType,
      bytes: rawText.length,
      rawPreview: previewSnippet(rawText),
      error: err instanceof Error ? err.message : String(err),
    });
    throw err;
  }
}

async function requestWithFallback(
  ai: ResolvedAI,
  systemPrompt: string,
  userPrompt: string,
  maxTokens?: number,
  signal?: AbortSignal,
  expectJson = false,
): Promise<{ text: string; finishReason: string }> {
  if (!ai.apiKey) {
    throw new Error("尚未配置 AI API Key，请在客户端设置并开启同步，或配置环境变量 AI_API_KEY");
  }

  let lastMeta: { topKeys: string[]; finishReason: string } = { topKeys: [], finishReason: "" };

  const text = await runProtocolFallback({
    apiBase: ai.apiBase,
    apiMode: ai.apiMode,
    reasoningEffort: ai.reasoningEffort,
    expectJson,
    signal,
    onLog: (event, detail) => recordAILog("info", event, detail),
    callAnthropic: async () => {
      const url = `${normalizeBase(ai.apiBase)}/messages`;
      const body = buildAnthropicRequestBody({
        model: ai.model,
        systemPrompt,
        userPrompt,
        reasoningEffort: ai.reasoningEffort,
        maxTokens,
      });
      const payload = await fetchJsonServer(
        url,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": ai.apiKey,
            "anthropic-version": "2023-06-01",
          },
          body: JSON.stringify(body),
        },
        signal,
        "已取消请求",
        "anthropic",
      );
      lastMeta = extractResponseMeta(payload);
      return extractAnthropicText(payload);
    },
    callEndpoint: async (kind, omitReasoningEffort, omitResponseFormat) => {
      const base = normalizeBase(ai.apiBase);
      const url = kind === "responses" ? `${base}/responses` : `${base}/chat/completions`;
      const body = buildEndpointRequestBody({
        kind,
        model: ai.model,
        systemPrompt,
        userPrompt,
        reasoningEffort: ai.reasoningEffort,
        maxTokens,
        omitReasoningEffort,
        expectJson,
        omitResponseFormat,
      });
      const payload = await fetchJsonServer(
        url,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${ai.apiKey}`,
          },
          body: JSON.stringify(body),
        },
        signal,
        "已取消请求",
        kind,
      );
      lastMeta = extractResponseMeta(payload);
      const extracted = kind === "responses" ? extractResponsesText(payload) : extractChatText(payload);
      if (!extracted.trim()) {
        recordAILog("error", "empty_extracted_text", {
          kind,
          topKeys: lastMeta.topKeys,
          finishReason: lastMeta.finishReason,
          payloadPreview: previewSnippet(JSON.stringify(payload)),
        });
      }
      return extracted;
    },
  });

  return { text, finishReason: lastMeta.finishReason };
}

function shanghaiToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function pickRandom<T>(items: T[]): T {
  return items[crypto.randomInt(items.length)];
}

export async function fetchAvailableModelsOnServer(
  settings: Settings,
  signal?: AbortSignal,
): Promise<string[]> {
  const ai = resolveAISettings(settings);
  if (!ai.apiKey) {
    throw new Error("尚未配置 AI API Key，请在设置中填写或先同步云端配置");
  }
  if (!ai.apiBase) {
    throw new Error("请先填写 API Base URL");
  }
  const url = `${normalizeBase(ai.apiBase)}/models`;
  const merged = mergeSignal(signal, 30_000);
  const anthropic = isAnthropicBase(ai.apiBase);
  recordAILog("info", "models_start", { base: normalizeBase(ai.apiBase), anthropic });
  const payload = await fetchJsonServer(
    url,
    {
      method: "GET",
      headers: anthropic
        ? {
            "x-api-key": ai.apiKey,
            "anthropic-version": "2023-06-01",
          }
        : {
            Authorization: `Bearer ${ai.apiKey}`,
          },
    },
    merged,
    "请求超时或已取消",
    "models",
  );

  const cleaned = extractModelIdsFromPayload(payload);
  if (cleaned.length === 0) {
    throw new Error("接口未返回可用的对话模型");
  }
  return cleaned;
}

export async function testAIConnection(settings: Settings, signal?: AbortSignal): Promise<string> {
  const ai = resolveAISettings(settings);
  recordAILog("info", "test_start", {
    base: normalizeBase(ai.apiBase),
    model: ai.model,
    apiMode: ai.apiMode,
  });
  const { text } = await requestWithFallback(
    { ...ai, reasoningEffort: "none" },
    "Reply with a short confirmation.",
    "Say OK.",
    256,
    mergeSignal(signal, 45_000),
    false,
  );
  return text.trim().slice(0, 40) || "OK";
}

export async function generatePassageWithOptions(
  settings: Settings,
  options: GenerateOptions = {},
  signal?: AbortSignal,
): Promise<Passage> {
  const ai = resolveAISettings(settings);
  recordAILog("info", "generate_start", {
    base: normalizeBase(ai.apiBase),
    model: ai.model,
    apiMode: ai.apiMode,
    effort: ai.reasoningEffort,
    difficulty: options.difficulty ?? "auto",
    hasTopic: Boolean(options.topic?.trim()),
    focusKinds: options.focusKinds ?? [],
  });

  const { text: content, finishReason } = await requestWithFallback(
    ai,
    PASSAGE_SYSTEM,
    buildGenerateUserPrompt(options),
    undefined,
    mergeSignal(signal, 240_000),
    true,
  );

  let raw: unknown;
  try {
    raw = extractJsonObject(content);
  } catch (err) {
    recordAILog("error", "json_extract_failed", {
      base: normalizeBase(ai.apiBase),
      model: ai.model,
      finishReason: finishReason || undefined,
      contentLen: content.length,
      preview: previewSnippet(content, 400, 300),
      error: err instanceof Error ? err.message : String(err),
    });
    if (/length|max_tokens|incomplete/i.test(finishReason)) {
      throw new Error(
        `模型输出因长度限制被截断 (${finishReason}，共 ${content.length} 字符)，导致 JSON 不完整，请重试或换用支持更长输出的模型`,
      );
    }
    throw err;
  }

  const date = shanghaiToday();
  try {
    const passage = parseModelPassage(raw, `g-${date}-${crypto.randomUUID().slice(0, 8)}`, date);
    recordAILog("info", "generate_parsed", {
      id: passage.id,
      titleEn: passage.titleEn,
      paragraphs: passage.paragraphs.length,
      groups: passage.groups.length,
      vocab: passage.vocab.length,
    });
    return passage;
  } catch (err) {
    const rawKeys =
      typeof raw === "object" && raw !== null && !Array.isArray(raw)
        ? Object.keys(raw as Record<string, unknown>)
        : [];
    recordAILog("error", "passage_schema_invalid", {
      base: normalizeBase(ai.apiBase),
      model: ai.model,
      rawKeys,
      error: err instanceof Error ? err.message : String(err),
      preview: previewSnippet(JSON.stringify(raw), 400, 200),
    });
    throw err;
  }
}

export async function generateRandomPassage(settings: Settings, existingPassages: Passage[]): Promise<Passage> {
  const recentTitles = new Set(existingPassages.slice(0, 10).map((p) => p.titleEn.toLowerCase()));
  const candidates = TOPICS.filter((t) => ![...recentTitles].some((rt) => rt.includes(t.split(" ")[0])));
  const topic = pickRandom(candidates.length > 0 ? candidates : TOPICS);
  const difficulty = pickRandom(DIFFICULTIES);

  // Pick 2-3 distinct question kinds randomly
  const shuffledKinds = [...KINDS].sort(() => (crypto.randomInt(2) === 0 ? -1 : 1));
  const selectedKinds = shuffledKinds.slice(0, 2 + crypto.randomInt(2));
  return generatePassageWithOptions(settings, {
    difficulty,
    topic,
    focusKinds: selectedKinds,
  });
}
