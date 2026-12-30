import type { Passage, PassageProgress, Question, QuestionKind } from "../types/domain.ts";

export type ParaphraseItem = {
  id: string;
  stemExpr: string;
  passageExpr: string;
  note?: string;
  exampleEn?: string;
  exampleZh?: string;
  passageId: string;
  passageTitleEn: string;
  passageTitleZh: string;
  questionNumber: number;
  kind: QuestionKind;
};

export type HighlightSegment = {
  text: string;
  hit: boolean;
};

const HAN = /\p{Script=Han}/u;
const ABBREV_END = /(?:\b(?:Mr|Mrs|Ms|Dr|Prof|St|vs|etc|e\.g|i\.e|Fig|No|al)\.$)/i;

function stripPrefix(line: string): string {
  return line.replace(/^(?:同义替换|解析|说明)(?:\s*\/\s*(?:同义替换|解析|说明))*\s*[：:]\s*/, "").trim();
}

function splitNote(rawRight: string): { expr: string; note?: string } {
  const match = rawRight.match(/^(.*?)（([^）]*\p{Script=Han}[^）]*)）\s*$/u);
  if (match) {
    return { expr: match[1].trim(), note: match[2].trim() };
  }
  return { expr: rawRight.trim() };
}

export function splitEnSentences(text: string): string[] {
  const out: string[] = [];
  let start = 0;
  const re = /([.!?]["”’)]*)\s+(?=[A-Z“"'0-9])/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const end = m.index + m[1].length;
    const candidate = text.slice(start, end);
    if (ABBREV_END.test(candidate.trim())) continue;
    const trimmed = candidate.trim();
    if (trimmed) out.push(trimmed);
    start = m.index + m[0].length;
  }
  const rest = text.slice(start).trim();
  if (rest) out.push(rest);
  return out;
}

export function splitZhSentences(text: string): string[] {
  const out: string[] = [];
  let start = 0;
  const re = /([。！？]+[”’）)]*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const end = m.index + m[1].length;
    const trimmed = text.slice(start, end).trim();
    if (trimmed) out.push(trimmed);
    start = end;
  }
  const rest = text.slice(start).trim();
  if (rest) out.push(rest);
  return out;
}

function normalizeForMatch(text: string): string {
  return text
    .replace(/[\u2013\u2014\u2212]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function extractCandidates(passageExpr: string): string[] {
  return passageExpr
    .split("/")
    .map((part) => part.replace(/^[\s'"“”‘’()（）]+|[\s'"“”‘’()（）]+$/g, "").trim())
    .filter((part) => part.length > 0);
}

function alignZhSentence(enSents: string[], zhSents: string[], sentIdx: number): string | undefined {
  if (zhSents.length === 0) return undefined;
  if (enSents.length === zhSents.length) return zhSents[sentIdx];

  const totalEn = enSents.reduce((sum, s) => sum + s.length, 0) || 1;
  let enStart = 0;
  for (let i = 0; i < sentIdx; i += 1) enStart += enSents[i]!.length;
  const startRatio = enStart / totalEn;
  const endRatio = (enStart + enSents[sentIdx]!.length) / totalEn;
  const targetMid = (startRatio + endRatio) / 2;

  const totalZh = zhSents.reduce((sum, s) => sum + s.length, 0) || 1;
  let zhStart = 0;
  const inRange: string[] = [];
  let closest = zhSents[0]!;
  let closestDist = Number.POSITIVE_INFINITY;

  for (const zh of zhSents) {
    const zhMid = (zhStart + zh.length / 2) / totalZh;
    zhStart += zh.length;
    if (zhMid >= startRatio && zhMid <= endRatio) {
      inRange.push(zh);
    }
    const dist = Math.abs(zhMid - targetMid);
    if (dist < closestDist) {
      closestDist = dist;
      closest = zh;
    }
  }

  return inRange.length > 0 ? inRange.join("") : closest;
}

type ExampleMatch = { exampleEn?: string; exampleZh?: string };
type TextRange = { start: number; end: number };

function findSentenceByQuote(normSents: string[], locateQuote: string | undefined): number {
  if (!locateQuote) return -1;
  const parts = locateQuote
    .split(/\.{3}|…/)
    .map(normalizeForMatch)
    .filter((p) => p.length > 0);
  if (parts.length === 0) return -1;

  const allHit = normSents.findIndex((s) => parts.every((part) => s.includes(part)));
  if (allHit >= 0) return allHit;

  const longest = [...parts].sort((a, b) => b.length - a.length)[0]!;
  const longestHit = normSents.findIndex((s) => s.includes(longest));
  if (longestHit >= 0 || longest.length <= 20) return longestHit;

  const prefix = longest.slice(0, 20);
  return normSents.findIndex((s) => s.includes(prefix));
}

function findSentenceInParagraph(
  para: Passage["paragraphs"][number],
  candidates: string[],
  locateQuote?: string,
): ExampleMatch | null {
  const enSents = splitEnSentences(para.en);
  const zhSents = splitZhSentences(para.zh);
  const normSents = enSents.map(normalizeForMatch);

  let sentIdx = normSents.findIndex((s) => candidates.some((c) => s.includes(c)));
  if (sentIdx < 0 && locateQuote) {
    sentIdx = findSentenceByQuote(normSents, locateQuote);
  }
  if (sentIdx < 0) return null;

  return {
    exampleEn: enSents[sentIdx],
    exampleZh: alignZhSentence(enSents, zhSents, sentIdx),
  };
}

function findExample(passage: Passage, question: Question, passageExpr: string): ExampleMatch {
  const candidates = extractCandidates(passageExpr)
    .map(normalizeForMatch)
    .filter(Boolean);

  const para = question.locateParagraph
    ? passage.paragraphs.find((p) => p.label === question.locateParagraph)
    : undefined;

  if (para) {
    const matched = findSentenceInParagraph(para, candidates, question.locateQuote);
    if (matched) return matched;
  }

  for (const other of passage.paragraphs) {
    if (other.label === para?.label) continue;
    const matched = findSentenceInParagraph(other, candidates);
    if (matched) return matched;
  }

  const fallbackEn =
    question.locateQuote?.trim() ||
    (/^Paragraph\s+[A-Z]$/i.test(question.stemEn.trim()) ? undefined : question.stemEn.trim()) ||
    undefined;
  const fallbackZh = question.stemZh.trim() || para?.zh.trim() || undefined;
  return { exampleEn: fallbackEn, exampleZh: fallbackZh };
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function collectCandidateMatches(sentence: string, cand: string): TextRange[] {
  const escaped = escapeRegExp(cand).replace(/\s+/g, "\\s+");
  const startsWithWord = /[A-Za-z0-9]/.test(cand[0]!);
  const endsWithWord = /[A-Za-z0-9]/.test(cand[cand.length - 1]!);
  const pattern = `${startsWithWord ? "(?<![A-Za-z0-9])" : ""}${escaped}${endsWithWord ? "(?![A-Za-z0-9])" : ""}`;

  const collect = (re: RegExp): TextRange[] => {
    const hits: TextRange[] = [];
    let m: RegExpExecArray | null;
    while ((m = re.exec(sentence)) !== null) {
      if (m[0].length === 0) break;
      hits.push({ start: m.index, end: m.index + m[0].length });
    }
    return hits;
  };

  const strictHits = collect(new RegExp(pattern, "gi"));
  return strictHits.length > 0 ? strictHits : collect(new RegExp(escaped, "gi"));
}

function mergeIntervals(ranges: TextRange[]): TextRange[] {
  const sorted = [...ranges].sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: TextRange[] = [];
  for (const r of sorted) {
    const prev = merged[merged.length - 1];
    if (!prev || r.start >= prev.end) {
      merged.push(r);
    } else if (r.end > prev.end) {
      prev.end = r.end;
    }
  }
  return merged;
}

export function highlightExampleSegments(sentence: string, passageExpr: string): HighlightSegment[] {
  if (!sentence) return [];
  const candidates = extractCandidates(passageExpr).sort((a, b) => b.length - a.length);
  if (candidates.length === 0) return [{ text: sentence, hit: false }];

  const ranges = candidates.flatMap((cand) => collectCandidateMatches(sentence, cand));
  if (ranges.length === 0) return [{ text: sentence, hit: false }];

  const out: HighlightSegment[] = [];
  let cursor = 0;
  for (const r of mergeIntervals(ranges)) {
    if (r.start > cursor) out.push({ text: sentence.slice(cursor, r.start), hit: false });
    out.push({ text: sentence.slice(r.start, r.end), hit: true });
    cursor = r.end;
  }
  if (cursor < sentence.length) out.push({ text: sentence.slice(cursor), hit: false });
  return out;
}

type RawParaphrasePair = {
  stemExpr: string;
  passageExpr: string;
  note?: string;
};

function parseExplanationPairs(explanation: string | undefined): RawParaphrasePair[] {
  if (!explanation) return [];
  const pairs: RawParaphrasePair[] = [];
  for (const rawLine of explanation.split("\n")) {
    if (!rawLine.includes("≈")) continue;
    const line = stripPrefix(rawLine);
    for (const chunk of line.split(/[；;]/)) {
      const idx = chunk.indexOf("≈");
      if (idx < 0) continue;
      const stemExpr = stripPrefix(chunk.slice(0, idx));
      const { expr: passageExpr, note } = splitNote(chunk.slice(idx + 1));
      if (!stemExpr || !passageExpr) continue;
      if (HAN.test(stemExpr) || HAN.test(passageExpr)) continue;
      pairs.push({ stemExpr, passageExpr, note });
    }
  }
  return pairs;
}

export function extractParaphrases(
  passages: Passage[],
  progress: Record<string, PassageProgress>,
): ParaphraseItem[] {
  const seen = new Set<string>();
  const out: ParaphraseItem[] = [];

  for (const passage of passages) {
    if ((progress[passage.id]?.attempts.length ?? 0) === 0) continue;

    for (const group of passage.groups) {
      for (const question of group.questions) {
        for (const pair of parseExplanationPairs(question.explanation)) {
          const dedupeKey = `${pair.stemExpr.toLowerCase()}||${pair.passageExpr.toLowerCase()}`;
          if (seen.has(dedupeKey)) continue;
          seen.add(dedupeKey);

          const { exampleEn, exampleZh } = findExample(passage, question, pair.passageExpr);
          out.push({
            id: `${passage.id}-q${question.number}-${out.length}`,
            stemExpr: pair.stemExpr,
            passageExpr: pair.passageExpr,
            note: pair.note,
            exampleEn,
            exampleZh,
            passageId: passage.id,
            passageTitleEn: passage.titleEn,
            passageTitleZh: passage.titleZh,
            questionNumber: question.number,
            kind: group.kind,
          });
        }
      }
    }
  }

  return out;
}
