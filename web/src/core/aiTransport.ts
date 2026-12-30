import type { ApiMode, Passage, ReasoningEffort } from "../types/domain.ts";
import { extractJsonObject } from "./aiJsonExtract.ts";
import { previewSnippet } from "./aiLogger.ts";
import {
  buildAnthropicRequestBody,
  buildEndpointRequestBody,
  normalizeBase,
  runProtocolFallback,
} from "./aiProtocol.ts";
import {
  extractAnthropicText,
  extractChatText,
  extractResponseMeta,
  extractResponsesText,
  parseApiResponseBody,
} from "./aiResponse.ts";
import { parseModelPassage } from "./parse.ts";

export type AIRequestKind = "responses" | "chat" | "anthropic" | "models";
export type AILogRecorder = (level: "info" | "error", event: string, detail: Record<string, unknown>) => void;

export async function fetchApiJson(
  url: string,
  init: RequestInit,
  kind: AIRequestKind,
  options: {
    recordLog: AILogRecorder;
    formatNetworkError: (err: unknown, aborted: boolean) => Error;
    formatHttpError: (detail: string, status: number) => Error;
  },
): Promise<unknown> {
  const startedAt = Date.now();
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (err) {
    const aborted = Boolean(init.signal?.aborted) || (err instanceof Error && err.name === "AbortError");
    if (aborted) {
      options.recordLog("error", "http_abort", { kind, url, elapsedMs: Date.now() - startedAt });
    } else {
      const cause = (err as { cause?: unknown })?.cause;
      const causeMsg = cause instanceof Error ? cause.message : cause ? String(cause) : "";
      const detail = err instanceof Error ? err.message : String(err);
      options.recordLog("error", "http_network_error", {
        kind,
        url,
        elapsedMs: Date.now() - startedAt,
        error: causeMsg ? `${detail} (${causeMsg})` : detail,
      });
    }
    throw options.formatNetworkError(err, aborted);
  }

  const contentType = res.headers.get("content-type") ?? "";
  const rawText = await res.text().catch(() => "");

  if (!res.ok) {
    const detail = rawText.replace(/\s+/g, " ").slice(0, 200);
    options.recordLog("error", "http_error", {
      kind,
      url,
      status: res.status,
      contentType,
      elapsedMs: Date.now() - startedAt,
      bodyPreview: detail,
    });
    const err = options.formatHttpError(detail.slice(0, 140) || `HTTP ${res.status}`, res.status);
    (err as Error & { status?: number }).status = res.status;
    throw err;
  }

  try {
    const payload = parseApiResponseBody(rawText, kind);
    const meta = extractResponseMeta(payload);
    options.recordLog("info", "http_ok", {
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
    options.recordLog("error", "http_body_parse_error", {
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

export async function executeAIRequest(params: {
  apiBase: string;
  apiKey: string;
  model: string;
  apiMode: ApiMode;
  reasoningEffort: ReasoningEffort;
  systemPrompt: string;
  userPrompt: string;
  maxTokens?: number;
  signal?: AbortSignal;
  expectJson?: boolean;
  missingKeyMessage: string;
  extraAnthropicHeaders?: Record<string, string>;
  resolveEndpointUrl: (apiBase: string, kind: "responses" | "chat") => string;
  recordLog: AILogRecorder;
  fetchJson: (url: string, init: RequestInit, kind: AIRequestKind) => Promise<unknown>;
}): Promise<{ text: string; finishReason: string }> {
  if (!params.apiKey) {
    throw new Error(params.missingKeyMessage);
  }

  let lastMeta: { topKeys: string[]; finishReason: string } = { topKeys: [], finishReason: "" };

  const text = await runProtocolFallback({
    apiBase: params.apiBase,
    apiMode: params.apiMode,
    reasoningEffort: params.reasoningEffort,
    expectJson: params.expectJson,
    signal: params.signal,
    onLog: (event, detail) => params.recordLog("info", event, detail),
    callAnthropic: async () => {
      const url = `${normalizeBase(params.apiBase)}/messages`;
      const body = buildAnthropicRequestBody({
        model: params.model,
        systemPrompt: params.systemPrompt,
        userPrompt: params.userPrompt,
        reasoningEffort: params.reasoningEffort,
        maxTokens: params.maxTokens,
      });
      const payload = await params.fetchJson(
        url,
        {
          method: "POST",
          signal: params.signal,
          headers: {
            "Content-Type": "application/json",
            "x-api-key": params.apiKey,
            "anthropic-version": "2023-06-01",
            ...params.extraAnthropicHeaders,
          },
          body: JSON.stringify(body),
        },
        "anthropic",
      );
      lastMeta = extractResponseMeta(payload);
      return extractAnthropicText(payload);
    },
    callEndpoint: async (kind, omitReasoningEffort, omitResponseFormat) => {
      const url = params.resolveEndpointUrl(params.apiBase, kind);
      const body = buildEndpointRequestBody({
        kind,
        model: params.model,
        systemPrompt: params.systemPrompt,
        userPrompt: params.userPrompt,
        reasoningEffort: params.reasoningEffort,
        maxTokens: params.maxTokens,
        omitReasoningEffort,
        expectJson: params.expectJson,
        omitResponseFormat,
      });
      const payload = await params.fetchJson(
        url,
        {
          method: "POST",
          signal: params.signal,
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${params.apiKey}`,
          },
          body: JSON.stringify(body),
        },
        kind,
      );
      lastMeta = extractResponseMeta(payload);
      const extracted = kind === "responses" ? extractResponsesText(payload) : extractChatText(payload);
      if (!extracted.trim()) {
        params.recordLog("error", "empty_extracted_text", {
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

export function parseGeneratedPassage(params: {
  content: string;
  finishReason: string;
  id: string;
  date: string;
  apiBase: string;
  model: string;
  recordLog: AILogRecorder;
}): Passage {
  const base = normalizeBase(params.apiBase);
  let raw: unknown;
  try {
    raw = extractJsonObject(params.content);
  } catch (err) {
    params.recordLog("error", "json_extract_failed", {
      base,
      model: params.model,
      finishReason: params.finishReason || undefined,
      contentLen: params.content.length,
      preview: previewSnippet(params.content, 400, 300),
      error: err instanceof Error ? err.message : String(err),
    });
    if (/length|max_tokens|incomplete/i.test(params.finishReason)) {
      throw new Error(
        `模型输出因长度限制被截断 (${params.finishReason}，共 ${params.content.length} 字符)，导致 JSON 不完整，请重试或换用支持更长输出的模型`,
      );
    }
    throw err;
  }

  try {
    const passage = parseModelPassage(raw, params.id, params.date);
    params.recordLog("info", "generate_parsed", {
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
    params.recordLog("error", "passage_schema_invalid", {
      base,
      model: params.model,
      rawKeys,
      error: err instanceof Error ? err.message : String(err),
      preview: previewSnippet(JSON.stringify(raw), 400, 200),
    });
    throw err;
  }
}
