import type { Difficulty, Passage, QuestionGroup, QuestionKind } from "../types/domain.ts";
import { normalize, wordCount } from "./grade.ts";
import { parsePassage } from "./parsePassage.ts";
import {
  DIFFICULTIES,
  KINDS,
  firstString,
  isPlainObject,
  normalizeParagraphLabel,
  optionalText,
  parseFiniteInt,
  record,
} from "./parsePrimitives.ts";

function sanitizeModelGroup(group: QuestionGroup): QuestionGroup {
  const dropOptions = group.kind === "true-false" || group.kind === "yes-no" || group.kind === "completion";
  let effectiveLimit = group.wordLimit;
  if (group.kind === "completion" && effectiveLimit != null) {
    const maxPrimaryWords = group.questions.reduce((max, q) => Math.max(max, wordCount(q.answer)), 0);
    effectiveLimit = Math.max(effectiveLimit, maxPrimaryWords);
  }

  const questions = group.questions.map((q) => {
    if (!q.alternates?.length) return q;
    const seen = new Set<string>([normalize(q.answer)]);
    const filtered: string[] = [];
    for (const alt of q.alternates) {
      const trimmed = alt.trim();
      const key = normalize(trimmed);
      if (!trimmed || seen.has(key)) continue;
      if (group.kind === "completion" && effectiveLimit != null && wordCount(trimmed) > effectiveLimit) continue;
      seen.add(key);
      filtered.push(trimmed);
    }
    const { alternates: _dropped, ...rest } = q;
    return filtered.length > 0 ? { ...rest, alternates: filtered } : rest;
  });

  const baseGroup = dropOptions
    ? (() => {
        const { options: _droppedOpts, ...restGroup } = group;
        return restGroup;
      })()
    : group;

  return {
    ...baseGroup,
    ...(effectiveLimit != null ? { wordLimit: effectiveLimit } : {}),
    questions,
  };
}

function unwrapModelPassageObject(value: unknown): Record<string, unknown> {
  if (Array.isArray(value) && value.length > 0) {
    return unwrapModelPassageObject(value[0]);
  }
  const row = record(value, "model");
  for (const wrapperKey of ["passage", "data", "result", "output"]) {
    const inner = row[wrapperKey];
    if (isPlainObject(inner) && ("paragraphs" in inner || "groups" in inner)) {
      return inner;
    }
  }
  return row;
}

function normalizeModelDifficulty(raw: unknown): Difficulty {
  if (typeof raw === "number") {
    if (raw === 1) return "passage-1";
    if (raw === 3) return "passage-3";
    return "passage-2";
  }
  if (typeof raw !== "string") return "passage-2";
  const norm = raw.trim().toLowerCase().replace(/[_\s]+/g, "-");
  if (DIFFICULTIES.has(norm as Difficulty)) return norm as Difficulty;
  if (/(?:^|-)1$|p1|easy|basic/.test(norm)) return "passage-1";
  if (/(?:^|-)3$|p3|hard|advanced/.test(norm)) return "passage-3";
  return "passage-2";
}

function normalizeParagraphObject(row: Record<string, unknown>, fallbackLabel: string): Record<string, unknown> {
  const rawLabel = row.label ?? row.id ?? row.letter ?? row.paragraph ?? row.name ?? row.heading;
  return {
    ...row,
    label: normalizeParagraphLabel(rawLabel) ?? fallbackLabel,
    en: firstString(row, ["en", "text", "content", "body", "english", "enText"]) ?? "",
    zh: firstString(row, ["zh", "translation", "zhText", "chinese", "cn"]) ?? "",
  };
}

function normalizeModelParagraphs(raw: unknown): unknown[] {
  if (isPlainObject(raw)) {
    return Object.entries(raw).map(([key, val], idx) => {
      const fallbackLabel = key.trim() || String.fromCharCode(65 + idx);
      if (typeof val === "string") return { label: fallbackLabel, en: val, zh: "" };
      if (isPlainObject(val)) {
        return {
          label: firstString(val, ["label", "id", "letter", "paragraph", "name"]) ?? fallbackLabel,
          en: firstString(val, ["en", "text", "content", "body", "english", "enText"]) ?? "",
          zh: firstString(val, ["zh", "translation", "zhText", "chinese", "cn"]) ?? "",
        };
      }
      return val;
    });
  }
  if (!Array.isArray(raw)) return [];
  return raw.map((item, idx) => {
    const fallbackLabel = String.fromCharCode(65 + idx);
    if (typeof item === "string") {
      const prefixMatch = item.match(/^\s*(?:Paragraph\s+)?([A-Z])[.:)\]]\s+([\s\S]+)$/i);
      if (prefixMatch?.[1] && prefixMatch[2]) {
        return { label: prefixMatch[1].toUpperCase(), en: prefixMatch[2].trim(), zh: "" };
      }
      return { label: fallbackLabel, en: item.trim(), zh: "" };
    }
    return isPlainObject(item) ? normalizeParagraphObject(item, fallbackLabel) : item;
  });
}

function normalizeModelKind(raw: unknown): QuestionKind | unknown {
  if (typeof raw !== "string") return raw;
  const k = raw.trim().toLowerCase().replace(/[_\s/]+/g, "-");
  if (KINDS.has(k as QuestionKind)) return k;
  if (k.includes("true") || k === "tfng" || k === "t-f-ng") return "true-false";
  if (k.includes("yes") || k === "ynng" || k === "y-n-ng") return "yes-no";
  if (k.includes("heading")) return "headings";
  if (k.includes("info")) return "information";
  if (k.includes("feature")) return "features";
  if (k.includes("choice") || k === "mcq") return "choice";
  if (k.includes("complet") || k.includes("summary") || k.includes("blank") || k.includes("fill")) return "completion";
  return k;
}

function normalizeModelOptions(raw: unknown): unknown {
  if (!Array.isArray(raw)) return raw;
  return raw.map((item, idx) => {
    const fallbackId = String.fromCharCode(65 + idx);
    if (typeof item === "string") {
      const match = item.match(/^\s*([A-Za-z0-9ivxIVX]+)[.:)\]]\s+(.+)$/);
      return match?.[1] && match[2]
        ? { id: match[1], en: match[2].trim(), zh: "" }
        : { id: fallbackId, en: item.trim(), zh: "" };
    }
    if (!isPlainObject(item)) return item;
    const id =
      typeof item.id === "string" && item.id.trim()
        ? item.id.trim()
        : typeof item.id === "number"
          ? String(item.id)
          : firstString(item, ["label", "key", "letter"]) ?? fallbackId;
    return {
      ...item,
      id,
      en: firstString(item, ["en", "text", "label", "content"]) ?? id,
      zh: firstString(item, ["zh", "translation", "chinese", "cn"]) ?? "",
    };
  });
}

function extractAnswerAndExtras(rawAnswer: unknown): { answer: string; extraAlts: string[] } {
  if (typeof rawAnswer === "string") return { answer: rawAnswer, extraAlts: [] };
  if (typeof rawAnswer === "number" || typeof rawAnswer === "boolean") {
    return { answer: String(rawAnswer), extraAlts: [] };
  }
  if (Array.isArray(rawAnswer)) {
    const strs = rawAnswer.filter((x): x is string => typeof x === "string" && x.trim().length > 0);
    return { answer: strs[0] ?? "", extraAlts: strs.slice(1) };
  }
  return { answer: "", extraAlts: [] };
}

function normalizeModelQuestion(qItem: unknown, defaultNumber: number): { value: unknown; nextNumber: number } {
  if (!isPlainObject(qItem)) return { value: qItem, nextNumber: defaultNumber };
  const number = parseFiniteInt(qItem.number) ?? defaultNumber;
  const { answer, extraAlts } = extractAnswerAndExtras(qItem.answer);

  const altsRaw = qItem.alternates;
  const altsList = Array.isArray(altsRaw)
    ? altsRaw.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
    : typeof altsRaw === "string" && altsRaw.trim()
      ? [altsRaw.trim()]
      : [];
  const alternates = [...altsList, ...extraAlts];

  const locateParagraphRaw = qItem.locateParagraph ?? qItem.paragraph;
  const locateParagraph =
    typeof locateParagraphRaw === "string" && locateParagraphRaw.trim()
      ? (locateParagraphRaw.trim().match(/^(?:Paragraph\s+)?([A-Z])$/i)?.[1]?.toUpperCase() ?? locateParagraphRaw.trim())
      : typeof locateParagraphRaw === "number" && locateParagraphRaw >= 1 && locateParagraphRaw <= 26
        ? String.fromCharCode(64 + locateParagraphRaw)
        : undefined;
  const locateQuote = typeof qItem.locateQuote === "string" && qItem.locateQuote.trim() ? qItem.locateQuote : undefined;

  const nextQ: Record<string, unknown> = {
    ...qItem,
    number,
    stemEn: firstString(qItem, ["stemEn", "stem", "question", "text", "prompt"]) ?? `Question ${number}`,
    stemZh: firstString(qItem, ["stemZh", "translation", "zh", "stem_zh"]) ?? "",
    answer,
    explanation: firstString(qItem, ["explanation", "analysis", "reason"]) ?? "",
  };
  if (alternates.length > 0) nextQ.alternates = alternates;
  else delete nextQ.alternates;
  if (qItem.options != null) nextQ.options = normalizeModelOptions(qItem.options);
  if (locateParagraph) nextQ.locateParagraph = locateParagraph;
  else delete nextQ.locateParagraph;
  if (locateQuote) nextQ.locateQuote = locateQuote;
  else delete nextQ.locateQuote;
  return { value: nextQ, nextNumber: number + 1 };
}

function normalizeModelGroups(raw: unknown): unknown[] {
  if (!Array.isArray(raw)) return [];
  let seqNumber = 1;
  return raw.map((gItem) => {
    if (!isPlainObject(gItem)) return gItem;
    const wordLimit = parseFiniteInt(gItem.wordLimit);
    const reuse = typeof gItem.reuse === "boolean" ? gItem.reuse : gItem.reuse === "true";
    const rawQuestions = Array.isArray(gItem.questions) ? gItem.questions : [];
    const questions = rawQuestions.map((qItem) => {
      const normalized = normalizeModelQuestion(qItem, seqNumber);
      seqNumber = normalized.nextNumber;
      return normalized.value;
    });

    const nextG: Record<string, unknown> = {
      ...gItem,
      kind: normalizeModelKind(gItem.kind),
      reuse,
      questions,
    };
    if (wordLimit != null) nextG.wordLimit = wordLimit;
    else delete nextG.wordLimit;
    if (gItem.options != null) nextG.options = normalizeModelOptions(gItem.options);
    return nextG;
  });
}

function normalizeModelVocab(raw: unknown): unknown[] {
  if (!Array.isArray(raw)) return [];
  const out: Record<string, unknown>[] = [];
  for (const item of raw) {
    if (!isPlainObject(item)) continue;
    const word = firstString(item, ["word", "term", "vocab"]);
    if (!word) continue;
    out.push({
      ...item,
      word,
      ipa: optionalText(item.ipa),
      pos: optionalText(item.pos),
      glossZh: firstString(item, ["glossZh", "gloss", "meaning", "zh", "definition"]) ?? "",
      otherSenses: optionalText(item.otherSenses),
      collocations: optionalText(item.collocations),
      usage: optionalText(item.usage),
      exampleEn: optionalText(item.exampleEn),
      exampleZh: optionalText(item.exampleZh),
    });
  }
  return out;
}

function normalizeModelPatterns(raw: unknown): unknown[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isPlainObject);
}

export function parseModelPassage(value: unknown, id: string, date: string): Passage {
  const row = unwrapModelPassageObject(value);
  const titleEn = firstString(row, ["titleEn", "title", "title_en"]) ?? "Untitled Passage";
  const titleZh = firstString(row, ["titleZh", "title_zh", "zhTitle"]) ?? titleEn;
  const suggestedMinutes = parseFiniteInt(row.suggestedMinutes) ?? 20;

  const normalized = {
    ...row,
    id,
    date,
    titleEn,
    titleZh,
    suggestedMinutes,
    difficulty: normalizeModelDifficulty(row.difficulty),
    paragraphs: normalizeModelParagraphs(row.paragraphs),
    groups: normalizeModelGroups(row.groups),
    vocab: normalizeModelVocab(row.vocab),
    patterns: normalizeModelPatterns(row.patterns),
  };

  const parsed = parsePassage(normalized, "model");
  return {
    ...parsed,
    groups: parsed.groups.map(sanitizeModelGroup),
  };
}
