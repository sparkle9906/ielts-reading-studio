import type { ApiMode, ReasoningEffort } from "../types/domain.ts";
import type { AILogFn } from "./aiLogger.ts";

export const NON_CHAT_MODEL_RE =
  /embedding|imagen|veo|aqa|tts|whisper|dall-e|moderation|audio|realtime|bison|gecko|image|nano-banana|lyria|transcribe|live|robotics|computer-use|genie|decision|deep-research/i;

const MODEL_OR_PROVIDER_ERROR_RE = /model_not_found|unknown provider/i;

export function sanitizeApiKey(raw: string): string {
  const googMatch = raw.match(/x-goog-api-key\s*:\s*['"]?([^\s'"\\]+)/i);
  if (googMatch?.[1]) return googMatch[1].trim();
  const anthropicMatch = raw.match(/x-api-key\s*:\s*['"]?([^\s'"\\]+)/i);
  if (anthropicMatch?.[1]) return anthropicMatch[1].trim();
  const bearerMatch = raw.match(/bearer\s+([^\s'"\\]+)/i);
  if (bearerMatch?.[1]) return bearerMatch[1].trim();
  return raw.replace(/[\r\n]+/g, "").trim().replace(/^['"]+|['"]+$/g, "");
}

export function normalizeBase(apiBase: string): string {
  let trimmed = apiBase.trim().replace(/\/+$/, "");
  trimmed = trimmed.replace(/\/(?:responses|chat\/completions|messages|models)$/i, "").replace(/\/+$/, "");
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if ((parsed.protocol === "http:" || parsed.protocol === "https:") && (parsed.pathname === "" || parsed.pathname === "/")) {
      return `${parsed.origin}/v1`;
    }
  } catch {
    // Keep relative or non-standard base as-is
  }
  return trimmed;
}

export function isAnthropicBase(apiBase: string): boolean {
  return normalizeBase(apiBase).toLowerCase().includes("api.anthropic.com");
}

export function isPackyBase(base: string): boolean {
  return base === "https://www.packyapi.ai" || base === "https://www.packyapi.ai/v1";
}

export function cleanModelIds(rawIds: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of rawIds) {
    const cleaned = raw.trim().replace(/^models\//i, "");
    if (!cleaned || NON_CHAT_MODEL_RE.test(cleaned) || seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
  }
  return out.sort();
}

export function buildAnthropicRequestBody(params: {
  model: string;
  systemPrompt: string;
  userPrompt: string;
  reasoningEffort?: ReasoningEffort;
  maxTokens?: number;
}): Record<string, unknown> {
  const effectiveMax = params.maxTokens ?? 8192;
  const effort = params.reasoningEffort ?? "auto";
  const thinkingBudget =
    effort === "low" ? 1024 : effort === "medium" ? 2048 : effort === "high" ? 4096 : 0;

  const body: Record<string, unknown> = {
    model: params.model.trim(),
    max_tokens: effectiveMax,
    system: params.systemPrompt,
    messages: [{ role: "user", content: params.userPrompt }],
  };
  if (thinkingBudget > 0 && effectiveMax > thinkingBudget) {
    body.thinking = { type: "enabled", budget_tokens: thinkingBudget };
  }
  return body;
}

export function buildEndpointRequestBody(params: {
  kind: "responses" | "chat";
  model: string;
  systemPrompt: string;
  userPrompt: string;
  reasoningEffort?: ReasoningEffort;
  maxTokens?: number;
  omitReasoningEffort?: boolean;
  expectJson?: boolean;
  omitResponseFormat?: boolean;
  stream?: boolean;
}): Record<string, unknown> {
  const effort = params.reasoningEffort ?? "auto";
  const omit = Boolean(params.omitReasoningEffort);
  const useJsonFormat = Boolean(params.expectJson) && !params.omitResponseFormat;
  const useStream = params.stream ?? (params.kind === "responses" && Boolean(params.expectJson));

  if (params.kind === "responses") {
    const reasoningField = omit
      ? {}
      : effort === "low" || effort === "medium" || effort === "high"
        ? { reasoning: { effort } }
        : effort === "auto"
          ? { reasoning: { effort: "low" } }
          : {};
    return {
      model: params.model.trim(),
      ...reasoningField,
      ...(useJsonFormat ? { text: { format: { type: "json_object" } } } : {}),
      ...(useStream ? { stream: true } : {}),
      ...(params.maxTokens ? { max_output_tokens: params.maxTokens } : {}),
      input: [
        { role: "system", content: params.systemPrompt },
        { role: "user", content: params.userPrompt },
      ],
    };
  }
  return {
    model: params.model.trim(),
    ...(!omit && effort !== "auto" ? { reasoning_effort: effort } : {}),
    ...(useJsonFormat ? { response_format: { type: "json_object" } } : {}),
    ...(useStream ? { stream: true } : {}),
    ...(params.maxTokens ? { max_tokens: params.maxTokens } : {}),
    messages: [
      { role: "system", content: params.systemPrompt },
      { role: "user", content: params.userPrompt },
    ],
  };
}

function selectPrimaryKind(apiMode: ApiMode, base: string): "responses" | "chat" {
  if (apiMode === "responses") return "responses";
  if (apiMode === "chat") return "chat";
  return isPackyBase(base) ? "responses" : "chat";
}

function getErrorStatusAndMessage(err: unknown): { status?: number; message: string } {
  return {
    status: (err as { status?: number }).status,
    message: err instanceof Error ? err.message : String(err),
  };
}

async function callWithParamRetries(params: {
  kind: "responses" | "chat";
  effort: ReasoningEffort;
  expectJson?: boolean;
  signal?: AbortSignal;
  onLog?: AILogFn;
  callEndpoint: (
    kind: "responses" | "chat",
    omitReasoningEffort: boolean,
    omitResponseFormat?: boolean,
  ) => Promise<string>;
}): Promise<string> {
  let omitEffort = false;
  let omitJsonFormat = !params.expectJson;

  while (true) {
    try {
      return await params.callEndpoint(params.kind, omitEffort, omitJsonFormat);
    } catch (err) {
      if (params.signal?.aborted) throw err;
      const { status, message } = getErrorStatusAndMessage(err);
      if (status !== 400 || MODEL_OR_PROVIDER_ERROR_RE.test(message)) throw err;

      if (!omitJsonFormat && /response_format|json_object|text\.format|structured|format/i.test(message)) {
        omitJsonFormat = true;
        params.onLog?.("retry_without_json_format", { kind: params.kind, status, msg: message });
        continue;
      }

      const effortUnsupported =
        params.kind === "chat" &&
        !omitEffort &&
        params.effort !== "auto" &&
        /reasoning_effort|unsupported|unrecognized|unknown/i.test(message);
      if (effortUnsupported) {
        omitEffort = true;
        params.onLog?.("retry_without_reasoning_effort", { kind: params.kind, status, msg: message });
        continue;
      }
      throw err;
    }
  }
}

export async function runProtocolFallback(params: {
  apiBase: string;
  apiMode: ApiMode;
  reasoningEffort?: ReasoningEffort;
  expectJson?: boolean;
  signal?: AbortSignal;
  onLog?: AILogFn;
  callAnthropic: () => Promise<string>;
  callEndpoint: (
    kind: "responses" | "chat",
    omitReasoningEffort: boolean,
    omitResponseFormat?: boolean,
  ) => Promise<string>;
}): Promise<string> {
  if (isAnthropicBase(params.apiBase)) {
    return params.callAnthropic();
  }

  const primary = selectPrimaryKind(params.apiMode, normalizeBase(params.apiBase));
  const effort = params.reasoningEffort ?? "auto";

  try {
    return await callWithParamRetries({
      kind: primary,
      effort,
      expectJson: params.expectJson,
      signal: params.signal,
      onLog: params.onLog,
      callEndpoint: params.callEndpoint,
    });
  } catch (err) {
    if (params.signal?.aborted) throw err;
    const { status, message } = getErrorStatusAndMessage(err);
    const canFallback =
      params.apiMode === "auto" &&
      (status === 404 || status === 405 || (status === 400 && !MODEL_OR_PROVIDER_ERROR_RE.test(message)));
    if (!canFallback) throw err;

    const secondary = primary === "responses" ? "chat" : "responses";
    params.onLog?.("protocol_fallback", { from: primary, to: secondary, status, msg: message });
    try {
      return await callWithParamRetries({
        kind: secondary,
        effort,
        expectJson: params.expectJson,
        signal: params.signal,
        onLog: params.onLog,
        callEndpoint: params.callEndpoint,
      });
    } catch (secErr) {
      const secMsg = secErr instanceof Error ? secErr.message : String(secErr);
      if (/protocol_not_supported/i.test(secMsg)) throw err;
      throw secErr;
    }
  }
}
