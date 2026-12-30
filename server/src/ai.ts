import crypto from "node:crypto";
import {
  PASSAGE_SYSTEM,
  buildGenerateUserPrompt,
  cleanModelIds,
  createAILogger,
  executeAIRequest,
  extractModelIdsFromPayload,
  fetchApiJson,
  isAnthropicBase,
  normalizeBase,
  parseGeneratedPassage,
  sanitizeApiKey,
  type AILogEntry,
  type AIRequestKind,
  type GenerateOptions,
} from "../../web/src/core/aiShared.ts";
import type {
  ApiMode,
  Difficulty,
  Passage,
  QuestionKind,
  ReasoningEffort,
  Settings,
} from "../../web/src/types/domain.ts";

export type { AILogEntry, GenerateOptions };
export { cleanModelIds, isAnthropicBase, sanitizeApiKey };

const serverLogger = createAILogger("[AI]", 80);

export function getRecentAILogs(): AILogEntry[] {
  return serverLogger.getLogs();
}

export function recordAILog(
  level: "info" | "error",
  event: string,
  detail: Record<string, unknown>,
): void {
  serverLogger.record(level, event, detail);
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
const VALID_API_MODES = new Set<ApiMode>(["auto", "chat", "responses"]);
const VALID_REASONING_EFFORTS = new Set<ReasoningEffort>(["auto", "none", "low", "medium", "high"]);

export type ResolvedAI = {
  apiBase: string;
  model: string;
  apiKey: string;
  apiMode: ApiMode;
  reasoningEffort: ReasoningEffort;
};

function pickValidEnv<T extends string>(value: string | undefined, validSet: Set<T>, fallback: T): T {
  return value && validSet.has(value as T) ? (value as T) : fallback;
}

export function resolveAISettings(settings: Settings): ResolvedAI {
  const cleanedKey = sanitizeApiKey(settings.apiKey);
  if (cleanedKey) {
    return {
      apiBase: settings.apiBase.trim() || "https://www.packyapi.ai/v1",
      model: settings.model.trim() || "grok-4.7",
      apiKey: cleanedKey,
      apiMode: settings.apiMode,
      reasoningEffort: settings.reasoningEffort,
    };
  }
  return {
    apiBase: process.env.AI_API_BASE?.trim() || settings.apiBase.trim() || "https://www.packyapi.ai/v1",
    model: process.env.AI_MODEL?.trim() || settings.model.trim() || "grok-4.7",
    apiKey: sanitizeApiKey(process.env.AI_API_KEY ?? ""),
    apiMode: pickValidEnv(process.env.AI_API_MODE, VALID_API_MODES, settings.apiMode),
    reasoningEffort: pickValidEnv(process.env.AI_REASONING_EFFORT, VALID_REASONING_EFFORTS, settings.reasoningEffort),
  };
}

function mergeSignal(signal?: AbortSignal, timeoutMs?: number): AbortSignal | undefined {
  const timeoutSig = timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined;
  if (signal && timeoutSig) return AbortSignal.any([signal, timeoutSig]);
  return signal ?? timeoutSig;
}

function fetchJsonServer(
  url: string,
  init: RequestInit,
  signal: AbortSignal | undefined,
  abortMessage: string,
  kind: AIRequestKind,
): Promise<unknown> {
  return fetchApiJson(url, { ...init, signal }, kind, {
    recordLog: recordAILog,
    formatNetworkError: (err, aborted) => {
      if (aborted) return new Error(abortMessage);
      const cause = (err as { cause?: unknown })?.cause;
      const causeMsg = cause instanceof Error ? cause.message : cause ? String(cause) : "";
      const detail = err instanceof Error ? err.message : String(err);
      return new Error(causeMsg ? `${detail} (${causeMsg})` : detail);
    },
    formatHttpError: (detail) => new Error(detail),
  });
}

function requestWithFallback(
  ai: ResolvedAI,
  systemPrompt: string,
  userPrompt: string,
  maxTokens?: number,
  signal?: AbortSignal,
  expectJson = false,
): Promise<{ text: string; finishReason: string }> {
  return executeAIRequest({
    apiBase: ai.apiBase,
    apiKey: ai.apiKey,
    model: ai.model,
    apiMode: ai.apiMode,
    reasoningEffort: ai.reasoningEffort,
    systemPrompt,
    userPrompt,
    maxTokens,
    signal,
    expectJson,
    missingKeyMessage: "尚未配置 AI API Key，请在客户端设置并开启同步，或配置环境变量 AI_API_KEY",
    resolveEndpointUrl: (apiBase, kind) => {
      const base = normalizeBase(apiBase);
      return kind === "responses" ? `${base}/responses` : `${base}/chat/completions`;
    },
    recordLog: recordAILog,
    fetchJson: (url, init, kind) => fetchJsonServer(url, init, signal, "已取消请求", kind),
  });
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

  const date = shanghaiToday();
  return parseGeneratedPassage({
    content,
    finishReason,
    id: `g-${date}-${crypto.randomUUID().slice(0, 8)}`,
    date,
    apiBase: ai.apiBase,
    model: ai.model,
    recordLog: recordAILog,
  });
}

export async function generateRandomPassage(settings: Settings, existingPassages: Passage[]): Promise<Passage> {
  const recentTitles = existingPassages.slice(0, 10).map((p) => p.titleEn.toLowerCase());
  const candidates = TOPICS.filter((t) => !recentTitles.some((rt) => rt.includes(t.split(" ")[0])));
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
