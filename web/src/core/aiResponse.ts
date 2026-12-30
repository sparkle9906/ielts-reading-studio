import { cleanModelIds } from "./aiProtocol.ts";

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
  let finishReason = "";
  if (typeof row.choices?.[0]?.finish_reason === "string") {
    finishReason = row.choices[0].finish_reason;
  } else if (typeof row.candidates?.[0]?.finishReason === "string") {
    finishReason = row.candidates[0].finishReason;
  } else if (typeof row.stop_reason === "string") {
    finishReason = row.stop_reason;
  } else if (typeof row.incomplete_details?.reason === "string") {
    finishReason = `incomplete:${row.incomplete_details.reason}`;
  } else if (typeof row.status === "string" && row.status !== "completed") {
    finishReason = row.status;
  }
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

function extractSseEvent(event: Record<string, unknown>): { delta?: string; fallback?: string } {
  const eventType = typeof event.type === "string" ? event.type : "";
  if (eventType) {
    if (eventType === "response.output_text.delta" && typeof event.delta === "string") {
      return { delta: event.delta };
    }
    if (eventType === "response.output_text.done" && typeof event.text === "string" && event.text) {
      return { fallback: event.text };
    }
    if (eventType === "response.completed" && typeof event.response === "object" && event.response !== null) {
      return { fallback: extractResponsesText(event.response) };
    }
    if (eventType === "content_block_delta" && typeof event.delta === "object" && event.delta !== null) {
      const d = event.delta as { type?: unknown; text?: unknown };
      if (d.type === "text_delta" && typeof d.text === "string") {
        return { delta: d.text };
      }
    }
    // Ignore reasoning/thinking/lifecycle SSE events (e.g. response.reasoning_summary_text.delta)
    return {};
  }

  if (typeof event.delta === "string") return { delta: event.delta };
  if (typeof event.delta === "object" && event.delta !== null) {
    const d = event.delta as { text?: unknown; content?: unknown };
    if (typeof d.text === "string") return { delta: d.text };
    if (typeof d.content === "string") return { delta: d.content };
  }
  const chatText = extractChatText(event);
  return chatText ? { delta: chatText } : {};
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
      const { delta, fallback } = extractSseEvent(event);
      if (delta !== undefined) deltaChunks.push(delta);
      if (fallback && fallback.length > completedFallback.length) completedFallback = fallback;
    } catch {
      // Ignore malformed SSE event frames
    }
  }

  return deltaChunks.length > 0 ? deltaChunks.join("") : completedFallback;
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
