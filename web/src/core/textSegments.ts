import type { PassageHighlight, Vocab } from "../types/domain.ts";

export type TextSegment = {
  start: number;
  end: number;
  text: string;
  highlight?: PassageHighlight;
  isEvidence: boolean;
  vocabWord?: string;
};

function findVocabRanges(text: string, vocab: Vocab[]): { start: number; end: number; word: string }[] {
  if (!vocab.length || !text) return [];
  const sorted = [...vocab].sort((a, b) => b.word.length - a.word.length);
  const pattern = sorted.map((item) => item.word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  if (!pattern) return [];
  const regex = new RegExp(`\\b(${pattern})\\b`, "gi");
  const byLower = new Map<string, string>();
  for (const item of sorted) {
    byLower.set(item.word.toLowerCase(), item.word);
  }
  const ranges: { start: number; end: number; word: string }[] = [];
  for (const match of text.matchAll(regex)) {
    const index = match.index ?? -1;
    if (index < 0) continue;
    const matched = match[0];
    const canonical = byLower.get(matched.toLowerCase());
    if (!canonical) continue;
    ranges.push({ start: index, end: index + matched.length, word: canonical });
  }
  return ranges;
}

export function buildTextSegments(
  text: string,
  highlights: PassageHighlight[],
  evidenceRanges: [number, number][],
  vocab: Vocab[],
): TextSegment[] {
  if (!text) return [];
  const vocabRanges = findVocabRanges(text, vocab);
  const bounds = new Set<number>([0, text.length]);

  for (const h of highlights) {
    const s = Math.max(0, Math.min(text.length, h.start));
    const e = Math.max(0, Math.min(text.length, h.end));
    if (e > s) {
      bounds.add(s);
      bounds.add(e);
    }
  }
  for (const [sRaw, eRaw] of evidenceRanges) {
    const s = Math.max(0, Math.min(text.length, sRaw));
    const e = Math.max(0, Math.min(text.length, eRaw));
    if (e > s) {
      bounds.add(s);
      bounds.add(e);
    }
  }
  for (const v of vocabRanges) {
    bounds.add(v.start);
    bounds.add(v.end);
  }

  const points = [...bounds].sort((a, b) => a - b);
  const segments: TextSegment[] = [];

  for (let i = 0; i < points.length - 1; i += 1) {
    const start = points[i];
    const end = points[i + 1];
    if (end <= start) continue;
    const mid = start + (end - start) / 2;

    const highlight = highlights.findLast((h) => h.start <= mid && mid < h.end);
    const isEvidence = evidenceRanges.some(([es, ee]) => es <= mid && mid < ee);
    const vocabMatch = vocabRanges.find((v) => v.start <= mid && mid < v.end);

    segments.push({
      start,
      end,
      text: text.slice(start, end),
      highlight,
      isEvidence,
      vocabWord: vocabMatch?.word,
    });
  }

  return segments;
}
