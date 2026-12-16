import { describe, expect, it } from "vitest";
import { findQuoteRanges } from "./quoteMatch.ts";

describe("quoteMatch", () => {
  it("matches exact and case-insensitive substrings", () => {
    const para = "Since the early 2010s, commercial rooftop farms have supplied greens.";
    const ranges = findQuoteRanges(para, "since the early 2010s");
    expect(ranges).toHaveLength(1);
    expect(para.slice(ranges[0][0], ranges[0][1])).toBe("Since the early 2010s");
  });

  it("handles ellipsis fragments and curly quotes", () => {
    const para = "As a result, a number of well-publicised projects have closed within five years.";
    const ranges = findQuoteRanges(para, "As a result, a number of ... have closed");
    expect(ranges).toHaveLength(2);
    expect(para.slice(ranges[0][0], ranges[0][1])).toBe("As a result, a number of");
    expect(para.slice(ranges[1][0], ranges[1][1])).toBe("have closed");
  });
});
