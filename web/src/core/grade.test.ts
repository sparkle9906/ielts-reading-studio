import { describe, expect, it } from "vitest";
import type { Passage, QuestionGroup } from "../types/domain.ts";
import { grade } from "./grade.ts";

function passage(groups: QuestionGroup[]): Passage {
  return {
    id: "t",
    date: "2026-11-19",
    titleEn: "T",
    titleZh: "测",
    suggestedMinutes: 20,
    difficulty: "passage-1",
    paragraphs: [{ label: "A", en: "Alpha.", zh: "甲" }],
    groups,
    vocab: [],
    patterns: [],
  };
}

describe("grade", () => {
  it("matches option ids with case and extra spaces ignored", () => {
    const result = grade(
      passage([
        {
          kind: "choice",
          reuse: false,
          questions: [
            {
              number: 1,
              stemEn: "Pick",
              stemZh: "",
              answer: "B",
              explanation: "",
              options: [{ id: "B", en: "Second", zh: "" }],
            },
          ],
        },
        {
          kind: "headings",
          reuse: false,
          questions: [{ number: 2, stemEn: "Paragraph A", stemZh: "", answer: "vii", explanation: "" }],
        },
        {
          kind: "yes-no",
          reuse: false,
          questions: [{ number: 3, stemEn: "Claim", stemZh: "", answer: "NOT GIVEN", explanation: "" }],
        },
      ]),
      { 1: " b ", 2: "VII", 3: "not   given" },
    );
    expect(result).toEqual({ correct: 3, total: 3 });
  });

  it("accepts a completion inside the word limit and rejects one over it", () => {
    const sample = passage([
      {
        kind: "completion",
        reuse: false,
        wordLimit: 2,
        questions: [
          { number: 8, stemEn: "strain on", stemZh: "", answer: "drainage systems", explanation: "" },
          { number: 10, stemEn: "stacked in", stemZh: "", answer: "vertical towers", explanation: "" },
        ],
      },
    ]);
    expect(grade(sample, { 8: "Drainage   Systems", 10: "vertical towers" })).toEqual({ correct: 2, total: 2 });
    expect(grade(sample, { 8: "drainage systems extra", 10: "tower" })).toEqual({ correct: 0, total: 2 });
  });

  it("supports alternate answers while enforcing word limit", () => {
    const sample = passage([
      {
        kind: "completion",
        reuse: false,
        wordLimit: 1,
        questions: [
          { number: 12, stemEn: "count", stemZh: "", answer: "fifty", alternates: ["50"], explanation: "" },
        ],
      },
    ]);
    expect(grade(sample, { 12: "50" })).toEqual({ correct: 1, total: 1 });
    expect(grade(sample, { 12: "fifty" })).toEqual({ correct: 1, total: 1 });
    expect(grade(sample, { 12: "about fifty" })).toEqual({ correct: 0, total: 1 });
  });

  it("counts a missing answer as wrong and rejects empty completion", () => {
    const sample = passage([
      {
        kind: "true-false",
        reuse: false,
        questions: [
          { number: 1, stemEn: "A", stemZh: "", answer: "TRUE", explanation: "" },
          { number: 2, stemEn: "B", stemZh: "", answer: "FALSE", explanation: "" },
        ],
      },
      {
        kind: "completion",
        reuse: false,
        wordLimit: 1,
        questions: [{ number: 3, stemEn: "blank", stemZh: "", answer: "twigs", explanation: "" }],
      },
    ]);
    expect(grade(sample, { 1: "TRUE", 3: "   " })).toEqual({ correct: 1, total: 3 });
  });
});
