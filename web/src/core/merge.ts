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

export function mergeDoc(current: Doc, incoming: Doc): Doc {
  // Merge deletion tombstones (keep max timestamp per deleted passage id)
  const deletedPassages: Record<string, number> = { ...current.deletedPassages };
  for (const [id, ts] of Object.entries(incoming.deletedPassages)) {
    deletedPassages[id] = Math.max(deletedPassages[id] ?? 0, ts);
  }

  // Merge passages by id, skipping tombstoned ids (prefer current on id collision while preserving option zh)
  const passageIndexById = new Map<string, number>();
  const passages: Passage[] = [];
  for (const p of [...current.passages, ...incoming.passages]) {
    if (deletedPassages[p.id] !== undefined) continue;
    const existingIdx = passageIndexById.get(p.id);
    if (existingIdx !== undefined) {
      passages[existingIdx] = mergePassageTranslations(passages[existingIdx]!, p);
      continue;
    }
    passageIndexById.set(p.id, passages.length);
    passages.push(p);
  }
  const passageById = new Map(passages.map((p) => [p.id, p]));

  // Merge progress across all passage IDs, deduplicating attempts, re-grading non-empty answers, and dropping stale active
  const progress: Record<string, PassageProgress> = {};
  const allProgressIds = new Set([
    ...Object.keys(current.progress),
    ...Object.keys(incoming.progress),
  ]);

  for (const passageId of allProgressIds) {
    if (deletedPassages[passageId] !== undefined) continue;
    const curEntry = current.progress[passageId] ?? { active: null, attempts: [] };
    const incEntry = incoming.progress[passageId] ?? { active: null, attempts: [] };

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
    progress[passageId] = sanitizeProgressEntry(
      activeClearedAt ? { active, attempts, activeClearedAt } : { active, attempts },
      passageById.get(passageId),
    );
  }

  // Merge highlights by id
  const highlights = { ...current.highlights };
  for (const [passageId, incList] of Object.entries(incoming.highlights)) {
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

  // Merge vocabSrs: prefer newer lastReviewedAt, union starred, max misses
  const vocabSrs: Record<string, VocabSrsState> = { ...current.vocabSrs };
  for (const [rawWord, incState] of Object.entries(incoming.vocabSrs)) {
    const key = rawWord.toLowerCase();
    const curState = vocabSrs[key];
    if (curState) {
      const newer = incState.lastReviewedAt >= curState.lastReviewedAt ? incState : curState;
      vocabSrs[key] = {
        ...newer,
        starred: curState.starred || incState.starred,
        misses: Math.max(curState.misses, incState.misses),
      };
    } else {
      vocabSrs[key] = incState;
    }
  }

  // Merge settings by settingsUpdatedAt timestamp, preserving per-provider profiles
  const incomingWins = incoming.settingsUpdatedAt > current.settingsUpdatedAt;
  const primary = incomingWins ? incoming.settings : current.settings;
  const secondary = incomingWins ? current.settings : incoming.settings;

  const providerKeys: AIProvider[] = ["gemini", "openai", "anthropic", "custom"];
  const mergedProfiles: Partial<Record<AIProvider, AIProviderProfile>> = {};
  for (const key of providerKeys) {
    const pProf = primary.providerProfiles?.[key];
    const sProf = secondary.providerProfiles?.[key];
    if (pProf && sProf) {
      mergedProfiles[key] = pProf.apiKey.trim() || !sProf.apiKey.trim() ? pProf : { ...pProf, apiKey: sProf.apiKey };
    } else if (pProf) {
      mergedProfiles[key] = pProf;
    } else if (sProf) {
      mergedProfiles[key] = sProf;
    }
  }

  const sameProvider = !primary.aiProvider || !secondary.aiProvider || primary.aiProvider === secondary.aiProvider;
  const fallbackTop = sameProvider && !primary.apiKey.trim() && Boolean(secondary.apiKey.trim());
  const settings: Settings = {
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
