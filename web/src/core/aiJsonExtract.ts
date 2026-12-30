function stripThinkBlocks(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<thought>[\s\S]*?<\/thought>/gi, "")
    .trim();
}

function escapeControlCharsInStrings(input: string): string {
  let out = "";
  let inString = false;
  let escaped = false;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (!inString) {
      if (ch === '"') inString = true;
      out += ch;
      continue;
    }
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
  }
  return out;
}

function stripTrailingCommas(input: string): string {
  let out = "";
  let inString = false;
  let escaped = false;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === ",") {
      let j = i + 1;
      while (j < input.length && /\s/.test(input[j]!)) j += 1;
      if (input[j] === "}" || input[j] === "]") continue;
    }
    out += ch;
  }
  return out;
}

function repairJsonText(input: string): string {
  return stripTrailingCommas(escapeControlCharsInStrings(input));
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

  for (const match of cleaned.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)) {
    if (match[1]?.trim()) pool.push(match[1].trim());
  }
  pool.push(cleaned);
  pool.push(...scanBalancedJsonObjects(cleaned));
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
