import { describe, expect, it } from "vitest";
import { mergeDoc, summarizeDoc } from "./merge.ts";
import { emptyDoc, parseDoc, parseModelPassage } from "./parse.ts";
import { cleanModelIds, detectProvider, sanitizeApiKey } from "../services/aiClient.ts";
import { parseImportJson } from "../services/storage.ts";
import { reduce } from "../store/reducer.ts";
import type { Doc } from "../types/domain.ts";

describe("mergeDoc", () => {
  it("deduplicates seed- and seeded- attempts and unions errorTags", () => {
    const base = emptyDoc();
    const webDoc: Doc = {
      ...base,
      settings: { ...base.settings, apiKey: "" },
      progress: {
        "2026-11-19": {
          active: null,
          attempts: [
            {
              id: "seeded-2026-11-19",
              completedAt: "2026-11-19",
              answers: { 1: "FALSE", 8: "water" },
              elapsedSec: null,
              correct: 7,
              total: 9,
              errorTags: { 8: "locate" },
            },
          ],
        },
      },
      vocabSrs: {
        absorb: {
          level: 1,
          correctStreak: 1,
          misses: 0,
          nextDueAt: 1000,
          lastReviewedAt: 100,
          starred: false,
        },
      },
    };

    const iosExport = JSON.stringify({
      schemaVersion: 2,
      progress: {
        "2026-11-19": {
          active: {
            answers: { "1": "FALSE", "2": "TRUE" },
            flags: [2],
            elapsedSec: 45,
            startedAt: "2026-12-09T15:25:00Z",
          },
          attempts: [
            {
              id: "seed-2026-11-19",
              completedAt: "2026-11-19",
              answers: { "1": "FALSE", "8": "water" },
              elapsedSec: null,
              correct: 7,
              total: 9,
              errorTags: { "9": "paraphrase" },
            },
            {
              id: "att-ios-1",
              completedAt: "2026-12-09T15:20:00Z",
              answers: { "1": "FALSE", "8": "drainage", "9": "tower" },
              elapsedSec: 520,
              correct: 9,
              total: 9,
              errorTags: {},
            },
          ],
        },
      },
      highlights: {
        "2026-11-19": [{ id: "hl-ios", paragraphLabel: "A", start: 0, end: 12, color: "yellow" }],
      },
      vocabSrs: {
        absorb: {
          level: 2,
          correctStreak: 3,
          misses: 1,
          nextDueAt: 5000,
          lastReviewedAt: 2000,
          starred: true,
        },
      },
      sessionSize: 10,
      settings: {
        apiBase: "https://www.packyapi.ai/v1",
        model: "grok-4.7",
        apiKey: "sk-from-ios",
        apiMode: "auto",
        fontSize: "md",
        showTimer: true,
        accent: "uk",
      },
      passages: [
        {
          id: "2026-11-19",
          date: "2026-11-19",
          titleEn: "Urban Rooftop Farming",
          titleZh: "屋顶农业",
          suggestedMinutes: 12,
          difficulty: "passage-1",
          paragraphs: [{ label: "A", en: "Alpha.", zh: "甲" }],
          groups: [
            {
              kind: "true-false",
              reuse: false,
              questions: [{ number: 1, stemEn: "Claim", stemZh: "", answer: "FALSE", explanation: "" }],
            },
          ],
          vocab: [],
          patterns: [],
        },
      ],
    });

    const incoming = parseImportJson(iosExport);
    const summary = summarizeDoc(incoming);
    expect(summary.passageWithProgressCount).toBe(1);
    expect(summary.totalAttemptsCount).toBe(2);
    expect(summary.passagesCount).toBe(1);
    expect(summary.starredVocabCount).toBe(1);
    expect(summary.hasApiKey).toBe(true);

    const merged = mergeDoc(webDoc, incoming);
    expect(merged.passages).toHaveLength(1);
    const entry = merged.progress["2026-11-19"];
    expect(entry.attempts).toHaveLength(2);
    expect(entry.attempts[0].errorTags).toEqual({ 8: "locate", 9: "paraphrase" });
    expect(entry.attempts[1].id).toBe("att-ios-1");
    expect(entry.active?.elapsedSec).toBe(45);
    expect(merged.highlights["2026-11-19"]).toHaveLength(1);
    expect(merged.vocabSrs.absorb?.starred).toBe(true);
    expect(merged.vocabSrs.absorb?.level).toBe(2);
    expect(merged.settings.apiKey).toBe("sk-from-ios");
    expect(parseDoc(merged).schemaVersion).toBe(2);
  });

  it("drops stale zombie active attempts after completion or abandonment and re-grades non-empty answers", () => {
    const base = emptyDoc();
    const fixedPassage: Doc["passages"][number] = {
      id: "g-2026-12-04-fa2ac60e",
      date: "2026-12-04",
      titleEn: "Urban Climate",
      titleZh: "城市气候",
      suggestedMinutes: 20,
      difficulty: "passage-2",
      paragraphs: [{ label: "A", en: "Alpha.", zh: "甲" }],
      groups: [
        {
          kind: "completion",
          reuse: false,
          wordLimit: 3,
          questions: [
            {
              number: 13,
              stemEn: "Use _______ data.",
              stemZh: "",
              answer: "health and income",
              explanation: "",
            },
          ],
        },
      ],
      vocab: [],
      patterns: [],
    };

    const remoteDoc: Doc = {
      ...base,
      passages: [fixedPassage],
      progress: {
        "g-2026-12-04-fa2ac60e": {
          active: null,
          activeClearedAt: "2026-12-12T12:13:17Z",
          attempts: [
            {
              id: "att-3503692a",
              completedAt: "2026-12-12T12:13:17Z",
              answers: { 13: "health and income" },
              elapsedSec: 900,
              correct: 1,
              total: 1,
              errorTags: {},
            },
          ],
        },
        "p-abandoned": {
          active: null,
          activeClearedAt: "2026-12-12T12:20:00Z",
          attempts: [],
        },
      },
    };

    const staleClient: Doc = {
      ...base,
      passages: [
        {
          ...fixedPassage,
          groups: [
            {
              kind: "completion",
              reuse: false,
              wordLimit: 3,
              questions: [
                {
                  number: 13,
                  stemEn: "Use _______.",
                  stemZh: "",
                  answer: "health and income data",
                  explanation: "",
                },
              ],
            },
          ],
        },
      ],
      progress: {
        "g-2026-12-04-fa2ac60e": {
          active: {
            answers: { 13: "old" },
            flags: [],
            elapsedSec: 516,
            startedAt: "2026-12-12T11:56:53Z",
          },
          attempts: [
            {
              id: "att-3503692a",
              completedAt: "2026-12-12T12:13:17Z",
              answers: { 13: "health and income" },
              elapsedSec: 900,
              correct: 0,
              total: 1,
              errorTags: {},
            },
          ],
        },
        "p-abandoned": {
          active: {
            answers: {},
            flags: [],
            elapsedSec: 30,
            startedAt: "2026-12-12T12:10:00Z",
          },
          attempts: [],
        },
      },
    };

    const merged = mergeDoc(remoteDoc, staleClient);
    expect(merged.progress["g-2026-12-04-fa2ac60e"]?.active).toBeNull();
    expect(merged.progress["g-2026-12-04-fa2ac60e"]?.attempts[0]?.correct).toBe(1);
    expect(merged.progress["p-abandoned"]?.active).toBeNull();
  });

  it("strips stray options from true-false/yes-no/completion groups and deduplicates alternates in parseModelPassage", () => {
    const parsed = parseModelPassage(
      {
        titleEn: "T",
        titleZh: "测",
        suggestedMinutes: 20,
        difficulty: "passage-1",
        paragraphs: [{ label: "A", en: "Text.", zh: "文。" }],
        groups: [
          {
            kind: "true-false",
            reuse: false,
            options: [{ id: "TRUE", en: "TRUE", zh: "" }],
            questions: [
              { number: 1, stemEn: "S1", answer: "TRUE", alternates: ["true", " True "] },
            ],
          },
        ],
        vocab: [],
        patterns: [],
      },
      "g-clean",
      "2026-12-12",
    );
    expect(parsed.groups[0]?.options).toBeUndefined();
    expect(parsed.groups[0]?.questions[0]?.alternates).toBeUndefined();
  });

  it("defaults reasoningEffort to auto, preserves valid efforts across merge, and cleans model IDs", () => {
    const legacy = parseDoc({
      schemaVersion: 2,
      settings: { apiBase: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-2.5-flash" },
    });
    expect(legacy.settings.reasoningEffort).toBe("auto");

    const withEffort = parseDoc({
      schemaVersion: 2,
      settingsUpdatedAt: 2000,
      settings: {
        apiBase: "https://generativelanguage.googleapis.com/v1beta/openai",
        model: "gemini-2.5-pro",
        apiKey: "AIza-test",
        apiMode: "chat",
        reasoningEffort: "medium",
      },
    });
    const baseSettings = emptyDoc().settings;
    const emptyPrimary = {
      ...emptyDoc(),
      settings: { ...baseSettings, apiKey: "" },
      settingsUpdatedAt: 5000,
    };
    const merged = mergeDoc(emptyPrimary, withEffort);
    expect(merged.settings.apiKey).toBe("AIza-test");
    expect(merged.settings.reasoningEffort).toBe("medium");
    expect(merged.settings.apiMode).toBe("chat");

    const cleaned = cleanModelIds([
      "models/gemini-flash-latest",
      "models/gemini-4-hydrogen",
      "models/text-embedding-004",
      "imagen-3.0-generate-002",
      "gemini-3-pro-image-preview",
      "lyria-3-pro-preview",
      "gemini-3.8-live",
      "gemini-flash-latest",
    ]);
    expect(cleaned).toEqual(["gemini-4-hydrogen", "gemini-flash-latest"]);

    const curlText = `curl "https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent" \\\n  -H 'Content-Type: application/json' \\\n  -H 'X-goog-api-key: AQ.FakeGoogleKey12345'`;
    expect(sanitizeApiKey(curlText)).toBe("AQ.FakeGoogleKey12345");
    expect(sanitizeApiKey("Authorization: Bearer sk-bearer-xyz\n")).toBe("sk-bearer-xyz");
  });

  it("preserves and backfills non-empty option zh translations when merging identical passages", () => {
    const staleDoc = emptyDoc();
    staleDoc.passages = [
      {
        id: "p-trans",
        date: "2026-11-20",
        titleEn: "Magnetic Sense",
        titleZh: "磁感应",
        suggestedMinutes: 20,
        difficulty: "passage-2",
        paragraphs: [{ label: "A", en: "Para A.", zh: "甲" }],
        groups: [
          {
            kind: "headings",
            reuse: false,
            options: [{ id: "i", en: "Heading one", zh: "" }],
            questions: [{ number: 1, stemEn: "Paragraph A", stemZh: "", answer: "i", explanation: "" }],
          },
          {
            kind: "choice",
            reuse: false,
            questions: [
              {
                number: 2,
                stemEn: "Why?",
                stemZh: "",
                options: [
                  { id: "A", en: "Reason A", zh: "" },
                  { id: "B", en: "Reason B", zh: "" },
                ],
                answer: "A",
                explanation: "",
              },
            ],
          },
        ],
        vocab: [],
        patterns: [],
      },
    ];

    const richDoc = emptyDoc();
    richDoc.passages = [
      {
        ...staleDoc.passages[0]!,
        groups: [
          {
            kind: "headings",
            reuse: false,
            options: [{ id: "i", en: "Heading one", zh: "标题一" }],
            questions: [{ number: 1, stemEn: "Paragraph A", stemZh: "A 段", answer: "i", explanation: "" }],
          },
          {
            kind: "choice",
            reuse: false,
            questions: [
              {
                number: 2,
                stemEn: "Why?",
                stemZh: "为什么？",
                options: [
                  { id: "A", en: "Reason A", zh: "原因 A" },
                  { id: "B", en: "Reason B", zh: "原因 B" },
                ],
                answer: "A",
                explanation: "",
              },
            ],
          },
        ],
      },
    ];

    const merged = mergeDoc(staleDoc, richDoc);
    const p = merged.passages[0]!;
    expect(p.groups[0]?.options?.[0]?.zh).toBe("标题一");
    expect(p.groups[0]?.questions[0]?.stemZh).toBe("A 段");
    expect(p.groups[1]?.questions[0]?.stemZh).toBe("为什么？");
    expect(p.groups[1]?.questions[0]?.options?.[0]?.zh).toBe("原因 A");
    expect(p.groups[1]?.questions[0]?.options?.[1]?.zh).toBe("原因 B");
  });

  it("detects AI providers, extracts x-api-key, and keeps explicit OpenAI base/model in parseDoc", () => {
    expect(detectProvider("https://generativelanguage.googleapis.com/v1beta/openai")).toBe("gemini");
    expect(detectProvider("https://api.openai.com")).toBe("openai");
    expect(detectProvider("https://api.anthropic.com/v1/messages")).toBe("anthropic");
    expect(detectProvider("https://www.packyapi.ai/v1")).toBe("custom");

    expect(sanitizeApiKey("curl https://api.anthropic.com/v1/messages -H 'x-api-key: sk-ant-xyz'")).toBe(
      "sk-ant-xyz",
    );

    const parsedOpenAI = parseDoc({
      schemaVersion: 2,
      settings: {
        apiBase: "https://api.openai.com/v1",
        model: "gpt-4.1",
      },
    });
    expect(parsedOpenAI.settings.apiBase).toBe("https://api.openai.com/v1");
    expect(parsedOpenAI.settings.model).toBe("gpt-4.1");
  });

  it("preserves per-provider AI profiles across switching, parseDoc seeding, and mergeDoc", () => {
    let doc = emptyDoc();
    doc = reduce(doc, {
      type: "updateSettings",
      patch: {
        aiProvider: "gemini",
        apiBase: "https://generativelanguage.googleapis.com/v1beta/openai",
        model: "gemini-2.5-flash",
        apiKey: "AIza-gemini-key",
        reasoningEffort: "low",
      },
    });
    doc = reduce(doc, { type: "switchAIProvider", provider: "custom" });
    expect(doc.settings.aiProvider).toBe("custom");
    expect(doc.settings.apiKey).toBe("");
    expect(doc.settings.providerProfiles?.gemini?.apiKey).toBe("AIza-gemini-key");

    doc = reduce(doc, {
      type: "updateSettings",
      patch: {
        apiBase: "https://relay.example.com/v1",
        model: "deepseek-r1",
        apiKey: "sk-custom-key",
        apiMode: "chat",
        reasoningEffort: "high",
      },
    });
    doc = reduce(doc, { type: "switchAIProvider", provider: "gemini" });
    expect(doc.settings.aiProvider).toBe("gemini");
    expect(doc.settings.apiKey).toBe("AIza-gemini-key");
    expect(doc.settings.model).toBe("gemini-2.5-flash");
    expect(doc.settings.reasoningEffort).toBe("low");
    expect(doc.settings.providerProfiles?.custom?.apiBase).toBe("https://relay.example.com/v1");
    expect(doc.settings.providerProfiles?.custom?.model).toBe("deepseek-r1");
    expect(doc.settings.providerProfiles?.custom?.apiKey).toBe("sk-custom-key");

    // Legacy backup without providerProfiles seeds the inferred provider slot
    const legacy = parseDoc({
      schemaVersion: 2,
      settingsUpdatedAt: 1000,
      settings: {
        apiBase: "https://generativelanguage.googleapis.com/v1beta/openai",
        model: "gemini-2.5-pro",
        apiKey: "AIza-legacy",
        apiMode: "chat",
        reasoningEffort: "medium",
      },
    });
    expect(legacy.settings.aiProvider).toBe("gemini");
    expect(legacy.settings.providerProfiles?.gemini?.apiKey).toBe("AIza-legacy");

    // Merging a newer doc switched to an empty custom provider must not leak gemini key into custom top-level
    const switchedEmptyCustom: Doc = {
      ...emptyDoc(),
      settingsUpdatedAt: 2000,
      settings: {
        ...emptyDoc().settings,
        aiProvider: "custom",
        apiBase: "https://relay.example.com/v1",
        model: "custom-model",
        apiKey: "",
        providerProfiles: {
          custom: {
            apiBase: "https://relay.example.com/v1",
            model: "custom-model",
            apiKey: "",
            apiMode: "auto",
            reasoningEffort: "auto",
          },
        },
      },
    };
    const merged = mergeDoc(legacy, switchedEmptyCustom);
    expect(merged.settings.aiProvider).toBe("custom");
    expect(merged.settings.apiKey).toBe("");
    expect(merged.settings.providerProfiles?.gemini?.apiKey).toBe("AIza-legacy");
    expect(merged.settings.providerProfiles?.custom?.model).toBe("custom-model");
  });
});
