import type {
  Difficulty,
  Option,
  Paragraph,
  Passage,
  Pattern,
  Question,
  QuestionGroup,
  QuestionKind,
  Vocab,
} from "../types/domain.ts";
import { DIFFICULTIES, KINDS, fail, list, num, optionalText, record, text } from "./parsePrimitives.ts";

function parseOption(value: unknown, path: string): Option {
  const row = record(value, path);
  return { id: text(row.id, `${path}.id`), en: text(row.en, `${path}.en`), zh: optionalText(row.zh) };
}

function parseQuestion(value: unknown, path: string): Question {
  const row = record(value, path);
  const parsed: Question = {
    number: num(row.number, `${path}.number`),
    stemEn: text(row.stemEn, `${path}.stemEn`),
    stemZh: optionalText(row.stemZh),
    answer: text(row.answer, `${path}.answer`),
    explanation: optionalText(row.explanation),
  };
  if (Array.isArray(row.alternates)) {
    const alts = row.alternates.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
    if (alts.length) parsed.alternates = alts;
  }
  if (row.options != null) {
    parsed.options = list(row.options, `${path}.options`).map((item, index) => parseOption(item, `${path}.options.${index}`));
  }
  if (row.locateParagraph != null) parsed.locateParagraph = text(row.locateParagraph, `${path}.locateParagraph`);
  if (row.locateQuote != null) parsed.locateQuote = text(row.locateQuote, `${path}.locateQuote`);
  return parsed;
}

function parseGroup(value: unknown, path: string): QuestionGroup {
  const row = record(value, path);
  const kind = text(row.kind, `${path}.kind`);
  if (!KINDS.has(kind as QuestionKind)) fail(`${path}.kind`);
  const parsed: QuestionGroup = {
    kind: kind as QuestionKind,
    reuse: row.reuse === true,
    questions: list(row.questions, `${path}.questions`).map((item, index) => parseQuestion(item, `${path}.questions.${index}`)),
  };
  if (row.wordLimit != null) parsed.wordLimit = num(row.wordLimit, `${path}.wordLimit`);
  if (row.options != null) {
    parsed.options = list(row.options, `${path}.options`).map((item, index) => parseOption(item, `${path}.options.${index}`));
  }
  return parsed;
}

function parseParagraph(value: unknown, path: string): Paragraph {
  const row = record(value, path);
  return {
    label: text(row.label, `${path}.label`),
    en: text(row.en, `${path}.en`),
    zh: optionalText(row.zh),
  };
}

function parseVocab(value: unknown, path: string): Vocab {
  const row = record(value, path);
  return {
    word: text(row.word, `${path}.word`),
    ipa: optionalText(row.ipa),
    pos: optionalText(row.pos),
    glossZh: optionalText(row.glossZh),
    otherSenses: optionalText(row.otherSenses),
    collocations: optionalText(row.collocations),
    usage: optionalText(row.usage),
    exampleEn: optionalText(row.exampleEn),
    exampleZh: optionalText(row.exampleZh),
  };
}

function parsePattern(value: unknown, path: string): Pattern {
  const row = record(value, path);
  return {
    structure: optionalText(row.structure),
    usage: optionalText(row.usage),
    quote: optionalText(row.quote),
  };
}

export function parsePassage(value: unknown, path = "passage"): Passage {
  const row = record(value, path);
  const difficulty = text(row.difficulty, `${path}.difficulty`);
  if (!DIFFICULTIES.has(difficulty as Difficulty)) fail(`${path}.difficulty`);
  const titleEn = text(row.titleEn, `${path}.titleEn`);
  return {
    id: text(row.id, `${path}.id`),
    date: text(row.date, `${path}.date`),
    titleEn,
    titleZh: optionalText(row.titleZh) || titleEn,
    suggestedMinutes: typeof row.suggestedMinutes === "number" ? row.suggestedMinutes : 20,
    difficulty: difficulty as Difficulty,
    paragraphs: list(row.paragraphs, `${path}.paragraphs`).map((item, index) => parseParagraph(item, `${path}.paragraphs.${index}`)),
    groups: list(row.groups, `${path}.groups`).map((item, index) => parseGroup(item, `${path}.groups.${index}`)),
    vocab: Array.isArray(row.vocab) ? row.vocab.map((item, index) => parseVocab(item, `${path}.vocab.${index}`)) : [],
    patterns: Array.isArray(row.patterns) ? row.patterns.map((item, index) => parsePattern(item, `${path}.patterns.${index}`)) : [],
  };
}

export function parsePassages(value: unknown): Passage[] {
  return list(value, "passages").map((item, index) => parsePassage(item, `passages.${index}`));
}
