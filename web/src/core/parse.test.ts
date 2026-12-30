import { describe, expect, it } from "vitest";
import { parseDoc, parseModelPassage } from "./parse.ts";

describe("parseModelPassage resilience", () => {
  it("normalizes missing paragraph labels, string paragraphs, wrapper objects, and string numbers", () => {
    const raw = {
      passage: {
        title: "Deep-Sea Vent Ecosystems",
        difficulty: "Passage 2",
        paragraphs: [
          { en: "Hydrothermal vents support unusual life.", zh: "深海热液喷口孕育了奇特生命。" },
          "Paragraph B: Chemosynthetic bacteria form the base of the food web.",
          { id: "3", text: "Tube worms lack digestive tracts.", translation: "管虫没有消化道。" },
        ],
        groups: [
          {
            kind: "TFNG",
            questions: [
              {
                number: "1",
                stem: "Vents host life forms.",
                answer: "TRUE",
                paragraph: "Paragraph A",
                locateQuote: "Hydrothermal vents support unusual life.",
              },
            ],
          },
          {
            kind: "summary_completion",
            wordLimit: "2",
            questions: [
              {
                stemEn: "Base organisms are ___ bacteria.",
                answer: "Chemosynthetic",
              },
            ],
          },
        ],
        vocab: [
          { word: "chemosynthetic", meaning: "化能合成的" },
          { broken: true },
        ],
      },
    };

    const passage = parseModelPassage(raw, "g-test-1", "2026-12-15");
    expect(passage.difficulty).toBe("passage-2");
    expect(passage.titleEn).toBe("Deep-Sea Vent Ecosystems");
    expect(passage.paragraphs.map((p) => p.label)).toEqual(["A", "B", "C"]);
    expect(passage.paragraphs[1]?.en).toBe("Chemosynthetic bacteria form the base of the food web.");
    expect(passage.groups[0]?.kind).toBe("true-false");
    expect(passage.groups[0]?.questions[0]?.locateParagraph).toBe("A");
    expect(passage.groups[1]?.kind).toBe("completion");
    expect(passage.groups[1]?.wordLimit).toBe(2);
    expect(passage.groups[1]?.questions[0]?.number).toBe(2);
    expect(passage.vocab).toHaveLength(1);
    expect(passage.vocab[0]?.glossZh).toBe("化能合成的");
  });

  it("parses settings.aiRoute and falls back to auto for missing or invalid values", () => {
    expect(parseDoc({}).settings.aiRoute).toBe("auto");
    expect(parseDoc({ settings: { aiRoute: "invalid-mode" } }).settings.aiRoute).toBe("auto");
    expect(parseDoc({ settings: { aiRoute: "direct" } }).settings.aiRoute).toBe("direct");
    expect(parseDoc({ settings: { aiRoute: "cloud" } }).settings.aiRoute).toBe("cloud");
  });
});
