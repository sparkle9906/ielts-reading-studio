import { describe, expect, it } from "vitest";
import type { Passage, PassageProgress } from "../types/domain.ts";
import { computeAnalytics, estimateBand } from "./band.ts";

describe("band & analytics", () => {
  it("maps accuracy ratios to official IELTS 0.5 band steps", () => {
    expect(estimateBand(40 / 40)).toBe(9.0);
    expect(estimateBand(35 / 40)).toBe(8.0);
    expect(estimateBand(30 / 40)).toBe(7.0);
    expect(estimateBand(23 / 40)).toBe(6.0);
    expect(estimateBand(0)).toBe(4.0);
  });

  it("aggregates kind accuracy and error tag counts from latest attempts", () => {
    const p: Passage = {
      id: "p1",
      date: "2026-11-20",
      titleEn: "Test Passage",
      titleZh: "测试",
      suggestedMinutes: 20,
      difficulty: "passage-2",
      paragraphs: [{ label: "A", en: "Text", zh: "文本" }],
      groups: [
        {
          kind: "true-false",
          reuse: false,
          questions: [
            { number: 1, stemEn: "S1", stemZh: "", answer: "TRUE", explanation: "" },
            { number: 2, stemEn: "S2", stemZh: "", answer: "FALSE", explanation: "" },
          ],
        },
      ],
      vocab: [],
      patterns: [],
    };
    const progress: Record<string, PassageProgress> = {
      p1: {
        active: null,
        attempts: [
          {
            id: "a1",
            completedAt: "2026-11-20",
            answers: { 1: "FALSE", 2: "TRUE" },
            elapsedSec: 600,
            correct: 0,
            total: 2,
            errorTags: {},
          },
          {
            id: "a2",
            completedAt: "2026-11-21",
            answers: { 1: "TRUE", 2: "TRUE" },
            elapsedSec: 500,
            correct: 1,
            total: 2,
            errorTags: { 2: "overinfer" },
          },
        ],
      },
    };
    const summary = computeAnalytics([p], progress);
    expect(summary.completedPassages).toBe(1);
    expect(summary.totalAttempts).toBe(2);
    expect(summary.totalCorrect).toBe(1);
    expect(summary.totalQuestions).toBe(2);
    expect(summary.overallAccuracy).toBe(50);
    expect(summary.errorTagStats).toEqual([{ tag: "overinfer", count: 1 }]);
    expect(summary.wrongItems).toHaveLength(1);
    expect(summary.wrongItems[0]?.questionNumber).toBe(2);
  });
});
