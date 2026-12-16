import { describe, expect, it } from "vitest";
import type { Passage, Vocab, VocabSrsState } from "../types/domain.ts";
import { drawSession, matchWord, poolOf, reviewCard } from "./srs.ts";

function vocab(word: string): Vocab {
  return {
    word,
    ipa: "",
    pos: "n.",
    glossZh: word,
    otherSenses: "",
    collocations: "",
    usage: "",
    exampleEn: "",
    exampleZh: "",
  };
}

function passage(id: string, words: string[]): Passage {
  return {
    id,
    date: "2026-11-19",
    titleEn: id,
    titleZh: "篇",
    suggestedMinutes: 20,
    difficulty: "passage-2",
    paragraphs: [{ label: "A", en: "A.", zh: "甲" }],
    groups: [
      {
        kind: "true-false",
        reuse: false,
        questions: [{ number: 1, stemEn: "Q", stemZh: "", answer: "TRUE", explanation: "" }],
      },
    ],
    vocab: words.map(vocab),
    patterns: [],
  };
}

describe("srs", () => {
  it("matches a whole headword and ignores case and extra whitespace", () => {
    expect(matchWord("  Leafy   Greens ", "leafy greens")).toBe(true);
    expect(matchWord("leafy", "leafy greens")).toBe(false);
    expect(matchWord("   ", "twigs")).toBe(false);
  });

  it("updates SRS levels and intervals on good, hard, and again", () => {
    const now = 1_000_000;
    const day = 24 * 60 * 60 * 1000;

    const lv1 = reviewCard(undefined, "good", now);
    expect(lv1.level).toBe(1);
    expect(lv1.nextDueAt).toBe(now + 1 * day);

    const lv2 = reviewCard(lv1, "good", now);
    expect(lv2.level).toBe(2);
    expect(lv2.nextDueAt).toBe(now + 3 * day);

    const lv3 = reviewCard(lv2, "good", now);
    expect(lv3.level).toBe(3);
    expect(lv3.nextDueAt).toBe(now + 7 * day);

    const hard = reviewCard(lv2, "hard", now);
    expect(hard.level).toBe(2);
    expect(hard.nextDueAt).toBe(now + 1 * day);

    const reset = reviewCard(lv3, "again", now);
    expect(reset.level).toBe(0);
    expect(reset.misses).toBe(1);
    expect(reset.nextDueAt).toBe(now);
  });

  it("draws from completed or starred passages and prioritizes weak due cards", () => {
    const done = passage("done", ["Alpha", "Beta"]);
    const open = passage("open", ["Gamma", "Delta"]);
    const srsMap: Record<string, VocabSrsState> = {
      gamma: { level: 0, correctStreak: 0, misses: 0, nextDueAt: 0, lastReviewedAt: 0, starred: true },
      beta: { level: 0, correctStreak: 0, misses: 4, nextDueAt: 0, lastReviewedAt: 0, starred: true },
      alpha: { level: 3, correctStreak: 4, misses: 0, nextDueAt: 9_999_999_999_999, lastReviewedAt: 100, starred: false },
    };
    const pool = poolOf(
      [done, open],
      {
        done: {
          active: null,
          attempts: [{ id: "1", completedAt: "2026-11-19", answers: {}, elapsedSec: null, correct: 1, total: 1, errorTags: {} }],
        },
      },
      srsMap,
    );
    expect(pool.map((item) => item.word)).toEqual(["Alpha", "Beta", "Gamma"]);
    expect(drawSession(pool, srsMap, 1, () => 0.5, 1000).map((item) => item.word)).toEqual(["Beta"]);
  });
});
