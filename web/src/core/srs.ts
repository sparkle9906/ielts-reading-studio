import type { Passage, PassageProgress, Vocab, VocabSrsState } from "../types/domain.ts";

export type VocabRating = "again" | "hard" | "good";

export type PoolVocab = Vocab & {
  sourceIds: string[];
  sourceTitles: string[];
};

const DAY_MS = 24 * 60 * 60 * 1000;
const INTERVAL_DAYS = [0, 1, 3, 7, 14] as const;

export function dictionaryUrl(word: string): string {
  return `https://dictionary.cambridge.org/dictionary/english-chinese-simplified/${encodeURIComponent(word)}`;
}

export function matchWord(typed: string, word: string): boolean {
  const a = typed.trim().toLowerCase().replace(/\s+/g, " ");
  const b = word.trim().toLowerCase().replace(/\s+/g, " ");
  return Boolean(b) && a === b;
}

export function emptySrsState(): VocabSrsState {
  return {
    level: 0,
    correctStreak: 0,
    misses: 0,
    nextDueAt: 0,
    lastReviewedAt: 0,
    starred: false,
  };
}

export function reviewCard(
  prev: VocabSrsState | undefined,
  rating: VocabRating,
  now: number,
): VocabSrsState {
  const base = prev ?? emptySrsState();
  if (rating === "again") {
    return {
      ...base,
      level: 0,
      correctStreak: 0,
      misses: base.misses + 1,
      nextDueAt: now,
      lastReviewedAt: now,
    };
  }
  if (rating === "hard") {
    const level = (base.level === 0 ? 1 : base.level) as 0 | 1 | 2 | 3;
    return {
      ...base,
      level,
      correctStreak: base.correctStreak + 1,
      nextDueAt: now + DAY_MS,
      lastReviewedAt: now,
    };
  }
  const nextLevel = Math.min(3, base.level + 1) as 0 | 1 | 2 | 3;
  const days = INTERVAL_DAYS[nextLevel] ?? 14;
  return {
    ...base,
    level: nextLevel,
    correctStreak: base.correctStreak + 1,
    nextDueAt: now + days * DAY_MS,
    lastReviewedAt: now,
  };
}

export function cardWeight(state: VocabSrsState | undefined, now: number): number {
  const s = state ?? emptySrsState();
  const dueBoost = s.nextDueAt <= now ? 6 : 1;
  const starBoost = s.starred ? 3 : 0;
  const missBoost = Math.min(6, Math.max(0, s.misses) * 2);
  const levelBoost = 4 - s.level;
  return Math.max(1, dueBoost + starBoost + missBoost + levelBoost);
}

export function poolOf(
  passages: Passage[],
  progress: Record<string, PassageProgress>,
  srsMap: Record<string, VocabSrsState> = {},
): PoolVocab[] {
  const map = new Map<string, PoolVocab>();
  for (const passage of passages) {
    const entry = progress[passage.id];
    const completed = (entry?.attempts.length ?? 0) > 0;
    for (const vocab of passage.vocab) {
      const key = vocab.word.toLowerCase();
      const starred = srsMap[key]?.starred === true;
      if (!completed && !starred) continue;
      const existing = map.get(key);
      if (existing) {
        if (!existing.sourceIds.includes(passage.id)) {
          existing.sourceIds.push(passage.id);
          existing.sourceTitles.push(passage.titleEn);
        }
        continue;
      }
      map.set(key, {
        ...vocab,
        sourceIds: [passage.id],
        sourceTitles: [passage.titleEn],
      });
    }
  }
  return [...map.values()];
}

export function countDue(
  pool: Vocab[],
  srsMap: Record<string, VocabSrsState>,
  now: number,
): number {
  let count = 0;
  for (const item of pool) {
    const state = srsMap[item.word.toLowerCase()];
    if (!state || state.nextDueAt <= now) count += 1;
  }
  return count;
}

export function drawSession<T extends Vocab>(
  pool: T[],
  srsMap: Record<string, VocabSrsState>,
  size: number,
  random: () => number,
  now: number,
): T[] {
  const bag = [...pool];
  const picked: T[] = [];
  const count = Math.min(bag.length, Math.max(0, Math.floor(size)));
  for (let i = 0; i < count; i += 1) {
    const weights = bag.map((vocab) => cardWeight(srsMap[vocab.word.toLowerCase()], now));
    const sum = weights.reduce((total, item) => total + item, 0);
    let cursor = random() * sum;
    let index = bag.length - 1;
    for (let n = 0; n < weights.length; n += 1) {
      cursor -= weights[n];
      if (cursor < 0) {
        index = n;
        break;
      }
    }
    picked.push(bag[index]);
    bag.splice(index, 1);
  }
  return picked;
}
