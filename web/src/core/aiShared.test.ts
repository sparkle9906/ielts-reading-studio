import { describe, expect, it } from "vitest";
import {
  buildAnthropicRequestBody,
  buildEndpointRequestBody,
  buildGenerateUserPrompt,
  cleanModelIds,
  createAILogger,
  extractChatText,
  extractJsonObject,
  extractModelIdsFromPayload,
  isAnthropicBase,
  normalizeBase,
  parseApiResponseBody,
  previewSnippet,
  runProtocolFallback,
  sanitizeApiKey,
} from "./aiShared.ts";

describe("aiShared", () => {
  it("sanitizes pasted curl headers and quotes from API keys", () => {
    expect(sanitizeApiKey("  'sk-test-123' \n")).toBe("sk-test-123");
    expect(sanitizeApiKey("Authorization: Bearer sk-bearer-abc")).toBe("sk-bearer-abc");
    expect(sanitizeApiKey("x-goog-api-key: AIzaTestKey")).toBe("AIzaTestKey");
    expect(sanitizeApiKey("curl -H 'x-api-key: sk-ant-xyz'")).toBe("sk-ant-xyz");
  });

  it("normalizes base URLs and detects Anthropic endpoints", () => {
    expect(normalizeBase("https://api.openai.com")).toBe("https://api.openai.com/v1");
    expect(normalizeBase("https://api.openai.com/v1/chat/completions/")).toBe("https://api.openai.com/v1");
    expect(isAnthropicBase("https://api.anthropic.com")).toBe(true);
    expect(isAnthropicBase("https://api.openai.com/v1")).toBe(false);
  });

  it("filters non-chat models and extracts JSON payloads", () => {
    expect(
      cleanModelIds(["models/gemini-3.5-flash", "text-embedding-004", "gpt-5.4", "gemini-3.5-flash"]),
    ).toEqual(["gemini-3.5-flash", "gpt-5.4"]);

    expect(
      extractModelIdsFromPayload({
        data: [{ id: "gpt-4.1" }, { id: "whisper-1" }],
        models: [{ name: "models/gemini-4-hydrogen" }],
      }),
    ).toEqual(["gemini-4-hydrogen", "gpt-4.1"]);

    expect(extractJsonObject("```json\n{\"ok\":true}\n```")).toEqual({ ok: true });
    expect(extractJsonObject("prefix {\"a\": 1} suffix")).toEqual({ a: 1 });
  });

  it("extracts JSON reliably across <think> blocks, trailing commas, unescaped newlines, and SSE streams", () => {
    const withThinkAndBrokenJson = `<think>Let me sketch {not valid json} first.
\`\`\`json
{"scratch": true}
\`\`\`
</think>
Here is the passage:
\`\`\`json
{
  "titleEn": "Ocean Gliders",
  "paragraphs": [
    {"en": "Line one\nLine two", "zh": "第一行",},
  ],
}
\`\`\``;
    const parsed = extractJsonObject(withThinkAndBrokenJson) as {
      titleEn: string;
      paragraphs: { en: string }[];
    };
    expect(parsed.titleEn).toBe("Ocean Gliders");
    expect(parsed.paragraphs[0]?.en).toContain("Line one");

    const sseBody = [
      'data: {"choices":[{"delta":{"content":"{\\"titleEn\\":"}}]}',
      'data: {"choices":[{"delta":{"content":"\\"Sponge Cities\\"}"}}]}',
      "data: [DONE]",
    ].join("\n\n");
    const assembledPayload = parseApiResponseBody(sseBody, "chat");
    expect(extractChatText(assembledPayload)).toBe('{"titleEn":"Sponge Cities"}');

    const geminiNative = {
      candidates: [
        {
          content: {
            parts: [
              { thought: true, text: "thinking..." },
              { text: '{"titleEn":"Native Gemini"}' },
            ],
          },
        },
      ],
    };
    expect(extractChatText(geminiNative)).toBe('{"titleEn":"Native Gemini"}');

    // Responses SSE with broken response.completed (only 2 chars) and reasoning deltas must preserve full output_text deltas
    const responsesSse = [
      'data: {"type":"response.reasoning_summary_text.delta","delta":"{bad reasoning}"}',
      'data: {"type":"response.output_text.delta","delta":"{\\"titleEn\\":"}',
      'data: {"type":"response.output_text.delta","delta":"\\"Bench Infrastructure\\"}"}',
      'data: {"type":"response.completed","response":{"output":[{"type":"message","content":[{"type":"output_text","text":"iv"}]}]}}',
      "data: [DONE]",
    ].join("\n");
    const respPayload = parseApiResponseBody(responsesSse, "responses");
    expect((respPayload as { output_text: string }).output_text).toBe('{"titleEn":"Bench Infrastructure"}');
  });

  it("builds prompts and request bodies cleanly", () => {
    const prompt = buildGenerateUserPrompt({
      difficulty: "passage-2",
      topic: "glacier cores",
      focusKinds: ["true-false", "completion"],
    });
    expect(prompt).toContain("passage-2");
    expect(prompt).toContain("glacier cores");
    expect(prompt).toContain("true-false");

    const anthropicBody = buildAnthropicRequestBody({
      model: "claude-sonnet-4-6",
      systemPrompt: "sys",
      userPrompt: "usr",
      reasoningEffort: "medium",
    });
    expect(anthropicBody.thinking).toEqual({ type: "enabled", budget_tokens: 2048 });

    const chatBody = buildEndpointRequestBody({
      kind: "chat",
      model: "gpt-5.4",
      systemPrompt: "sys",
      userPrompt: "usr",
      reasoningEffort: "low",
    });
    expect(chatBody.reasoning_effort).toBe("low");
  });

  it("falls back between protocols and retries without unsupported reasoning_effort", async () => {
    const calls: string[] = [];
    const result = await runProtocolFallback({
      apiBase: "https://api.openai.com/v1",
      apiMode: "auto",
      reasoningEffort: "high",
      callAnthropic: async () => "anthropic",
      callEndpoint: async (kind, omitEffort) => {
        calls.push(`${kind}:${omitEffort}`);
        if (kind === "chat" && !omitEffort) {
          const err = new Error("reasoning_effort unsupported") as Error & { status?: number };
          err.status = 400;
          throw err;
        }
        return "ok-chat";
      },
    });
    expect(result).toBe("ok-chat");
    expect(calls).toEqual(["chat:false", "chat:true"]);

    const autoCalls: string[] = [];
    const fallbackResult = await runProtocolFallback({
      apiBase: "https://www.packyapi.ai/v1",
      apiMode: "auto",
      expectJson: true,
      callAnthropic: async () => "anthropic",
      callEndpoint: async (kind, _omitEffort, omitJson) => {
        autoCalls.push(`${kind}:omitJson=${Boolean(omitJson)}`);
        if (kind === "responses" && !omitJson) {
          const err = new Error("text.format unsupported") as Error & { status?: number };
          err.status = 400;
          throw err;
        }
        if (kind === "responses") {
          const err = new Error("Not found") as Error & { status?: number };
          err.status = 404;
          throw err;
        }
        return "ok-secondary";
      },
    });
    expect(fallbackResult).toBe("ok-secondary");
    expect(autoCalls).toEqual(["responses:omitJson=false", "responses:omitJson=true", "chat:omitJson=false"]);
  });

  it("caps logger entries via ring buffer, notifies subscribers, and builds preview snippets", () => {
    const short = "  hello   world  ";
    expect(previewSnippet(short, 20, 10)).toBe("hello world");

    const long = `${"A".repeat(40)}middle-content${"Z".repeat(30)}`;
    const snippet = previewSnippet(long, 10, 8);
    expect(snippet).toBe(`${"A".repeat(10)} ... ${"Z".repeat(8)}`);

    const logger = createAILogger("[Test]", 3);
    let notifications = 0;
    const unsubscribe = logger.subscribe(() => {
      notifications += 1;
    });

    logger.record("info", "e1", { step: 1 });
    logger.record("error", "e2", { step: 2 });
    logger.record("info", "e3", { step: 3 });
    logger.record("info", "e4", { step: 4 });

    expect(notifications).toBe(4);
    expect(logger.getLogs().map((e) => e.event)).toEqual(["e2", "e3", "e4"]);
    expect(logger.getLogs()[0]?.level).toBe("error");

    logger.clear();
    expect(notifications).toBe(5);
    expect(logger.getLogs()).toEqual([]);

    unsubscribe();
    logger.record("info", "e5", {});
    expect(notifications).toBe(5);
  });
});
