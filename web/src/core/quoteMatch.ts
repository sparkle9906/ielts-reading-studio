function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildFuzzyPattern(fragment: string): RegExp | null {
  const trimmed = fragment.trim();
  if (trimmed.length < 3) return null;
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;
  const pattern = tokens
    .map((token) =>
      escapeRegex(token)
        .replace(/['’‘]/g, "['’‘]")
        .replace(/["“”]/g, "[\"“”]")
        .replace(/[-–—]/g, "[-–—]"),
    )
    .join("\\s+");
  return new RegExp(pattern, "i");
}

export function findQuoteRanges(paragraphEn: string, quote: string | undefined): [number, number][] {
  if (!quote || !paragraphEn) return [];
  const cleaned = quote.trim();
  if (!cleaned) return [];

  const fragments = cleaned
    .split(/\s*(?:\.{3}|…)\s*/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 4);

  const targets = fragments.length > 0 ? fragments : [cleaned];
  const rawRanges: [number, number][] = [];

  for (const part of targets) {
    const regex = buildFuzzyPattern(part);
    if (!regex) continue;
    const match = regex.exec(paragraphEn);
    if (match && match[0].length > 0) {
      rawRanges.push([match.index, match.index + match[0].length]);
    }
  }

  if (rawRanges.length === 0) return [];
  rawRanges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  const merged: [number, number][] = [rawRanges[0]];
  for (let i = 1; i < rawRanges.length; i += 1) {
    const prev = merged[merged.length - 1];
    const curr = rawRanges[i];
    if (curr[0] <= prev[1]) {
      prev[1] = Math.max(prev[1], curr[1]);
    } else {
      merged.push(curr);
    }
  }
  return merged;
}
