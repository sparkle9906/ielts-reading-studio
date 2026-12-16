import { describe, expect, it } from "vitest";
import passagesJson from "../data/passages.json" with { type: "json" };
import type { Passage, PassageProgress } from "../types/domain.ts";
import { extractParaphrases, highlightExampleSegments } from "./paraphrases.ts";
import { parsePassages } from "./parse.ts";

describe("paraphrases", () => {
  it("extracts clean paraphrase pairs with non-empty EN/ZH examples from completed passages", () => {
    const passages = parsePassages(passagesJson);
    const progress: Record<string, PassageProgress> = {};
    for (const p of passages) {
      progress[p.id] = {
        active: null,
        attempts: [{ id: "1", completedAt: p.date, answers: {}, elapsedSec: null, correct: 1, total: 1, errorTags: {} }],
      };
    }

    const items = extractParaphrases(passages, progress);
    expect(items.length).toBeGreaterThan(200);
    for (const item of items) {
      expect(item.stemExpr).not.toMatch(/[\u4e00-\u9fff]/);
      expect(item.passageExpr).not.toMatch(/[\u4e00-\u9fff]/);
      expect(item.exampleEn?.trim().length).toBeGreaterThan(0);
      expect(item.exampleZh?.trim().length).toBeGreaterThan(0);
    }

    // Ensure unread passages do not leak paraphrases
    const onlyFirst: Record<string, PassageProgress> = {
      [passages[0]!.id]: progress[passages[0]!.id]!,
    };
    const partial = extractParaphrases(passages, onlyFirst);
    expect(partial.every((i) => i.passageId === passages[0]!.id)).toBe(true);
  });

  it("aligns translations when EN/ZH sentence counts differ and highlights matched expressions", () => {
    const synthetic: Passage = {
      id: "p-align",
      date: "2026-12-12",
      titleEn: "Synthetic",
      titleZh: "测试",
      suggestedMinutes: 20,
      difficulty: "passage-1",
      paragraphs: [
        {
          label: "A",
          en: "First sentence stays short. Second sentence relies on tiny crystals that respond quickly.",
          zh: "第一句很短。第二句依赖微小晶体。而且这些晶体反应很迅速。",
        },
      ],
      groups: [
        {
          kind: "true-false",
          reuse: false,
          questions: [
            {
              number: 1,
              stemEn: "Microscopic crystals react rapidly.",
              stemZh: "",
              answer: "TRUE",
              locateParagraph: "A",
              locateQuote: "tiny crystals that respond quickly",
              explanation: "microscopic crystals ≈ tiny crystals；react rapidly ≈ respond quickly",
            },
          ],
        },
      ],
      vocab: [],
      patterns: [],
    };
    const progress: Record<string, PassageProgress> = {
      "p-align": {
        active: null,
        attempts: [{ id: "a1", completedAt: "2026-12-12", answers: {}, elapsedSec: null, correct: 1, total: 1, errorTags: {} }],
      },
    };

    const items = extractParaphrases([synthetic], progress);
    expect(items).toHaveLength(2);
    expect(items[0]?.exampleEn).toBe("Second sentence relies on tiny crystals that respond quickly.");
    expect(items[0]?.exampleZh).toContain("第二句依赖微小晶体");
    expect(items[0]?.exampleZh).toContain("而且这些晶体反应很迅速");

    const segs = highlightExampleSegments(items[0]!.exampleEn!, items[0]!.passageExpr);
    expect(segs.some((s) => s.hit && s.text === "tiny crystals")).toBe(true);
  });
});
