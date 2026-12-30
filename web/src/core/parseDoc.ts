import type {
  Accent,
  ActiveAttempt,
  AIProvider,
  AIProviderProfile,
  AIRouteMode,
  ApiMode,
  AttemptRecord,
  Doc,
  ErrorTag,
  HighlightColor,
  Passage,
  PassageHighlight,
  PassageProgress,
  ReasoningEffort,
  Settings,
  VocabSrsState,
} from "../types/domain.ts";
import { parsePassage } from "./parsePassage.ts";
import {
  AI_PROVIDERS,
  AI_ROUTE_MODES,
  API_MODES,
  ERROR_TAGS,
  REASONING_EFFORTS,
  fail,
  isPlainObject,
  record,
} from "./parsePrimitives.ts";

export function inferProviderFromBase(apiBase: string): AIProvider {
  const norm = apiBase
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/(?:responses|chat\/completions|messages|models)$/i, "")
    .toLowerCase();
  if (norm === "https://generativelanguage.googleapis.com/v1beta/openai") return "gemini";
  if (norm === "https://api.openai.com" || norm === "https://api.openai.com/v1") return "openai";
  if (norm === "https://api.anthropic.com" || norm === "https://api.anthropic.com/v1") return "anthropic";
  return "custom";
}

export function defaultBotSettings() {
  return {
    enabled: true,
    pushTime: "09:00",
    timezone: "Asia/Shanghai",
    chatId: "",
  };
}

export function defaultSettings(): Settings {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
  return {
    apiBase: env.VITE_API_BASE || "https://www.packyapi.ai/v1",
    model: env.VITE_API_MODEL || "grok-4.7",
    apiKey: env.VITE_API_KEY || "",
    apiMode: "auto",
    reasoningEffort: "auto",
    aiRoute: "auto",
    fontSize: "md",
    showTimer: true,
    accent: "uk",
    bot: defaultBotSettings(),
  };
}

export function emptyDoc(): Doc {
  return {
    schemaVersion: 2,
    progress: {},
    highlights: {},
    vocabSrs: {},
    sessionSize: 10,
    settings: defaultSettings(),
    settingsUpdatedAt: 0,
    passages: [],
    deletedPassages: {},
  };
}

function parseAnswers(value: unknown, path: string): Record<number, string> {
  if (!isPlainObject(value)) return {};
  const out: Record<number, string> = {};
  for (const [key, item] of Object.entries(value)) {
    const qNum = Number(key);
    if (!Number.isInteger(qNum)) continue;
    if (typeof item === "string") out[qNum] = item;
    else fail(`${path}.${key}`);
  }
  return out;
}

export function parseAttempts(value: unknown): Record<string, Record<number, string>> {
  const row = record(value, "attempts");
  const out: Record<string, Record<number, string>> = {};
  for (const [id, item] of Object.entries(row)) out[id] = parseAnswers(item, `attempts.${id}`);
  return out;
}

function parseErrorTags(value: unknown): Record<number, ErrorTag> {
  if (!isPlainObject(value)) return {};
  const out: Record<number, ErrorTag> = {};
  for (const [key, item] of Object.entries(value)) {
    const qNum = Number(key);
    if (!Number.isInteger(qNum)) continue;
    if (typeof item === "string" && ERROR_TAGS.has(item as ErrorTag)) {
      out[qNum] = item as ErrorTag;
    }
  }
  return out;
}

function parseAttemptRecord(value: unknown, index: number): AttemptRecord | null {
  if (!isPlainObject(value)) return null;
  if (typeof value.correct !== "number" || typeof value.total !== "number") return null;
  return {
    id: typeof value.id === "string" && value.id ? value.id : `att-${index}`,
    completedAt: typeof value.completedAt === "string" && value.completedAt ? value.completedAt : new Date().toISOString(),
    answers: parseAnswers(value.answers, "answers"),
    elapsedSec: typeof value.elapsedSec === "number" && Number.isFinite(value.elapsedSec) ? value.elapsedSec : null,
    correct: value.correct,
    total: value.total,
    errorTags: parseErrorTags(value.errorTags),
  };
}

function parseActiveAttempt(value: unknown): ActiveAttempt | null {
  if (!isPlainObject(value)) return null;
  const flags = Array.isArray(value.flags)
    ? value.flags.filter((f): f is number => typeof f === "number" && Number.isInteger(f))
    : [];
  return {
    answers: parseAnswers(value.answers, "active.answers"),
    flags,
    elapsedSec: typeof value.elapsedSec === "number" && Number.isFinite(value.elapsedSec) ? value.elapsedSec : 0,
    startedAt: typeof value.startedAt === "string" ? value.startedAt : new Date().toISOString(),
  };
}

function parsePassageProgress(id: string, value: unknown): PassageProgress | null {
  if (!isPlainObject(value)) return null;

  if ("attempts" in value || "active" in value) {
    const attempts: AttemptRecord[] = [];
    if (Array.isArray(value.attempts)) {
      value.attempts.forEach((item, idx) => {
        const parsed = parseAttemptRecord(item, idx);
        if (parsed) attempts.push(parsed);
      });
    }
    const active = value.active ? parseActiveAttempt(value.active) : null;
    const activeClearedAt =
      typeof value.activeClearedAt === "string" && value.activeClearedAt ? value.activeClearedAt : undefined;
    return activeClearedAt ? { active, attempts, activeClearedAt } : { active, attempts };
  }

  // v1 legacy migration
  const status = value.status;
  if (status === "unread") return { active: null, attempts: [] };
  if (status === "in-progress") {
    return {
      active: {
        answers: parseAnswers(value.answers, `v1.${id}.answers`),
        flags: [],
        elapsedSec: typeof value.elapsedSec === "number" ? value.elapsedSec : 0,
        startedAt: new Date().toISOString(),
      },
      attempts: [],
    };
  }
  if (status === "completed" && typeof value.correct === "number" && typeof value.total === "number") {
    return {
      active: null,
      attempts: [
        {
          id: `migrated-${id}`,
          completedAt: /^\d{4}-\d{2}-\d{2}/.test(id) ? id.slice(0, 10) : new Date().toISOString(),
          answers: parseAnswers(value.answers, `v1.${id}.answers`),
          elapsedSec: typeof value.elapsedSec === "number" ? value.elapsedSec : null,
          correct: value.correct,
          total: value.total,
          errorTags: {},
        },
      ],
    };
  }
  return null;
}

function parseProgressMap(raw: unknown): Record<string, PassageProgress> {
  const progress: Record<string, PassageProgress> = {};
  if (!isPlainObject(raw)) return progress;
  for (const [id, item] of Object.entries(raw)) {
    try {
      const parsed = parsePassageProgress(id, item);
      if (parsed) progress[id] = parsed;
    } catch {
      continue;
    }
  }
  return progress;
}

function parsePassageLists(candidates: unknown[]): Passage[] {
  const passages: Passage[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (!Array.isArray(candidate)) continue;
    for (const item of candidate) {
      try {
        const parsed = parsePassage(item);
        if (!seen.has(parsed.id)) {
          seen.add(parsed.id);
          passages.push(parsed);
        }
      } catch {
        continue;
      }
    }
  }
  return passages;
}

function parseHighlights(value: unknown): Record<string, PassageHighlight[]> {
  if (!isPlainObject(value)) return {};
  const out: Record<string, PassageHighlight[]> = {};
  for (const [passageId, items] of Object.entries(value)) {
    if (!Array.isArray(items)) continue;
    const valid: PassageHighlight[] = [];
    for (const item of items) {
      if (typeof item !== "object" || item === null) continue;
      const r = item as Record<string, unknown>;
      if (
        typeof r.id === "string" &&
        typeof r.paragraphLabel === "string" &&
        typeof r.start === "number" &&
        typeof r.end === "number" &&
        r.end > r.start &&
        (r.color === "yellow" || r.color === "cyan")
      ) {
        valid.push({
          id: r.id,
          paragraphLabel: r.paragraphLabel,
          start: r.start,
          end: r.end,
          color: r.color as HighlightColor,
        });
      }
    }
    if (valid.length) out[passageId] = valid;
  }
  return out;
}

function parseVocabSrs(row: Record<string, unknown>): Record<string, VocabSrsState> {
  const out: Record<string, VocabSrsState> = {};
  if (isPlainObject(row.vocabSrs)) {
    for (const [word, item] of Object.entries(row.vocabSrs)) {
      if (typeof item !== "object" || item === null) continue;
      const r = item as Record<string, unknown>;
      const level = r.level === 0 || r.level === 1 || r.level === 2 || r.level === 3 ? r.level : 0;
      out[word.toLowerCase()] = {
        level,
        correctStreak: typeof r.correctStreak === "number" ? r.correctStreak : 0,
        misses: typeof r.misses === "number" ? r.misses : 0,
        nextDueAt: typeof r.nextDueAt === "number" ? r.nextDueAt : 0,
        lastReviewedAt: typeof r.lastReviewedAt === "number" ? r.lastReviewedAt : 0,
        starred: r.starred === true,
      };
    }
    return out;
  }

  // v1 legacy misses migration
  if (isPlainObject(row.misses)) {
    for (const [word, misses] of Object.entries(row.misses)) {
      if (typeof misses === "number" && Number.isFinite(misses) && misses > 0) {
        out[word.toLowerCase()] = {
          level: 0,
          correctStreak: 0,
          misses,
          nextDueAt: 0,
          lastReviewedAt: 0,
          starred: false,
        };
      }
    }
  }
  return out;
}

function parseDeletedPassages(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isPlainObject(raw)) return out;
  for (const [id, ts] of Object.entries(raw)) {
    if (typeof ts === "number" && Number.isFinite(ts) && ts > 0) {
      out[id] = ts;
    }
  }
  return out;
}

function pickNonEmptySetting(stored: unknown, fallback: string): string {
  if (typeof stored !== "string") return fallback;
  return stored.replace(/\/$/, "") ? stored : fallback;
}

function parseProviderProfiles(
  raw: unknown,
  activeProvider: AIProvider,
  activeProfile: AIProviderProfile,
): Partial<Record<AIProvider, AIProviderProfile>> {
  const profiles: Partial<Record<AIProvider, AIProviderProfile>> = {};
  if (isPlainObject(raw)) {
    for (const key of AI_PROVIDERS) {
      const entry = raw[key];
      if (!isPlainObject(entry)) continue;
      profiles[key] = {
        apiBase: typeof entry.apiBase === "string" ? entry.apiBase : "",
        model: typeof entry.model === "string" ? entry.model : "",
        apiKey: typeof entry.apiKey === "string" ? entry.apiKey : "",
        apiMode: typeof entry.apiMode === "string" && API_MODES.has(entry.apiMode as ApiMode) ? (entry.apiMode as ApiMode) : "auto",
        reasoningEffort:
          typeof entry.reasoningEffort === "string" && REASONING_EFFORTS.has(entry.reasoningEffort as ReasoningEffort)
            ? (entry.reasoningEffort as ReasoningEffort)
            : "auto",
      };
    }
  }
  if (!profiles[activeProvider]) {
    profiles[activeProvider] = activeProfile;
  }
  return profiles;
}

function parseSettings(rawSettings: unknown, defaults: Settings): Settings {
  const sRow = typeof rawSettings === "object" && rawSettings !== null ? (rawSettings as Record<string, unknown>) : {};
  const fontSize =
    sRow.fontSize === "sm" || sRow.fontSize === "md" || sRow.fontSize === "lg" ? sRow.fontSize : defaults.fontSize;
  const apiMode =
    typeof sRow.apiMode === "string" && API_MODES.has(sRow.apiMode as ApiMode)
      ? (sRow.apiMode as ApiMode)
      : defaults.apiMode;
  const reasoningEffort =
    typeof sRow.reasoningEffort === "string" && REASONING_EFFORTS.has(sRow.reasoningEffort as ReasoningEffort)
      ? (sRow.reasoningEffort as ReasoningEffort)
      : defaults.reasoningEffort;
  const accent: Accent = sRow.accent === "us" ? "us" : defaults.accent;

  const bRow = typeof sRow.bot === "object" && sRow.bot !== null ? (sRow.bot as Record<string, unknown>) : {};
  const pushTime =
    typeof bRow.pushTime === "string" && /^\d{2}:\d{2}$/.test(bRow.pushTime) ? bRow.pushTime : defaults.bot.pushTime;

  const explicitProvider =
    typeof sRow.aiProvider === "string" && AI_PROVIDERS.has(sRow.aiProvider as AIProvider)
      ? (sRow.aiProvider as AIProvider)
      : undefined;
  const apiBase =
    explicitProvider && typeof sRow.apiBase === "string"
      ? sRow.apiBase
      : pickNonEmptySetting(sRow.apiBase, defaults.apiBase);
  const model =
    explicitProvider && typeof sRow.model === "string" ? sRow.model : pickNonEmptySetting(sRow.model, defaults.model);
  const apiKey = typeof sRow.apiKey === "string" && (explicitProvider || sRow.apiKey) ? sRow.apiKey : defaults.apiKey;
  const aiRoute: AIRouteMode =
    typeof sRow.aiRoute === "string" && AI_ROUTE_MODES.has(sRow.aiRoute as AIRouteMode)
      ? (sRow.aiRoute as AIRouteMode)
      : "auto";
  const aiProvider = explicitProvider ?? inferProviderFromBase(apiBase);

  return {
    apiBase,
    model,
    apiKey,
    apiMode,
    reasoningEffort,
    aiProvider,
    aiRoute,
    providerProfiles: parseProviderProfiles(sRow.providerProfiles, aiProvider, {
      apiBase,
      model,
      apiKey,
      apiMode,
      reasoningEffort,
    }),
    fontSize,
    showTimer: typeof sRow.showTimer === "boolean" ? sRow.showTimer : defaults.showTimer,
    accent,
    bot: {
      enabled: typeof bRow.enabled === "boolean" ? bRow.enabled : defaults.bot.enabled,
      pushTime,
      timezone: typeof bRow.timezone === "string" && bRow.timezone ? bRow.timezone : defaults.bot.timezone,
      chatId: typeof bRow.chatId === "string" ? bRow.chatId : defaults.bot.chatId,
    },
  };
}

export function parseDoc(value: unknown): Doc {
  const empty = emptyDoc();

  // Support importing a raw Passage[] JSON array directly
  if (Array.isArray(value)) {
    return { ...empty, passages: parsePassageLists([value]) };
  }

  if (typeof value !== "object" || value === null) return empty;
  const row = value as Record<string, unknown>;

  return {
    schemaVersion: 2,
    progress: parseProgressMap(row.progress),
    highlights: parseHighlights(row.highlights),
    vocabSrs: parseVocabSrs(row),
    sessionSize: typeof row.sessionSize === "number" && row.sessionSize >= 1 ? Math.floor(row.sessionSize) : empty.sessionSize,
    settings: parseSettings(row.settings, empty.settings),
    settingsUpdatedAt:
      typeof row.settingsUpdatedAt === "number" && Number.isFinite(row.settingsUpdatedAt) ? row.settingsUpdatedAt : 0,
    passages: parsePassageLists([row.passages, row.generated]),
    deletedPassages: parseDeletedPassages(row.deletedPassages),
  };
}
