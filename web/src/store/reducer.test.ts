import { describe, expect, it } from "vitest";
import { grade } from "../core/grade.ts";
import { emptyDoc, parseDoc, parseModelPassage } from "../core/parse.ts";
import { importDocJson, parseImportJson } from "../services/storage.ts";
import type { Passage } from "../types/domain.ts";
import { reduce, seed } from "./reducer.ts";

function samplePassage(id: string, answer: string): Passage {
  return {
    id,
    date: "2026-11-19",
    titleEn: id,
    titleZh: "篇",
    suggestedMinutes: 20,
    difficulty: "passage-1",
    paragraphs: [{ label: "A", en: "Alpha.", zh: "甲" }],
    groups: [
      {
        kind: "true-false",
        reuse: false,
        questions: [{ number: 1, stemEn: "Claim", stemZh: "", answer, explanation: "Because." }],
      },
    ],
    vocab: [],
    patterns: [],
  };
}

describe("store reducer & v1 migration", () => {
  it("keeps each AI provider profile when switching providers", () => {
    const initial = emptyDoc();
    const withGemini = reduce(reduce(initial, { type: "switchAIProvider", provider: "gemini" }), {
      type: "updateSettings",
      patch: {
        apiBase: "https://generativelanguage.googleapis.com/v1beta/openai",
        model: "gemini-flash-latest",
        apiKey: "gemini-key",
        apiMode: "chat",
      },
    });
    const withCustom = reduce(withGemini, { type: "switchAIProvider", provider: "custom" });
    const editedCustom = reduce(withCustom, {
      type: "updateSettings",
      patch: {
        apiBase: "https://example.test/v1",
        model: "custom-model",
        apiKey: "custom-key",
        apiMode: "responses",
      },
    });
    const backToGemini = reduce(editedCustom, { type: "switchAIProvider", provider: "gemini" });

    expect(backToGemini.settings.apiBase).toBe("https://generativelanguage.googleapis.com/v1beta/openai");
    expect(backToGemini.settings.model).toBe("gemini-flash-latest");
    expect(backToGemini.settings.apiKey).toBe("gemini-key");
    expect(backToGemini.settings.providerProfiles?.custom).toMatchObject({
      apiBase: "https://example.test/v1",
      model: "custom-model",
      apiKey: "custom-key",
      apiMode: "responses",
    });
  });

  it("preserves a new, empty custom profile across reloads", () => {
    const legacy = emptyDoc();
    legacy.settings.apiBase = "https://api.openai.com/v1";
    legacy.settings.apiKey = "openai-key";
    const switched = reduce(parseDoc(legacy), { type: "switchAIProvider", provider: "custom" });
    const reloaded = parseDoc(JSON.parse(JSON.stringify(switched)));
    expect(reloaded.settings).toMatchObject({ aiProvider: "custom", apiBase: "", model: "", apiKey: "" });
    expect(reduce(reloaded, { type: "switchAIProvider", provider: "openai" }).settings.apiKey).toBe("openai-key");
  });

  it("migrates legacy v1 localStorage document to schema v2", () => {
    const legacy = {
      progress: {
        "2026-11-19": { status: "completed", answers: { "1": "TRUE" }, elapsedSec: 120, correct: 1, total: 1 },
        "2026-11-20": { status: "in-progress", answers: { "1": "FALSE" }, elapsedSec: 45 },
      },
      misses: { abandon: 3 },
      sessionSize: 15,
      settings: { apiBase: "https://example.com/v1", model: "gpt-4o", apiKey: "k" },
      generated: [],
    };
    const migrated = parseDoc(legacy);
    expect(migrated.schemaVersion).toBe(2);
    expect(migrated.sessionSize).toBe(15);
    expect(migrated.vocabSrs.abandon?.misses).toBe(3);
    expect(migrated.progress["2026-11-19"]?.attempts).toHaveLength(1);
    expect(migrated.progress["2026-11-20"]?.active?.elapsedSec).toBe(45);
  });

  it("supports multi-attempt retake and error tag updates without overwriting history", () => {
    const p = samplePassage("a", "TRUE");
    const base = seed(emptyDoc(), [p], { a: { 1: "FALSE" } });
    expect(base.progress.a?.attempts).toHaveLength(1);
    expect(base.progress.a?.attempts[0]?.correct).toBe(0);

    const started = reduce(base, { type: "startAttempt", id: "a" });
    expect(started.progress.a?.active).not.toBeNull();
    const saved = reduce(started, { type: "saveAttempt", id: "a", answers: { 1: "TRUE" }, flags: [1], elapsedSec: 42 });
    const done = reduce(saved, { type: "completeAttempt", id: "a", passage: p, answers: { 1: "TRUE" }, elapsedSec: 42 });

    expect(done.progress.a?.active).toBeNull();
    expect(done.progress.a?.attempts).toHaveLength(2);
    expect(done.progress.a?.attempts[1]?.correct).toBe(1);

    const att0 = done.progress.a!.attempts[0]!.id;
    const tagged = reduce(done, { type: "setErrorTag", passageId: "a", attemptId: att0, questionNumber: 1, tag: "trap" });
    expect(tagged.progress.a?.attempts[0]?.errorTags[1]).toBe("trap");
  });

  it("manages passage highlights and passages", () => {
    const p = samplePassage("g-1", "TRUE");
    const kept = reduce(emptyDoc(), { type: "keepGenerated", passage: p });
    expect(kept.passages.map((x) => x.id)).toEqual(["g-1"]);

    const withHl = reduce(kept, {
      type: "addHighlight",
      passageId: "g-1",
      highlight: { id: "h1", paragraphLabel: "A", start: 0, end: 5, color: "yellow" },
    });
    expect(withHl.highlights["g-1"]).toHaveLength(1);

    const deleted = reduce(withHl, { type: "deleteGenerated", id: "g-1" });
    expect(deleted.passages).toHaveLength(0);
    expect(deleted.highlights["g-1"]).toBeUndefined();
  });

  it("abandons an active retake without disturbing completed history", () => {
    const p = samplePassage("a", "TRUE");
    const base = seed(emptyDoc(), [p], { a: { 1: "TRUE" } });
    const started = reduce(base, { type: "startAttempt", id: "a" });
    const edited = reduce(started, { type: "saveAttempt", id: "a", answers: { 1: "FALSE" }, flags: [1], elapsedSec: 12 });
    expect(edited.progress.a?.active).not.toBeNull();

    const abandoned = reduce(edited, { type: "abandonAttempt", id: "a" });
    expect(abandoned.progress.a?.active).toBeNull();
    expect(abandoned.progress.a?.attempts).toHaveLength(1);
    expect(abandoned.progress.a?.attempts[0]?.answers[1]).toBe("TRUE");
  });

  it("resets to a completely blank document without re-seeding history on reload/import", () => {
    const p = samplePassage("2026-11-19", "TRUE");
    const seeded = seed(emptyDoc(), [p], { "2026-11-19": { 1: "TRUE" } });
    expect(Object.keys(seeded.progress)).toHaveLength(1);

    const blank = reduce(seeded, { type: "replaceDoc", doc: { ...emptyDoc(), settings: seeded.settings } });
    expect(blank.progress).toEqual({});
    expect(blank.highlights).toEqual({});
    expect(blank.vocabSrs).toEqual({});
    expect(blank.passages).toEqual([]);

    const serialized = JSON.stringify(blank);
    const reloaded = parseDoc(JSON.parse(serialized) as unknown);
    expect(reloaded.progress).toEqual({});
    expect(reloaded.passages).toEqual([]);

    const imported = importDocJson(serialized);
    expect(imported.progress).toEqual({});
    expect(parseImportJson(serialized).progress).toEqual({});

    // Importing raw Passage[] JSON array populates doc.passages with zero history
    const arrayImported = parseImportJson(JSON.stringify([p]));
    expect(arrayImported.passages).toHaveLength(1);
    expect(arrayImported.progress).toEqual({});
  });

  it("normalizes completion wordLimit and drops over-limit alternates when parsing AI passage", () => {
    const raw = {
      titleEn: "Urban Drainage",
      titleZh: "城市排水",
      suggestedMinutes: 20,
      difficulty: "passage-2",
      paragraphs: [{ label: "A", en: "Cities rely on drainage.", zh: "城市依赖排水。" }],
      groups: [
        {
          kind: "completion",
          reuse: false,
          wordLimit: 3,
          questions: [
            {
              number: 12,
              stemEn: "Old drains may _______ in storms.",
              answer: "clog and fail",
              alternates: ["clog", "clog and fail during intense storms"],
              locateParagraph: "A",
              locateQuote: "Cities rely on drainage.",
              explanation: "A",
            },
            {
              number: 13,
              stemEn: "Planners use _______.",
              answer: "health and income data",
              locateParagraph: "A",
              locateQuote: "Cities rely on drainage.",
              explanation: "A",
            },
          ],
        },
      ],
      vocab: [],
      patterns: [],
    };

    const parsed = parseModelPassage(raw, "g-test-1", "2026-12-12");
    const group = parsed.groups[0]!;
    expect(group.wordLimit).toBe(4);
    expect(group.questions[0]?.alternates).toEqual(["clog"]);
    expect(grade(parsed, { 12: "clog", 13: "health and income data" })).toEqual({ correct: 2, total: 2 });
  });
});
