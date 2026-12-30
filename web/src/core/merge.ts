import type {
  ActiveAttempt,
  AIProvider,
  AIProviderProfile,
  Doc,
  Option,
  Passage,
  PassageProgress,
  QuestionGroup,
  Settings,
  VocabSrsState,
} from "../types/domain.ts";
import { grade } from "./grade.ts";

function mergeOptionsZh(primary: Option[] | undefined, fallback: Option[] | undefined): Option[] | undefined {
  if (!primary || !fallback || fallback.length === 0) return primary;
  const fbMap = new Map(fallback.map((o) => [o.id.trim().toLowerCase(), o]));
  let changed = false;
  const next = primary.map((opt) => {
    if (opt.zh.trim()) return opt;
    const fb = fbMap.get(opt.id.trim().toLowerCase());
    if (fb && fb.zh.trim()) {
      changed = true;
      return { ...opt, zh: fb.zh };
    }
    return opt;
  });
  return changed ? next : primary;
}

export function mergePassageTranslations(primary: Passage, fallback: Passage): Passage {
  let groupsChanged = false;
  const nextGroups: QuestionGroup[] = primary.groups.map((g, gi) => {
    const fbGroup = fallback.groups[gi];
    if (!fbGroup || fbGroup.kind !== g.kind) return g;

    const mergedGroupOpts = mergeOptionsZh(g.options, fbGroup.options);
    const fbQByNum = new Map(fbGroup.questions.map((q) => [q.number, q]));
    let qChanged = false;
    const nextQuestions = g.questions.map((q) => {
      const fbQ = fbQByNum.get(q.number);
      if (!fbQ) return q;
      const nextStemZh = q.stemZh.trim() ? q.stemZh : fbQ.stemZh;
      const nextOpts = mergeOptionsZh(q.options, fbQ.options);
      if (nextStemZh !== q.stemZh || nextOpts !== q.options) {
        qChanged = true;
        return {
          ...q,
          stemZh: nextStemZh,
          ...(nextOpts ? { options: nextOpts } : {}),
        };
      }
      return q;
    });

    if (mergedGroupOpts !== g.options || qChanged) {
      groupsChanged = true;
      return {
        ...g,
        ...(mergedGroupOpts ? { options: mergedGroupOpts } : {}),
        questions: nextQuestions,
      };
    }
    return g;
  });

  return groupsChanged ? { ...primary, groups: nextGroups } : primary;
}

export type DocImportMode = "merge" | "replace";

export type DocImportSummary = {
  passageWithProgressCount: number;
  totalAttemptsCount: number;
  activeCount: number;
  passagesCount: number;
  highlightCount: number;
  vocabStateCount: number;
  starredVocabCount: number;
  hasApiKey: boolean;
};

function canonicalAttemptKey(attemptId: string, passageId: string): string {
  if (attemptId === `seed-${passageId}` || attemptId === `seeded-${passageId}`) {
    return `seeded-${passageId}`;
  }
  return attemptId;
}

export function parseTimestampMs(raw: string | undefined | null): number {
  if (!raw) return 0;
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const parsed = Date.parse(`${trimmed}T00:00:00Z`);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? parsed : 0;
}

function pickNewerClearedAt(a?: string, b?: string): string | undefined {
  if (!a) return b;
  if (!b) return a;
  return parseTimestampMs(a) >= parseTimestampMs(b) ? a : b;
}

function pickActive(a: ActiveAttempt | null, b: ActiveAttempt | null): ActiveAttempt | null {
  if (!a) return b;
  if (!b) return a;
  const aStart = parseTimestampMs(a.startedAt);
  const bStart = parseTimestampMs(b.startedAt);
  if (bStart > aStart) return b;
  if (aStart > bStart) return a;
  const aAns = Object.keys(a.answers).length;
  const bAns = Object.keys(b.answers).length;
  if (bAns > aAns || (bAns === aAns && b.elapsedSec > a.elapsedSec)) return b;
  return a;
}

export function sanitizeProgressEntry(
  entry: PassageProgress,
  passage?: Passage,
): PassageProgress {
  let clearedMs = parseTimestampMs(entry.activeClearedAt);
  const attempts = entry.attempts.map((att) => {
    const compMs = parseTimestampMs(att.completedAt);
    if (compMs > clearedMs) clearedMs = compMs;
    if (passage && Object.keys(att.answers).length > 0) {
      const graded = grade(passage, att.answers);
      if (graded.correct !== att.correct || graded.total !== att.total) {
        return { ...att, correct: graded.correct, total: graded.total };
      }
    }
    return att;
  });

  let active = entry.active;
  if (active && clearedMs > 0 && parseTimestampMs(active.startedAt) <= clearedMs) {
    active = null;
  }

  return entry.activeClearedAt
    ? { active, attempts, activeClearedAt: entry.activeClearedAt }
    : { active, attempts };
}

export function summarizeDoc(doc: Doc): DocImportSummary {
  let passageWithProgressCount = 0;
  let totalAttemptsCount = 0;
  let activeCount = 0;

  for (const entry of Object.values(doc.progress)) {
    if (entry.attempts.length > 0 || entry.active !== null) {
      passageWithProgressCount += 1;
    }
    totalAttemptsCount += entry.attempts.length;
    if (entry.active !== null) {
      activeCount += 1;
    }
  }

  let highlightCount = 0;
  for (const list of Object.values(doc.highlights)) {
    highlightCount += list.length;
  }

  let starredVocabCount = 0;
  const vocabEntries = Object.values(doc.vocabSrs);
  for (const state of vocabEntries) {
    if (state.starred) starredVocabCount += 1;
  }

  return {
    passageWithProgressCount,
    totalAttemptsCount,
    activeCount,
    passagesCount: doc.passages.length,
    highlightCount,
    vocabStateCount: vocabEntries.length,
    starredVocabCount,
    hasApiKey: doc.settings.apiKey.trim().length > 0,
  };
}

function mergeDeletedPassages(
  currentDeleted: Record<string, number>,
  incomingDeleted: Record<string, number>,
): Record<string, number> {
  const merged: Record<string, number> = { ...currentDeleted };
  for (const [id, ts] of Object.entries(incomingDeleted)) {
    merged[id] = Math.max(merged[id] ?? 0, ts);
  }
  return merged;
}

function mergePassages(
  currentPassages: Passage[],
  incomingPassages: Passage[],
  deletedPassages: Record<string, number>,
): Passage[] {
  const indexById = new Map<string, number>();
  const passages: Passage[] = [];
  for (const p of [...currentPassages, ...incomingPassages]) {
    if (deletedPassages[p.id] !== undefined) continue;
    const existingIdx = indexById.get(p.id);
    if (existingIdx !== undefined) {
      passages[existingIdx] = mergePassageTranslations(passages[existingIdx]!, p);
      continue;
    }
    indexById.set(p.id, passages.length);
    passages.push(p);
  }
  return passages;
}

function mergePassageProgressEntry(
  passageId: string,
  curEntry: PassageProgress,
  incEntry: PassageProgress,
  passage?: Passage,
): PassageProgress {
  const attempts = [...curEntry.attempts];
  const indexByKey = new Map<string, number>();
  attempts.forEach((att, idx) => {
    indexByKey.set(canonicalAttemptKey(att.id, passageId), idx);
  });

  for (const incAtt of incEntry.attempts) {
    const key = canonicalAttemptKey(incAtt.id, passageId);
    const existingIdx = indexByKey.get(key);
    if (existingIdx !== undefined) {
      const existing = attempts[existingIdx]!;
      attempts[existingIdx] = {
        ...existing,
        errorTags: { ...incAtt.errorTags, ...existing.errorTags },
      };
    } else {
      indexByKey.set(key, attempts.length);
      attempts.push(incAtt);
    }
  }

  attempts.sort((a, b) => a.completedAt.localeCompare(b.completedAt));

  const active = pickActive(curEntry.active, incEntry.active);
  const activeClearedAt = pickNewerClearedAt(curEntry.activeClearedAt, incEntry.activeClearedAt);
  return sanitizeProgressEntry(
    activeClearedAt ? { active, attempts, activeClearedAt } : { active, attempts },
    passage,
  );
}

function mergeProgress(
  currentProgress: Record<string, PassageProgress>,
  incomingProgress: Record<string, PassageProgress>,
  deletedPassages: Record<string, number>,
  passageById: Map<string, Passage>,
): Record<string, PassageProgress> {
  const progress: Record<string, PassageProgress> = {};
  const allIds = new Set([...Object.keys(currentProgress), ...Object.keys(incomingProgress)]);
  for (const passageId of allIds) {
    if (deletedPassages[passageId] !== undefined) continue;
    const curEntry = currentProgress[passageId] ?? { active: null, attempts: [] };
    const incEntry = incomingProgress[passageId] ?? { active: null, attempts: [] };
    progress[passageId] = mergePassageProgressEntry(passageId, curEntry, incEntry, passageById.get(passageId));
  }
  return progress;
}

function mergeHighlights(
  currentHighlights: Doc["highlights"],
  incomingHighlights: Doc["highlights"],
  deletedPassages: Record<string, number>,
): Doc["highlights"] {
  const highlights = { ...currentHighlights };
  for (const [passageId, incList] of Object.entries(incomingHighlights)) {
    const curList = highlights[passageId] ?? [];
    const seen = new Set(curList.map((h) => h.id));
    const mergedList = [...curList];
    for (const h of incList) {
      if (!seen.has(h.id)) {
        mergedList.push(h);
        seen.add(h.id);
      }
    }
    if (mergedList.length > 0) {
      highlights[passageId] = mergedList;
    }
  }
  for (const deletedId of Object.keys(deletedPassages)) {
    delete highlights[deletedId];
  }
  return highlights;
}

function mergeVocabSrs(
  currentVocab: Record<string, VocabSrsState>,
  incomingVocab: Record<string, VocabSrsState>,
): Record<string, VocabSrsState> {
  const vocabSrs: Record<string, VocabSrsState> = { ...currentVocab };
  for (const [rawWord, incState] of Object.entries(incomingVocab)) {
    const key = rawWord.toLowerCase();
    const curState = vocabSrs[key];
    if (!curState) {
      vocabSrs[key] = incState;
      continue;
    }
    const newer = incState.lastReviewedAt >= curState.lastReviewedAt ? incState : curState;
    vocabSrs[key] = {
      ...newer,
      starred: curState.starred || incState.starred,
      misses: Math.max(curState.misses, incState.misses),
    };
  }
  return vocabSrs;
}

const PROVIDER_KEYS: AIProvider[] = ["gemini", "openai", "anthropic", "custom"];

function mergeSettings(primary: Settings, secondary: Settings): Settings {
  const mergedProfiles: Partial<Record<AIProvider, AIProviderProfile>> = {};
  for (const key of PROVIDER_KEYS) {
    const pProf = primary.providerProfiles?.[key];
    const sProf = secondary.providerProfiles?.[key];
    if (pProf && sProf) {
      mergedProfiles[key] = pProf.apiKey.trim() || !sProf.apiKey.trim() ? pProf : { ...pProf, apiKey: sProf.apiKey };
    } else if (pProf || sProf) {
      mergedProfiles[key] = pProf ?? sProf;
    }
  }

  const sameProvider = !primary.aiProvider || !secondary.aiProvider || primary.aiProvider === secondary.aiProvider;
  const fallbackTop = sameProvider && !primary.apiKey.trim() && Boolean(secondary.apiKey.trim());
  return {
    ...primary,
    apiKey: fallbackTop ? secondary.apiKey : primary.apiKey,
    apiBase: fallbackTop ? secondary.apiBase : primary.apiBase,
    model: fallbackTop ? secondary.model : primary.model,
    apiMode: fallbackTop ? secondary.apiMode : primary.apiMode,
    reasoningEffort: fallbackTop ? secondary.reasoningEffort : primary.reasoningEffort,
    providerProfiles: mergedProfiles,
    bot: {
      ...primary.bot,
      chatId: primary.bot.chatId.trim() ? primary.bot.chatId : secondary.bot.chatId,
    },
  };
}

export function mergeDoc(current: Doc, incoming: Doc): Doc {
  const deletedPassages = mergeDeletedPassages(current.deletedPassages, incoming.deletedPassages);
  const passages = mergePassages(current.passages, incoming.passages, deletedPassages);
  const passageById = new Map(passages.map((p) => [p.id, p]));
  const progress = mergeProgress(current.progress, incoming.progress, deletedPassages, passageById);
  const highlights = mergeHighlights(current.highlights, incoming.highlights, deletedPassages);
  const vocabSrs = mergeVocabSrs(current.vocabSrs, incoming.vocabSrs);

  const incomingWins = incoming.settingsUpdatedAt > current.settingsUpdatedAt;
  const settings = incomingWins
    ? mergeSettings(incoming.settings, current.settings)
    : mergeSettings(current.settings, incoming.settings);

  return {
    schemaVersion: 2,
    progress,
    highlights,
    vocabSrs,
    sessionSize: incomingWins ? incoming.sessionSize : current.sessionSize,
    settings,
    settingsUpdatedAt: Math.max(current.settingsUpdatedAt, incoming.settingsUpdatedAt),
    passages,
    deletedPassages,
  };
}
