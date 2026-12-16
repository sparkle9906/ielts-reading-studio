import { KIND_LABELS } from "./instructions.ts";
import type { ApiMode, Difficulty, QuestionKind, ReasoningEffort } from "../types/domain.ts";

export type GenerateOptions = {
  difficulty?: Difficulty;
  topic?: string;
  focusKinds?: QuestionKind[];
};

export type AILogFn = (event: string, detail: Record<string, unknown>) => void;

export const NON_CHAT_MODEL_RE =
  /embedding|imagen|veo|aqa|tts|whisper|dall-e|moderation|audio|realtime|bison|gecko|image|nano-banana|lyria|transcribe|live|robotics|computer-use|genie|decision|deep-research/i;

export const PASSAGE_SYSTEM = [
  "You are an IELTS Academic reading test author. Return ONLY a single valid raw JSON object (no markdown fences like ```json, no <think> tags, no prose before or after, do not include id or date).",
  "Required top-level JSON schema:",
  '{"titleEn":"string","titleZh":"string","suggestedMinutes":20,"difficulty":"passage-1|passage-2|passage-3","paragraphs":[{"label":"A","en":"string","zh":"string"}],"groups":[{"kind":"headings|information|features|yes-no|true-false|choice|completion","reuse":false,"wordLimit":2,"options":[{"id":"string","en":"string","zh":"string"}],"questions":[{"number":1,"stemEn":"string","stemZh":"string","options":[{"id":"A","en":"string","zh":"string"}],"answer":"string","alternates":["string"],"locateParagraph":"A","locateQuote":"string","explanation":"string"}]}],"vocab":[{"word":"string","ipa":"string","pos":"string","glossZh":"string","otherSenses":"string","collocations":"string","usage":"string","exampleEn":"string","exampleZh":"string"}],"patterns":[{"structure":"string","usage":"string","quote":"string"}]}',
  "Strict field rules:",
  "1) difficulty must be 'passage-1', 'passage-2', or 'passage-3', with suggestedMinutes = 20.",
  "2) paragraphs: 5-7 rich academic paragraphs labeled 'A'..'G' totaling 750-950 English words (~120-160 words each), written in authentic IELTS Academic register with clear argument progression, empirical detail, and contrasting viewpoints. Every item MUST be an object {label, en, zh} where label is 'A', 'B', etc., and zh faithfully translates en in Simplified Chinese with close 1-to-1 sentence correspondence.",
  "3) groups: 2-3 groups totaling 13 questions numbered sequentially 1..13, each {kind, reuse, wordLimit?, options?, questions}. kind must be one of: headings, information, features, yes-no, true-false, choice, completion.",
  "4) Do NOT include group.options for true-false, yes-no, or completion groups.",
  "5) For true-false: answers must be TRUE, FALSE, or NOT GIVEN. For yes-no: answers must be YES, NO, or NOT GIVEN. Always include all three answer types across the group.",
  "6) For choice: omit group.options and put 4 plausible options {id: 'A'..'D', en, zh} on each question where zh MUST be an accurate Simplified Chinese translation of en (never empty).",
  "7) For headings: set group.options as {id, en, zh} using lowercase Roman numerals ('i'..'viii'/'ix') with 2-3 extra distractor headings where zh MUST be an accurate Simplified Chinese translation of en (never empty); set question.stemEn to 'Paragraph A', 'Paragraph B', etc.",
  "8) For information or features: set group.options using uppercase letters ('A'..'G' or 'A'..'E') with {id, en, zh}, providing Simplified Chinese translation/gloss in zh for features items.",
  "9) Order & paraphrase: questions in true-false, yes-no, choice, and completion groups must follow passage order and paraphrase ideas rather than copying passage sentences verbatim.",
  "10) For completion: MUST set wordLimit (1, 2, or 3). Every answer must be an exact contiguous substring from the passage with word count <= wordLimit, fitting the blank grammatically without duplicating adjacent words in stemEn. Include alternates ONLY when another distinct valid verbatim span <= wordLimit exists; never repeat the main answer.",
  "11) locateParagraph ('A'..'G') and locateQuote must pinpoint the exact evidence; locateQuote must be an exact continuous English quote inside locateParagraph.",
  "12) explanation: concise Simplified Chinese explaining the evidence and ruling out distractors, plus 1-3 key English paraphrase pairs formatted as 'stem phrase ≈ passage phrase' separated by '；' when applicable.",
  "13) vocab: 12-18 B2-C2 academic or context-specific words (avoid overly basic vocabulary) with all 9 fields populated.",
  "14) patterns: 4-6 high-value academic sentence structures from the passage as {structure, usage, quote}, where quote is an exact full English sentence from the passage.",
].join(" ");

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

export function extractModelIdsFromPayload(payload: unknown): string[] {
  if (typeof payload !== "object" || payload === null) return [];
  const row = payload as {
    data?: { id?: unknown }[];
    models?: { id?: unknown; name?: unknown }[];
  };
  const ids: string[] = [];
  if (Array.isArray(row.data)) {
    for (const item of row.data) {
      if (typeof item?.id === "string") ids.push(item.id);
    }
  }
  if (Array.isArray(row.models)) {
    for (const item of row.models) {
      if (typeof item?.name === "string") ids.push(item.name);
      else if (typeof item?.id === "string") ids.push(item.id);
    }
  }
  return cleanModelIds(ids);
}

function collectContentPartsText(parts: unknown[]): string {
  const chunks: string[] = [];
  for (const part of parts) {
    if (typeof part === "string") {
      chunks.push(part);
      continue;
    }
    if (typeof part !== "object" || part === null) continue;
    const p = part as { type?: unknown; text?: unknown; thought?: unknown; content?: unknown };
    if (p.thought === true) continue;
    if (p.type === "thinking" || p.type === "reasoning") continue;
    if (typeof p.text === "string") chunks.push(p.text);
    else if (typeof p.content === "string") chunks.push(p.content);
  }
  return chunks.join("");
}

function extractGeminiNativeText(payload: unknown): string {
  if (typeof payload !== "object" || payload === null) return "";
  const row = payload as {
    candidates?: { content?: { parts?: unknown[] } }[];
  };
  const parts = row.candidates?.[0]?.content?.parts;
  return Array.isArray(parts) ? collectContentPartsText(parts) : "";
}

export function extractResponseMeta(payload: unknown): {
  topKeys: string[];
  finishReason: string;
} {
  if (typeof payload !== "object" || payload === null) {
    return { topKeys: [], finishReason: "" };
  }
  const row = payload as {
    status?: unknown;
    stop_reason?: unknown;
    incomplete_details?: { reason?: unknown };
    choices?: { finish_reason?: unknown }[];
    candidates?: { finishReason?: unknown }[];
  };
  const topKeys = Object.keys(row).slice(0, 12);
  const finishReason =
    (typeof row.choices?.[0]?.finish_reason === "string" ? row.choices[0].finish_reason : "") ||
    (typeof row.candidates?.[0]?.finishReason === "string" ? row.candidates[0].finishReason : "") ||
    (typeof row.stop_reason === "string" ? row.stop_reason : "") ||
    (typeof row.incomplete_details?.reason === "string"
      ? `incomplete:${row.incomplete_details.reason}`
      : typeof row.status === "string" && row.status !== "completed"
        ? row.status
        : "");
  return { topKeys, finishReason };
}

export function extractResponsesText(payload: unknown): string {
  if (typeof payload !== "object" || payload === null) return "";
  const row = payload as {
    output_text?: string;
    output?: { type?: string; content?: { type?: string; text?: string }[] }[] | string;
    choices?: unknown[];
    candidates?: unknown[];
    text?: unknown;
    response?: unknown;
    data?: unknown;
  };
  if (typeof row.output_text === "string" && row.output_text) return row.output_text;
  if (Array.isArray(row.output)) {
    const out: string[] = [];
    for (const item of row.output) {
      if (item?.type !== "message" || !Array.isArray(item.content)) continue;
      for (const part of item.content) {
        if ((part?.type === "output_text" || part?.type === "text" || !part?.type) && typeof part?.text === "string") {
          out.push(part.text);
        }
      }
    }
    if (out.length > 0) return out.join("");
  }
  if (typeof row.output === "string" && row.output) return row.output;
  if (Array.isArray(row.choices)) return extractChatText(payload);
  if (Array.isArray(row.candidates)) return extractGeminiNativeText(payload);
  if (typeof row.text === "string" && row.text) return row.text;
  if (typeof row.response === "string" && row.response) return row.response;
  if (typeof row.data === "object" && row.data !== null) return extractResponsesText(row.data);
  return "";
}

export function extractChatText(payload: unknown): string {
  if (typeof payload !== "object" || payload === null) return "";
  const row = payload as {
    choices?: {
      message?: { content?: unknown };
      delta?: { content?: unknown };
      text?: unknown;
    }[];
    candidates?: unknown[];
    output_text?: unknown;
    output?: unknown;
    text?: unknown;
    response?: unknown;
    data?: unknown;
  };
  const choice = row.choices?.[0];
  if (choice) {
    const content = choice.message?.content ?? choice.delta?.content;
    if (typeof content === "string") return content;
    if (Array.isArray(content)) {
      const joined = collectContentPartsText(content);
      if (joined) return joined;
    }
    if (typeof choice.text === "string" && choice.text) return choice.text;
  }
  const gemini = extractGeminiNativeText(payload);
  if (gemini) return gemini;
  if (typeof row.output_text === "string" && row.output_text) return row.output_text;
  if (Array.isArray(row.output)) return extractResponsesText(payload);
  if (typeof row.text === "string" && row.text) return row.text;
  if (typeof row.response === "string" && row.response) return row.response;
  if (typeof row.data === "object" && row.data !== null) return extractChatText(row.data);
  return "";
}

export function extractAnthropicText(payload: unknown): string {
  if (typeof payload !== "object" || payload === null) return "";
  const row = payload as { content?: { type?: string; text?: string }[] };
  if (!Array.isArray(row.content)) return "";
  return row.content
    .filter((part) => part?.type === "text" && typeof part.text === "string")
    .map((part) => part.text ?? "")
    .join("");
}

/**
 * Parse raw HTTP body text into either a JSON payload or assembled SSE stream text.
 */
export function parseApiResponseBody(rawText: string, kind: "responses" | "chat" | "anthropic" | "models"): unknown {
  const trimmed = rawText.trim();
  if (!trimmed) return {};
  if (/^<(?:!doctype|html)\b/i.test(trimmed)) {
    throw new Error("接口返回了 HTML 页面而非 JSON，请检查 Base URL 是否正确");
  }
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    if (kind !== "models" && /(?:^|\n)\s*data:\s*/.test(trimmed)) {
      const assembled = assembleSseText(trimmed);
      if (assembled) {
        if (kind === "anthropic") return { content: [{ type: "text", text: assembled }] };
        if (kind === "responses") return { output_text: assembled };
        return { choices: [{ message: { content: assembled } }] };
      }
    }
    if (kind !== "models" && trimmed.includes("{")) {
      return { choices: [{ message: { content: trimmed } }] };
    }
    throw new Error(`接口返回内容不是合法的 JSON (${trimmed.slice(0, 80)})`);
  }
}

function assembleSseText(rawSse: string): string {
  const deltaChunks: string[] = [];
  let completedFallback = "";

  for (const rawLine of rawSse.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith("data:")) continue;
    const dataStr = line.slice(5).trim();
    if (!dataStr || dataStr === "[DONE]") continue;
    try {
      const event = JSON.parse(dataStr) as Record<string, unknown>;
      const eventType = typeof event.type === "string" ? event.type : "";

      // OpenAI Responses API SSE events
      if (eventType) {
        if (eventType === "response.output_text.delta" && typeof event.delta === "string") {
          deltaChunks.push(event.delta);
          continue;
        }
        if (eventType === "response.output_text.done" && typeof event.text === "string" && event.text) {
          if (event.text.length > completedFallback.length) completedFallback = event.text;
          continue;
        }
        if (eventType === "response.completed" && typeof event.response === "object" && event.response !== null) {
          const respText = extractResponsesText(event.response);
          if (respText.length > completedFallback.length) completedFallback = respText;
          continue;
        }
        // Anthropic SSE events
        if (eventType === "content_block_delta" && typeof event.delta === "object" && event.delta !== null) {
          const d = event.delta as { type?: unknown; text?: unknown };
          if (d.type === "text_delta" && typeof d.text === "string") {
            deltaChunks.push(d.text);
          }
          continue;
        }
        // Ignore reasoning/thinking/lifecycle SSE events (e.g. response.reasoning_summary_text.delta)
        continue;
      }

      // OpenAI / Gemini Chat Completions SSE chunk
      if (typeof event.delta === "string") {
        deltaChunks.push(event.delta);
        continue;
      }
      if (typeof event.delta === "object" && event.delta !== null) {
        const d = event.delta as { text?: unknown; content?: unknown };
        if (typeof d.text === "string") {
          deltaChunks.push(d.text);
          continue;
        }
        if (typeof d.content === "string") {
          deltaChunks.push(d.content);
          continue;
        }
      }
      const chatText = extractChatText(event);
      if (chatText) deltaChunks.push(chatText);
    } catch {
      // Ignore malformed SSE event frames
    }
  }

  return deltaChunks.length > 0 ? deltaChunks.join("") : completedFallback;
}

function stripThinkBlocks(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<thought>[\s\S]*?<\/thought>/gi, "")
    .trim();
}

function repairJsonText(input: string): string {
  let out = "";
  let inString = false;
  let escaped = false;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
      } else if (ch === "\\") {
        out += ch;
        escaped = true;
      } else if (ch === '"') {
        out += ch;
        inString = false;
      } else if (ch === "\n") {
        out += "\\n";
      } else if (ch === "\r") {
        out += "\\r";
      } else if (ch === "\t") {
        out += "\\t";
      } else {
        out += ch;
      }
    } else {
      if (ch === '"') inString = true;
      out += ch;
    }
  }

  let result = "";
  inString = false;
  escaped = false;
  for (let i = 0; i < out.length; i += 1) {
    const ch = out[i];
    if (inString) {
      result += ch;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      result += ch;
      continue;
    }
    if (ch === ",") {
      let j = i + 1;
      while (j < out.length && /\s/.test(out[j])) j += 1;
      if (out[j] === "}" || out[j] === "]") {
        continue;
      }
    }
    result += ch;
  }
  return result;
}

function tryParseJsonCandidate(candidate: string): { ok: true; value: unknown } | { ok: false } {
  const trimmed = candidate.trim();
  if (!trimmed) return { ok: false };
  for (const attempt of [trimmed, repairJsonText(trimmed)]) {
    try {
      let parsed: unknown = JSON.parse(attempt);
      if (typeof parsed === "string") {
        const inner = parsed.trim();
        if (inner.startsWith("{") || inner.startsWith("[")) {
          parsed = JSON.parse(inner);
        }
      }
      return { ok: true, value: parsed };
    } catch {
      // Try next repair pass
    }
  }
  return { ok: false };
}

function scanBalancedJsonObjects(text: string): string[] {
  const candidates: string[] = [];
  let start = -1;
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "{") {
      if (depth === 0) start = i;
      depth += 1;
    } else if (ch === "}" && depth > 0) {
      depth -= 1;
      if (depth === 0 && start >= 0) {
        candidates.push(text.slice(start, i + 1));
        start = -1;
      }
    }
  }
  return candidates;
}

function looksLikePassageObject(val: unknown): boolean {
  if (typeof val !== "object" || val === null || Array.isArray(val)) return false;
  const row = val as Record<string, unknown>;
  return "paragraphs" in row || "groups" in row || "titleEn" in row || "passage" in row;
}

export function extractJsonObject(text: string): unknown {
  const cleaned = stripThinkBlocks(text);
  const pool: string[] = [];

  const fenceRe = /```(?:json)?\s*([\s\S]*?)```/gi;
  for (const match of cleaned.matchAll(fenceRe)) {
    if (match[1]?.trim()) pool.push(match[1].trim());
  }
  pool.push(cleaned);
  for (const objStr of scanBalancedJsonObjects(cleaned)) {
    pool.push(objStr);
  }
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    pool.push(cleaned.slice(firstBrace, lastBrace + 1));
  }

  let firstParsed: { value: unknown } | null = null;
  for (const candidate of pool) {
    const res = tryParseJsonCandidate(candidate);
    if (!res.ok) continue;
    if (looksLikePassageObject(res.value)) return res.value;
    if (!firstParsed && typeof res.value === "object" && res.value !== null) {
      firstParsed = { value: res.value };
    }
  }
  if (firstParsed) return firstParsed.value;

  const snippet = cleaned.replace(/\s+/g, " ").slice(0, 100);
  throw new Error(
    snippet
      ? `模型返回内容不是合法的 JSON 格式（开头：${snippet}）`
      : "模型返回内容为空或不是合法的 JSON 格式",
  );
}

export function buildGenerateUserPrompt(options: GenerateOptions = {}): string {
  const parts = ["Write one IELTS Academic reading passage with 13 questions. Output ONLY the raw JSON object matching the schema."];
  if (options.difficulty) {
    parts.push(`Target difficulty: ${options.difficulty}.`);
  }
  if (options.topic?.trim()) {
    parts.push(`Topic / subject area: ${options.topic.trim()}.`);
  }
  if (options.focusKinds?.length) {
    const labels = options.focusKinds.map((k) => `${k} (${KIND_LABELS[k].en})`).join(", ");
    parts.push(`Include these question types: ${labels}.`);
  }
  return parts.join(" ");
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
    return {
      model: params.model.trim(),
      ...(!omit && (effort === "low" || effort === "medium" || effort === "high")
        ? { reasoning: { effort } }
        : !omit && effort === "auto"
          ? { reasoning: { effort: "low" } }
          : {}),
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

  const base = normalizeBase(params.apiBase);
  const primary: "responses" | "chat" =
    params.apiMode === "responses"
      ? "responses"
      : params.apiMode === "chat"
        ? "chat"
        : isPackyBase(base)
          ? "responses"
          : "chat";

  const effort = params.reasoningEffort ?? "auto";

  const callWithParamRetries = async (kind: "responses" | "chat"): Promise<string> => {
    let omitEffort = false;
    let omitJsonFormat = !params.expectJson;

    while (true) {
      try {
        return await params.callEndpoint(kind, omitEffort, omitJsonFormat);
      } catch (err) {
        if (params.signal?.aborted) throw err;
        const status = (err as { status?: number }).status;
        const msg = err instanceof Error ? err.message : String(err);
        const isModelOrProviderError = /model_not_found|unknown provider/i.test(msg);

        if (status === 400 && !isModelOrProviderError) {
          const isJsonFormatUnsupported =
            !omitJsonFormat &&
            /response_format|json_object|text\.format|structured|format/i.test(msg);
          if (isJsonFormatUnsupported) {
            omitJsonFormat = true;
            params.onLog?.("retry_without_json_format", { kind, status, msg });
            continue;
          }

          const isEffortUnsupported =
            kind === "chat" &&
            !omitEffort &&
            effort !== "auto" &&
            /reasoning_effort|unsupported|unrecognized|unknown/i.test(msg);
          if (isEffortUnsupported) {
            omitEffort = true;
            params.onLog?.("retry_without_reasoning_effort", { kind, status, msg });
            continue;
          }
        }
        throw err;
      }
    }
  };

  try {
    return await callWithParamRetries(primary);
  } catch (err) {
    if (params.signal?.aborted) throw err;
    const status = (err as { status?: number }).status;
    const msg = err instanceof Error ? err.message : String(err);
    const isModelError = /model_not_found|unknown provider/i.test(msg);
    if (
      params.apiMode === "auto" &&
      (status === 404 || status === 405 || (status === 400 && !isModelError))
    ) {
      const secondary = primary === "responses" ? "chat" : "responses";
      params.onLog?.("protocol_fallback", { from: primary, to: secondary, status, msg });
      try {
        return await callWithParamRetries(secondary);
      } catch (secErr) {
        const secMsg = secErr instanceof Error ? secErr.message : String(secErr);
        if (/protocol_not_supported/i.test(secMsg)) {
          throw err;
        }
        throw secErr;
      }
    }
    throw err;
  }
}
