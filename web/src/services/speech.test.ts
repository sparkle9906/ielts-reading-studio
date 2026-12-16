import { describe, expect, it } from "vitest";
import passagesJson from "../data/passages.json" with { type: "json" };
import { parsePassages } from "../core/parse.ts";
import { hasLocalAudio, wordAudioSlug } from "./speech.ts";

describe("speech audio manifest & slugs", () => {
  it("builds deterministic slugs matching generate-audio.py", () => {
    expect(wordAudioSlug("Potent")).toBe("potent");
    expect(wordAudioSlug("a body of")).toBe("a-body-of");
    expect(wordAudioSlug("well-publicised")).toBe("well-publicised");
    expect(wordAudioSlug("in one's own right")).toBe("in-one-s-own-right");
  });

  it("covers every bundled passage vocab word in both UK and US manifests", () => {
    const passages = parsePassages(passagesJson);
    const missingUk: string[] = [];
    const missingUs: string[] = [];

    for (const passage of passages) {
      for (const vocab of passage.vocab) {
        if (!hasLocalAudio(vocab.word, "uk")) missingUk.push(vocab.word);
        if (!hasLocalAudio(vocab.word, "us")) missingUs.push(vocab.word);
      }
    }

    expect(missingUk).toEqual([]);
    expect(missingUs).toEqual([]);
  });
});
