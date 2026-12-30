import type {
  AIProvider,
  AIRouteMode,
  ApiMode,
  Difficulty,
  ErrorTag,
  QuestionKind,
  ReasoningEffort,
} from "../types/domain.ts";

export const DIFFICULTIES = new Set<Difficulty>(["passage-1", "passage-2", "passage-3"]);
export const KINDS = new Set<QuestionKind>([
  "headings",
  "information",
  "features",
  "yes-no",
  "true-false",
  "choice",
  "completion",
]);
export const ERROR_TAGS = new Set<ErrorTag>(["locate", "paraphrase", "vocab", "overinfer", "trap", "time"]);
export const API_MODES = new Set<ApiMode>(["auto", "chat", "responses"]);
export const REASONING_EFFORTS = new Set<ReasoningEffort>(["auto", "none", "low", "medium", "high"]);
export const AI_PROVIDERS = new Set<AIProvider>(["gemini", "openai", "anthropic", "custom"]);
export const AI_ROUTE_MODES = new Set<AIRouteMode>(["auto", "direct", "cloud"]);

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function fail(path: string): never {
  throw new Error(`invalid passage data at ${path}`);
}

export function record(value: unknown, path: string): Record<string, unknown> {
  if (!isPlainObject(value)) fail(path);
  return value;
}

export function text(value: unknown, path: string): string {
  if (typeof value !== "string") fail(path);
  return value;
}

export function optionalText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function list(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) fail(path);
  return value;
}

export function num(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) fail(path);
  return value;
}

export function firstString(row: Record<string, unknown>, keys: string[]): string | undefined {
  for (const k of keys) {
    const val = row[k];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return undefined;
}

export function parseFiniteInt(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && /^\d+$/.test(value.trim())) return Number(value.trim());
  return undefined;
}

export function normalizeParagraphLabel(rawLabel: unknown): string | undefined {
  if (typeof rawLabel === "string" && rawLabel.trim()) {
    const trimmed = rawLabel.trim();
    const match = trimmed.match(/^(?:Paragraph\s+)?([A-Z])$/i);
    if (match?.[1]) return match[1].toUpperCase();
    if (/^\d+$/.test(trimmed)) {
      const n = Number(trimmed);
      return n >= 1 && n <= 26 ? String.fromCharCode(64 + n) : trimmed;
    }
    return trimmed;
  }
  if (typeof rawLabel === "number" && Number.isInteger(rawLabel) && rawLabel >= 1 && rawLabel <= 26) {
    return String.fromCharCode(64 + rawLabel);
  }
  return undefined;
}
