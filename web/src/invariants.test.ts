import { describe, expect, it } from "vitest";
import attemptsJson from "./data/attempts.json" with { type: "json" };
import passagesJson from "./data/passages.json" with { type: "json" };
import { grade } from "./core/grade.ts";
import { parseAttempts, parsePassages } from "./core/parse.ts";

const passages = parsePassages(passagesJson);
const attempts = parseAttempts(attemptsJson);

const grades: Record<string, string> = {
  "2026-11-19": "7/9",
  "2026-11-20": "10/13",
  "2026-11-20b": "9/13",
  "2026-11-20c": "9/13",
  "2026-11-21": "8/13",
  "2026-11-21b": "11/13",
  "2026-11-22": "11/13",
  "2026-11-23": "10/13",
  "2026-11-24": "10/13",
  "2026-11-25": "11/13",
  "2026-11-26-calculus": "12/13",
  "2026-11-26-kpop": "12/13",
  "2026-11-27": "11/13",
};

describe("imported passages", () => {
  it("keeps thirteen unique dated passages with clean English locateQuotes", () => {
    expect(passages).toHaveLength(13);
    expect(new Set(passages.map((passage) => passage.id)).size).toBe(13);
    for (const passage of passages) {
      expect(passage.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(["passage-1", "passage-2", "passage-3"]).toContain(passage.difficulty);
      expect(passage.paragraphs.length).toBeGreaterThan(0);
      expect(passage.vocab.length).toBeGreaterThan(0);
      const questions = passage.groups.flatMap((group) => group.questions);
      expect(questions.length).toBeGreaterThan(0);
      for (const question of questions) {
        expect(question.answer.trim().length).toBeGreaterThan(0);
        if (question.locateQuote) {
          expect(question.locateQuote).not.toMatch(/[\u4e00-\u9fff]/);
          expect(question.locateQuote).not.toMatch(/^- /);
        }
      }
    }
  });

  it("grades each seeded attempt with the exam grader", () => {
    const scored = Object.fromEntries(
      passages.map((passage) => {
        const result = grade(passage, attempts[passage.id] ?? {});
        return [passage.id, `${result.correct}/${result.total}`];
      }),
    );
    expect(scored).toEqual(grades);
  });
});
