import { inferProviderFromBase } from "../core/parse.ts";
import { PROVIDER_PRESETS } from "../services/aiClient.ts";
import { grade } from "../core/grade.ts";
import { reviewCard, type VocabRating } from "../core/srs.ts";
import type {
  AIProvider,
  AIProviderProfile,
  AttemptRecord,
  Doc,
  ErrorTag,
  Passage,
  PassageHighlight,
  PassageProgress,
  Settings,
} from "../types/domain.ts";

export type Action =
  | { type: "startAttempt"; id: string }
  | { type: "saveAttempt"; id: string; answers: Record<number, string>; flags: number[]; elapsedSec: number }
  | { type: "abandonAttempt"; id: string }
  | { type: "completeAttempt"; id: string; passage: Passage; answers: Record<number, string>; elapsedSec: number }
  | { type: "setErrorTag"; passageId: string; attemptId: string; questionNumber: number; tag: ErrorTag | null }
  | { type: "addHighlight"; passageId: string; highlight: PassageHighlight }
  | { type: "removeHighlight"; passageId: string; highlightId: string }
  | { type: "clearHighlights"; passageId: string }
  | { type: "reviewVocab"; word: string; rating: VocabRating; now?: number }
  | { type: "toggleStarVocab"; word: string }
  | { type: "setSessionSize"; size: number }
  | { type: "keepGenerated"; passage: Passage }
  | { type: "beginGenerated"; passage: Passage }
  | { type: "deleteGenerated"; id: string }
  | { type: "switchAIProvider"; provider: AIProvider }
  | { type: "updateSettings"; patch: Partial<Settings> }
  | { type: "replaceDoc"; doc: Doc };

function aiProfile({ apiBase, model, apiKey, apiMode, reasoningEffort }: Settings): AIProviderProfile {
  return { apiBase, model, apiKey, apiMode, reasoningEffort };
}

function ensureEntry(progress: Record<string, PassageProgress>, id: string): PassageProgress {
  return progress[id] ?? { active: null, attempts: [] };
}

export function seed(
  doc: Doc,
  passages: Passage[],
  attempts: Record<string, Record<number, string>>,
): Doc {
  let progress = doc.progress;
  let changed = false;
  for (const passage of passages) {
    const existing = progress[passage.id];
    if (existing && (existing.attempts.length > 0 || existing.active !== null)) continue;
    const answers = attempts[passage.id] ?? {};
    const result = grade(passage, answers);
    const seededAttempt: AttemptRecord = {
      id: `seeded-${passage.id}`,
      completedAt: passage.date,
      answers,
      elapsedSec: null,
      correct: result.correct,
      total: result.total,
      errorTags: {},
    };
    progress = {
      ...progress,
      [passage.id]: { active: null, attempts: [seededAttempt] },
    };
    changed = true;
  }
  return changed ? { ...doc, progress } : doc;
}

export function reduce(doc: Doc, action: Action): Doc {
  switch (action.type) {
    case "startAttempt": {
      const current = ensureEntry(doc.progress, action.id);
      if (current.active) return doc;
      return {
        ...doc,
        progress: {
          ...doc.progress,
          [action.id]: {
            ...current,
            active: {
              answers: {},
              flags: [],
              elapsedSec: 0,
              startedAt: new Date().toISOString(),
            },
          },
        },
      };
    }

    case "saveAttempt": {
      const current = doc.progress[action.id];
      if (!current?.active) return doc;
      return {
        ...doc,
        progress: {
          ...doc.progress,
          [action.id]: {
            ...current,
            active: {
              ...current.active,
              answers: action.answers,
              flags: action.flags,
              elapsedSec: action.elapsedSec,
            },
          },
        },
      };
    }

    case "abandonAttempt": {
      const current = doc.progress[action.id];
      if (!current?.active) return doc;
      return {
        ...doc,
        progress: {
          ...doc.progress,
          [action.id]: {
            ...current,
            active: null,
            activeClearedAt: new Date().toISOString(),
          },
        },
      };
    }

    case "completeAttempt": {
      const current = ensureEntry(doc.progress, action.id);
      const result = grade(action.passage, action.answers);
      const nowIso = new Date().toISOString();
      const record: AttemptRecord = {
        id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        completedAt: nowIso,
        answers: action.answers,
        elapsedSec: action.elapsedSec,
        correct: result.correct,
        total: result.total,
        errorTags: {},
      };
      return {
        ...doc,
        progress: {
          ...doc.progress,
          [action.id]: {
            active: null,
            activeClearedAt: nowIso,
            attempts: [...current.attempts, record],
          },
        },
      };
    }

    case "setErrorTag": {
      const current = doc.progress[action.passageId];
      if (!current) return doc;
      const attempts = current.attempts.map((att) => {
        if (att.id !== action.attemptId) return att;
        const nextTags = { ...att.errorTags };
        if (action.tag === null) delete nextTags[action.questionNumber];
        else nextTags[action.questionNumber] = action.tag;
        return { ...att, errorTags: nextTags };
      });
      return {
        ...doc,
        progress: {
          ...doc.progress,
          [action.passageId]: { ...current, attempts },
        },
      };
    }

    case "addHighlight": {
      const existing = doc.highlights[action.passageId] ?? [];
      return {
        ...doc,
        highlights: {
          ...doc.highlights,
          [action.passageId]: [...existing, action.highlight],
        },
      };
    }

    case "removeHighlight": {
      const existing = doc.highlights[action.passageId] ?? [];
      const filtered = existing.filter((h) => h.id !== action.highlightId);
      const next = { ...doc.highlights };
      if (filtered.length) next[action.passageId] = filtered;
      else delete next[action.passageId];
      return { ...doc, highlights: next };
    }

    case "clearHighlights": {
      const next = { ...doc.highlights };
      delete next[action.passageId];
      return { ...doc, highlights: next };
    }

    case "reviewVocab": {
      const key = action.word.trim().toLowerCase();
      if (!key) return doc;
      const nextState = reviewCard(doc.vocabSrs[key], action.rating, action.now ?? Date.now());
      return {
        ...doc,
        vocabSrs: {
          ...doc.vocabSrs,
          [key]: nextState,
        },
      };
    }

    case "toggleStarVocab": {
      const key = action.word.trim().toLowerCase();
      if (!key) return doc;
      const prev = doc.vocabSrs[key] ?? {
        level: 0 as const,
        correctStreak: 0,
        misses: 0,
        nextDueAt: 0,
        lastReviewedAt: 0,
        starred: false,
      };
      return {
        ...doc,
        vocabSrs: {
          ...doc.vocabSrs,
          [key]: { ...prev, starred: !prev.starred },
        },
      };
    }

    case "setSessionSize": {
      if (!Number.isFinite(action.size)) return doc;
      return { ...doc, sessionSize: Math.max(1, Math.min(100, Math.floor(action.size))) };
    }

    case "keepGenerated": {
      if (doc.passages.some((p) => p.id === action.passage.id)) return doc;
      const deletedPassages = { ...doc.deletedPassages };
      delete deletedPassages[action.passage.id];
      return {
        ...doc,
        passages: [action.passage, ...doc.passages],
        deletedPassages,
        progress: {
          ...doc.progress,
          [action.passage.id]: { active: null, attempts: [] },
        },
      };
    }

    case "beginGenerated": {
      const exists = doc.passages.some((p) => p.id === action.passage.id);
      const passages = exists ? doc.passages : [action.passage, ...doc.passages];
      const deletedPassages = { ...doc.deletedPassages };
      delete deletedPassages[action.passage.id];
      const current = ensureEntry(doc.progress, action.passage.id);
      return {
        ...doc,
        passages,
        deletedPassages,
        progress: {
          ...doc.progress,
          [action.passage.id]: {
            ...current,
            active: current.active ?? {
              answers: {},
              flags: [],
              elapsedSec: 0,
              startedAt: new Date().toISOString(),
            },
          },
        },
      };
    }

    case "deleteGenerated": {
      const passages = doc.passages.filter((p) => p.id !== action.id);
      const progress = { ...doc.progress };
      const highlights = { ...doc.highlights };
      delete progress[action.id];
      delete highlights[action.id];
      return {
        ...doc,
        passages,
        progress,
        highlights,
        deletedPassages: { ...doc.deletedPassages, [action.id]: Date.now() },
      };
    }

    case "switchAIProvider": {
      const current = doc.settings.aiProvider ?? inferProviderFromBase(doc.settings.apiBase);
      const next = action.provider;
      if (next === current) return doc;
      const preset = next === "custom" ? undefined : PROVIDER_PRESETS[next];
      const profile = doc.settings.providerProfiles?.[next] ?? {
        apiBase: preset?.apiBase ?? "",
        model: preset?.models[0] ?? "",
        apiKey: "",
        apiMode: preset?.apiMode ?? "auto",
        reasoningEffort: "auto",
      };
      return {
        ...doc,
        settings: {
          ...doc.settings,
          ...profile,
          aiProvider: next,
          providerProfiles: {
            ...doc.settings.providerProfiles,
            [current]: aiProfile(doc.settings),
            [next]: profile,
          },
        },
        settingsUpdatedAt: Date.now(),
      };
    }

    case "updateSettings": {
      const { bot, providerProfiles, ...patch } = action.patch;
      const settings = {
        ...doc.settings,
        ...patch,
        providerProfiles: providerProfiles
          ? { ...doc.settings.providerProfiles, ...providerProfiles }
          : doc.settings.providerProfiles,
        bot: bot ? { ...doc.settings.bot, ...bot } : doc.settings.bot,
      };
      const { apiBase, apiKey, model, apiMode, reasoningEffort } = patch;
      if ([apiBase, apiKey, model, apiMode, reasoningEffort].some((value) => value !== undefined)) {
        const active = settings.aiProvider ?? inferProviderFromBase(doc.settings.apiBase);
        settings.aiProvider = active;
        settings.providerProfiles = { ...settings.providerProfiles, [active]: aiProfile(settings) };
      }
      return { ...doc, settings, settingsUpdatedAt: Date.now() };
    }

    case "replaceDoc": {
      return action.doc;
    }
  }
}
