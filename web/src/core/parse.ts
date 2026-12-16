import type {
  Accent,
  ActiveAttempt,
  AIProvider,
  AIProviderProfile,
  ApiMode,
  AttemptRecord,
  Difficulty,
  Doc,
  ErrorTag,
  HighlightColor,
  Option,
  Paragraph,
  Passage,
  PassageHighlight,
  PassageProgress,
  Pattern,
  Question,
  QuestionGroup,
  QuestionKind,
  ReasoningEffort,
  Settings,
  Vocab,
  VocabSrsState,
} from "../types/domain.ts";
import { normalize, wordCount } from "./grade.ts";

const DIFFICULTIES = new Set<Difficulty>(["passage-1", "passage-2", "passage-3"]);
const KINDS = new Set<QuestionKind>([
  "headings",
  "information",
  "features",
  "yes-no",
  "true-false",
  "choice",
  "completion",
]);
const ERROR_TAGS = new Set<ErrorTag>(["locate", "paraphrase", "vocab", "overinfer", "trap", "time"]);
const API_MODES = new Set<ApiMode>(["auto", "chat", "responses"]);
const REASONING_EFFORTS = new Set<ReasoningEffort>(["auto", "none", "low", "medium", "high"]);
const AI_PROVIDERS = new Set<AIProvider>(["gemini", "openai", "anthropic", "custom"]);

export function inferProviderFromBase(apiBase: string): AIProvider {
  const norm = apiBase.trim().replace(/\/+$/, "").replace(/\/(?:responses|chat\/completions|messages|models)$/i, "").toLowerCase();
  if (norm === "https://generativelanguage.googleapis.com/v1beta/openai") return "gemini";
  if (norm === "https://api.openai.com" || norm === "https://api.openai.com/v1") return "openai";
  if (norm === "https://api.anthropic.com" || norm === "https://api.anthropic.com/v1") return "anthropic";
  return "custom";
}

const STALE_BASES = new Set<string>();
const STALE_MODELS = new Set<string>();

export function defaultBotSettings() {
  return {
    enabled: true,
    pushTime: "09:00",
    timezone: "Asia/Shanghai",
    chatId: "",
  };
}

export function defaultSettings(): Settings {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
  return {
    apiBase: env.VITE_API_BASE || "https://www.packyapi.ai/v1",
    model: env.VITE_API_MODEL || "grok-4.7",
    apiKey: env.VITE_API_KEY || "",
    apiMode: "auto",
    reasoningEffort: "auto",
    fontSize: "md",
    showTimer: true,
    accent: "uk",
    bot: defaultBotSettings(),
  };
}

export function emptyDoc(): Doc {
  return {
    schemaVersion: 2,
    progress: {},
    highlights: {},
    vocabSrs: {},
    sessionSize: 10,
    settings: defaultSettings(),
    settingsUpdatedAt: 0,
    passages: [],
    deletedPassages: {},
  };
}

function fail(path: string): never {
  throw new Error(`invalid passage data at ${path}`);
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) fail(path);
  return value as Record<string, unknown>;
}

function text(value: unknown, path: string): string {
  if (typeof value !== "string") fail(path);
  return value;
}

function optionalText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function list(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) fail(path);
  return value;
}

function num(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) fail(path);
  return value;
}

function option(value: unknown, path: string): Option {
  const row = record(value, path);
  return { id: text(row.id, `${path}.id`), en: text(row.en, `${path}.en`), zh: optionalText(row.zh) };
}

function question(value: unknown, path: string): Question {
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
    parsed.options = list(row.options, `${path}.options`).map((item, index) => option(item, `${path}.options.${index}`));
  }
  if (row.locateParagraph != null) parsed.locateParagraph = text(row.locateParagraph, `${path}.locateParagraph`);
  if (row.locateQuote != null) parsed.locateQuote = text(row.locateQuote, `${path}.locateQuote`);
  return parsed;
}

function group(value: unknown, path: string): QuestionGroup {
  const row = record(value, path);
  const kind = text(row.kind, `${path}.kind`);
  if (!KINDS.has(kind as QuestionKind)) fail(`${path}.kind`);
  const parsed: QuestionGroup = {
    kind: kind as QuestionKind,
    reuse: row.reuse === true,
    questions: list(row.questions, `${path}.questions`).map((item, index) => question(item, `${path}.questions.${index}`)),
  };
  if (row.wordLimit != null) parsed.wordLimit = num(row.wordLimit, `${path}.wordLimit`);
  if (row.options != null) {
    parsed.options = list(row.options, `${path}.options`).map((item, index) => option(item, `${path}.options.${index}`));
  }
  return parsed;
}

function paragraph(value: unknown, path: string): Paragraph {
  const row = record(value, path);
  return {
    label: text(row.label, `${path}.label`),
    en: text(row.en, `${path}.en`),
    zh: optionalText(row.zh),
  };
}

function vocab(value: unknown, path: string): Vocab {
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

function pattern(value: unknown, path: string): Pattern {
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
  return {
    id: text(row.id, `${path}.id`),
    date: text(row.date, `${path}.date`),
    titleEn: text(row.titleEn, `${path}.titleEn`),
    titleZh: optionalText(row.titleZh) || text(row.titleEn, `${path}.titleEn`),
    suggestedMinutes: typeof row.suggestedMinutes === "number" ? row.suggestedMinutes : 20,
    difficulty: difficulty as Difficulty,
    paragraphs: list(row.paragraphs, `${path}.paragraphs`).map((item, index) => paragraph(item, `${path}.paragraphs.${index}`)),
    groups: list(row.groups, `${path}.groups`).map((item, index) => group(item, `${path}.groups.${index}`)),
    vocab: Array.isArray(row.vocab) ? row.vocab.map((item, index) => vocab(item, `${path}.vocab.${index}`)) : [],
    patterns: Array.isArray(row.patterns) ? row.patterns.map((item, index) => pattern(item, `${path}.patterns.${index}`)) : [],
  };
}

export function parsePassages(value: unknown): Passage[] {
  return list(value, "passages").map((item, index) => parsePassage(item, `passages.${index}`));
}

function normalizeModelGroup(g: QuestionGroup): QuestionGroup {
  const dropOptions = g.kind === "true-false" || g.kind === "yes-no" || g.kind === "completion";
  let effectiveLimit = g.wordLimit;
  if (g.kind === "completion" && effectiveLimit != null) {
    const maxPrimaryWords = g.questions.reduce((max, q) => Math.max(max, wordCount(q.answer)), 0);
    effectiveLimit = Math.max(effectiveLimit, maxPrimaryWords);
  }

  const questions = g.questions.map((q) => {
    const answerKey = normalize(q.answer);
    if (!q.alternates?.length) return q;
    const seen = new Set<string>([answerKey]);
    const filtered: string[] = [];
    for (const alt of q.alternates) {
      const trimmed = alt.trim();
      const key = normalize(trimmed);
      if (!trimmed || seen.has(key)) continue;
      if (g.kind === "completion" && effectiveLimit != null && wordCount(trimmed) > effectiveLimit) continue;
      seen.add(key);
      filtered.push(trimmed);
    }
    const { alternates: _dropped, ...rest } = q;
    return filtered.length > 0 ? { ...rest, alternates: filtered } : rest;
  });

  if (dropOptions) {
    const { options: _droppedOpts, ...restGroup } = g;
    return {
      ...restGroup,
      ...(effectiveLimit != null ? { wordLimit: effectiveLimit } : {}),
      questions,
    };
  }
  return {
    ...g,
    ...(effectiveLimit != null ? { wordLimit: effectiveLimit } : {}),
    questions,
  };
}

function firstString(row: Record<string, unknown>, keys: string[]): string | undefined {
  for (const k of keys) {
    const val = row[k];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return undefined;
}

function unwrapModelPassageObject(value: unknown): Record<string, unknown> {
  if (Array.isArray(value) && value.length > 0) {
    return unwrapModelPassageObject(value[0]);
  }
  const row = record(value, "model");
  for (const wrapperKey of ["passage", "data", "result", "output"]) {
    const inner = row[wrapperKey];
    if (typeof inner === "object" && inner !== null && !Array.isArray(inner) && ("paragraphs" in inner || "groups" in inner)) {
      return inner as Record<string, unknown>;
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

function normalizeModelParagraphs(raw: unknown): unknown[] {
  if (typeof raw === "object" && raw !== null && !Array.isArray(raw)) {
    return Object.entries(raw as Record<string, unknown>).map(([key, val], idx) => {
      const fallbackLabel = String.fromCharCode(65 + idx);
      if (typeof val === "string") {
        return { label: key.trim() || fallbackLabel, en: val, zh: "" };
      }
      if (typeof val === "object" && val !== null && !Array.isArray(val)) {
        const obj = val as Record<string, unknown>;
        return {
          label: firstString(obj, ["label", "id", "letter", "paragraph", "name"]) ?? (key.trim() || fallbackLabel),
          en: firstString(obj, ["en", "text", "content", "body", "english", "enText"]) ?? "",
          zh: firstString(obj, ["zh", "translation", "zhText", "chinese", "cn"]) ?? "",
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
    if (typeof item === "object" && item !== null && !Array.isArray(item)) {
      const row = item as Record<string, unknown>;
      const rawLabel = row.label ?? row.id ?? row.letter ?? row.paragraph ?? row.name ?? row.heading;
      let label = fallbackLabel;
      if (typeof rawLabel === "string" && rawLabel.trim()) {
        const trimmedLabel = rawLabel.trim();
        const m = trimmedLabel.match(/^(?:Paragraph\s+)?([A-Z])$/i);
        if (m?.[1]) {
          label = m[1].toUpperCase();
        } else if (/^\d+$/.test(trimmedLabel)) {
          const n = Number(trimmedLabel);
          label = n >= 1 && n <= 26 ? String.fromCharCode(64 + n) : trimmedLabel;
        } else {
          label = trimmedLabel;
        }
      } else if (typeof rawLabel === "number" && Number.isInteger(rawLabel) && rawLabel >= 1 && rawLabel <= 26) {
        label = String.fromCharCode(64 + rawLabel);
      }
      const en = firstString(row, ["en", "text", "content", "body", "english", "enText"]) ?? "";
      const zh = firstString(row, ["zh", "translation", "zhText", "chinese", "cn"]) ?? "";
      return { ...row, label, en, zh };
    }
    return item;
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
    if (typeof item === "string") {
      const m = item.match(/^\s*([A-Za-z0-9ivxIVX]+)[.:)\]]\s+(.+)$/);
      if (m?.[1] && m[2]) return { id: m[1], en: m[2].trim(), zh: "" };
      return { id: String.fromCharCode(65 + idx), en: item.trim(), zh: "" };
    }
    if (typeof item === "object" && item !== null && !Array.isArray(item)) {
      const r = item as Record<string, unknown>;
      const id =
        typeof r.id === "string" && r.id.trim()
          ? r.id.trim()
          : typeof r.id === "number"
            ? String(r.id)
            : firstString(r, ["label", "key", "letter"]) ?? String.fromCharCode(65 + idx);
      const en = firstString(r, ["en", "text", "label", "content"]) ?? id;
      const zh = firstString(r, ["zh", "translation", "chinese", "cn"]) ?? "";
      return { ...r, id, en, zh };
    }
    return item;
  });
}

function normalizeModelGroups(raw: unknown): unknown[] {
  if (!Array.isArray(raw)) return [];
  let seqNumber = 1;
  return raw.map((gItem) => {
    if (typeof gItem !== "object" || gItem === null || Array.isArray(gItem)) return gItem;
    const g = gItem as Record<string, unknown>;
    const rawLimit = g.wordLimit;
    const wordLimit =
      typeof rawLimit === "number" && Number.isFinite(rawLimit)
        ? rawLimit
        : typeof rawLimit === "string" && /^\d+$/.test(rawLimit.trim())
          ? Number(rawLimit.trim())
          : undefined;
    const rawReuse = g.reuse;
    const reuse = typeof rawReuse === "boolean" ? rawReuse : rawReuse === "true";

    const rawQuestions = Array.isArray(g.questions) ? g.questions : [];
    const questions = rawQuestions.map((qItem) => {
      if (typeof qItem !== "object" || qItem === null || Array.isArray(qItem)) return qItem;
      const q = qItem as Record<string, unknown>;
      const rawNum = q.number;
      let number = seqNumber;
      if (typeof rawNum === "number" && Number.isFinite(rawNum)) {
        number = rawNum;
      } else if (typeof rawNum === "string" && /^\d+$/.test(rawNum.trim())) {
        number = Number(rawNum.trim());
      }
      seqNumber = number + 1;

      const stemEn = firstString(q, ["stemEn", "stem", "question", "text", "prompt"]) ?? `Question ${number}`;
      const stemZh = firstString(q, ["stemZh", "translation", "zh", "stem_zh"]) ?? "";

      let answer = "";
      let extraAlts: string[] = [];
      if (typeof q.answer === "string") {
        answer = q.answer;
      } else if (typeof q.answer === "number" || typeof q.answer === "boolean") {
        answer = String(q.answer);
      } else if (Array.isArray(q.answer)) {
        const strs = q.answer.filter((x): x is string => typeof x === "string" && x.trim().length > 0);
        answer = strs[0] ?? "";
        extraAlts = strs.slice(1);
      }

      const altsRaw = q.alternates;
      const altsList = Array.isArray(altsRaw)
        ? altsRaw.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
        : typeof altsRaw === "string" && altsRaw.trim()
          ? [altsRaw.trim()]
          : [];
      const alternates = [...altsList, ...extraAlts];

      const locateParagraphRaw = q.locateParagraph ?? q.paragraph;
      let locateParagraph: string | undefined;
      if (typeof locateParagraphRaw === "string" && locateParagraphRaw.trim()) {
        const m = locateParagraphRaw.trim().match(/^(?:Paragraph\s+)?([A-Z])$/i);
        locateParagraph = m?.[1] ? m[1].toUpperCase() : locateParagraphRaw.trim();
      } else if (typeof locateParagraphRaw === "number" && locateParagraphRaw >= 1 && locateParagraphRaw <= 26) {
        locateParagraph = String.fromCharCode(64 + locateParagraphRaw);
      }

      const locateQuote =
        typeof q.locateQuote === "string" && q.locateQuote.trim() ? q.locateQuote : undefined;

      const nextQ: Record<string, unknown> = {
        ...q,
        number,
        stemEn,
        stemZh,
        answer,
        explanation: firstString(q, ["explanation", "analysis", "reason"]) ?? "",
      };
      if (alternates.length > 0) nextQ.alternates = alternates;
      else delete nextQ.alternates;
      if (q.options != null) nextQ.options = normalizeModelOptions(q.options);
      if (locateParagraph) nextQ.locateParagraph = locateParagraph;
      else delete nextQ.locateParagraph;
      if (locateQuote) nextQ.locateQuote = locateQuote;
      else delete nextQ.locateQuote;
      return nextQ;
    });

    const nextG: Record<string, unknown> = {
      ...g,
      kind: normalizeModelKind(g.kind),
      reuse,
      questions,
    };
    if (wordLimit != null) nextG.wordLimit = wordLimit;
    else delete nextG.wordLimit;
    if (g.options != null) nextG.options = normalizeModelOptions(g.options);
    return nextG;
  });
}

function normalizeModelVocab(raw: unknown): unknown[] {
  if (!Array.isArray(raw)) return [];
  const out: Record<string, unknown>[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) continue;
    const r = item as Record<string, unknown>;
    const word = firstString(r, ["word", "term", "vocab"]);
    if (!word) continue;
    out.push({
      ...r,
      word,
      ipa: optionalText(r.ipa),
      pos: optionalText(r.pos),
      glossZh: firstString(r, ["glossZh", "gloss", "meaning", "zh", "definition"]) ?? "",
      otherSenses: optionalText(r.otherSenses),
      collocations: optionalText(r.collocations),
      usage: optionalText(r.usage),
      exampleEn: optionalText(r.exampleEn),
      exampleZh: optionalText(r.exampleZh),
    });
  }
  return out;
}

function normalizeModelPatterns(raw: unknown): unknown[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item) => typeof item === "object" && item !== null && !Array.isArray(item));
}

export function parseModelPassage(value: unknown, id: string, date: string): Passage {
  const row = unwrapModelPassageObject(value);
  const titleEn = firstString(row, ["titleEn", "title", "title_en"]) ?? "Untitled Passage";
  const titleZh = firstString(row, ["titleZh", "title_zh", "zhTitle"]) ?? titleEn;
  const rawMinutes = row.suggestedMinutes;
  const suggestedMinutes =
    typeof rawMinutes === "number" && Number.isFinite(rawMinutes)
      ? rawMinutes
      : typeof rawMinutes === "string" && /^\d+$/.test(rawMinutes.trim())
        ? Number(rawMinutes.trim())
        : 20;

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
    groups: parsed.groups.map(normalizeModelGroup),
  };
}

function parseAnswers(value: unknown, path: string): Record<number, string> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const row = value as Record<string, unknown>;
  const out: Record<number, string> = {};
  for (const [key, item] of Object.entries(row)) {
    const qNum = Number(key);
    if (!Number.isInteger(qNum)) continue;
    if (typeof item === "string") out[qNum] = item;
    else fail(`${path}.${key}`);
  }
  return out;
}

export function parseAttempts(value: unknown): Record<string, Record<number, string>> {
  const row = record(value, "attempts");
  const out: Record<string, Record<number, string>> = {};
  for (const [id, item] of Object.entries(row)) out[id] = parseAnswers(item, `attempts.${id}`);
  return out;
}

function parseErrorTags(value: unknown): Record<number, ErrorTag> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const out: Record<number, ErrorTag> = {};
  for (const [key, item] of Object.entries(value)) {
    const qNum = Number(key);
    if (!Number.isInteger(qNum)) continue;
    if (typeof item === "string" && ERROR_TAGS.has(item as ErrorTag)) {
      out[qNum] = item as ErrorTag;
    }
  }
  return out;
}

function parseAttemptRecord(value: unknown, index: number): AttemptRecord | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (typeof row.correct !== "number" || typeof row.total !== "number") return null;
  return {
    id: typeof row.id === "string" && row.id ? row.id : `att-${index}`,
    completedAt: typeof row.completedAt === "string" && row.completedAt ? row.completedAt : new Date().toISOString(),
    answers: parseAnswers(row.answers, "answers"),
    elapsedSec: typeof row.elapsedSec === "number" && Number.isFinite(row.elapsedSec) ? row.elapsedSec : null,
    correct: row.correct,
    total: row.total,
    errorTags: parseErrorTags(row.errorTags),
  };
}

function parseActiveAttempt(value: unknown): ActiveAttempt | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const flags = Array.isArray(row.flags)
    ? row.flags.filter((f): f is number => typeof f === "number" && Number.isInteger(f))
    : [];
  return {
    answers: parseAnswers(row.answers, "active.answers"),
    flags,
    elapsedSec: typeof row.elapsedSec === "number" && Number.isFinite(row.elapsedSec) ? row.elapsedSec : 0,
    startedAt: typeof row.startedAt === "string" ? row.startedAt : new Date().toISOString(),
  };
}

function parsePassageProgress(id: string, value: unknown): PassageProgress | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;

  // v2 format
  if ("attempts" in row || "active" in row) {
    const attempts: AttemptRecord[] = [];
    if (Array.isArray(row.attempts)) {
      row.attempts.forEach((item, idx) => {
        const parsed = parseAttemptRecord(item, idx);
        if (parsed) attempts.push(parsed);
      });
    }
    const active = row.active ? parseActiveAttempt(row.active) : null;
    const activeClearedAt = typeof row.activeClearedAt === "string" && row.activeClearedAt ? row.activeClearedAt : undefined;
    return activeClearedAt ? { active, attempts, activeClearedAt } : { active, attempts };
  }

  // v1 legacy migration
  const status = row.status;
  if (status === "unread") return { active: null, attempts: [] };
  if (status === "in-progress") {
    return {
      active: {
        answers: parseAnswers(row.answers, `v1.${id}.answers`),
        flags: [],
        elapsedSec: typeof row.elapsedSec === "number" ? row.elapsedSec : 0,
        startedAt: new Date().toISOString(),
      },
      attempts: [],
    };
  }
  if (status === "completed" && typeof row.correct === "number" && typeof row.total === "number") {
    return {
      active: null,
      attempts: [
        {
          id: `migrated-${id}`,
          completedAt: /^\d{4}-\d{2}-\d{2}/.test(id) ? id.slice(0, 10) : new Date().toISOString(),
          answers: parseAnswers(row.answers, `v1.${id}.answers`),
          elapsedSec: typeof row.elapsedSec === "number" ? row.elapsedSec : null,
          correct: row.correct,
          total: row.total,
          errorTags: {},
        },
      ],
    };
  }
  return null;
}

function parseHighlights(value: unknown): Record<string, PassageHighlight[]> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const out: Record<string, PassageHighlight[]> = {};
  for (const [passageId, items] of Object.entries(value)) {
    if (!Array.isArray(items)) continue;
    const valid: PassageHighlight[] = [];
    for (const item of items) {
      if (typeof item !== "object" || item === null) continue;
      const r = item as Record<string, unknown>;
      if (
        typeof r.id === "string" &&
        typeof r.paragraphLabel === "string" &&
        typeof r.start === "number" &&
        typeof r.end === "number" &&
        r.end > r.start &&
        (r.color === "yellow" || r.color === "cyan")
      ) {
        valid.push({
          id: r.id,
          paragraphLabel: r.paragraphLabel,
          start: r.start,
          end: r.end,
          color: r.color as HighlightColor,
        });
      }
    }
    if (valid.length) out[passageId] = valid;
  }
  return out;
}

function parseVocabSrs(row: Record<string, unknown>): Record<string, VocabSrsState> {
  const out: Record<string, VocabSrsState> = {};
  if (typeof row.vocabSrs === "object" && row.vocabSrs !== null && !Array.isArray(row.vocabSrs)) {
    for (const [word, item] of Object.entries(row.vocabSrs)) {
      if (typeof item !== "object" || item === null) continue;
      const r = item as Record<string, unknown>;
      const level = r.level === 0 || r.level === 1 || r.level === 2 || r.level === 3 ? r.level : 0;
      out[word.toLowerCase()] = {
        level,
        correctStreak: typeof r.correctStreak === "number" ? r.correctStreak : 0,
        misses: typeof r.misses === "number" ? r.misses : 0,
        nextDueAt: typeof r.nextDueAt === "number" ? r.nextDueAt : 0,
        lastReviewedAt: typeof r.lastReviewedAt === "number" ? r.lastReviewedAt : 0,
        starred: r.starred === true,
      };
    }
    return out;
  }

  // v1 legacy misses migration
  if (typeof row.misses === "object" && row.misses !== null && !Array.isArray(row.misses)) {
    for (const [word, misses] of Object.entries(row.misses)) {
      if (typeof misses === "number" && Number.isFinite(misses) && misses > 0) {
        out[word.toLowerCase()] = {
          level: 0,
          correctStreak: 0,
          misses,
          nextDueAt: 0,
          lastReviewedAt: 0,
          starred: false,
        };
      }
    }
  }
  return out;
}

function kept(stored: string, stale: Set<string>, fallback: string): string {
  const value = stored.replace(/\/$/, "");
  if (!value || stale.has(value)) return fallback;
  return stored;
}

export function parseDoc(value: unknown): Doc {
  const empty = emptyDoc();

  // Support importing a raw Passage[] JSON array directly
  if (Array.isArray(value)) {
    const passages: Passage[] = [];
    const seen = new Set<string>();
    for (const item of value) {
      try {
        const p = parsePassage(item);
        if (!seen.has(p.id)) {
          seen.add(p.id);
          passages.push(p);
        }
      } catch {
        continue;
      }
    }
    return { ...empty, passages };
  }

  if (typeof value !== "object" || value === null) return empty;
  const row = value as Record<string, unknown>;

  const progress: Record<string, PassageProgress> = {};
  if (typeof row.progress === "object" && row.progress !== null && !Array.isArray(row.progress)) {
    for (const [id, item] of Object.entries(row.progress)) {
      try {
        const parsed = parsePassageProgress(id, item);
        if (parsed) progress[id] = parsed;
      } catch {
        continue;
      }
    }
  }

  // Merge new `passages` and legacy `generated` arrays, deduplicated by id
  const passages: Passage[] = [];
  const seenPassageIds = new Set<string>();
  for (const listCandidate of [row.passages, row.generated]) {
    if (!Array.isArray(listCandidate)) continue;
    for (const item of listCandidate) {
      try {
        const p = parsePassage(item);
        if (!seenPassageIds.has(p.id)) {
          seenPassageIds.add(p.id);
          passages.push(p);
        }
      } catch {
        continue;
      }
    }
  }

  const sRow = typeof row.settings === "object" && row.settings !== null ? (row.settings as Record<string, unknown>) : {};
  const fontSize = sRow.fontSize === "sm" || sRow.fontSize === "md" || sRow.fontSize === "lg" ? sRow.fontSize : empty.settings.fontSize;
  const apiMode = typeof sRow.apiMode === "string" && API_MODES.has(sRow.apiMode as ApiMode) ? (sRow.apiMode as ApiMode) : empty.settings.apiMode;
  const reasoningEffort =
    typeof sRow.reasoningEffort === "string" && REASONING_EFFORTS.has(sRow.reasoningEffort as ReasoningEffort)
      ? (sRow.reasoningEffort as ReasoningEffort)
      : empty.settings.reasoningEffort;
  const accent: Accent = sRow.accent === "us" ? "us" : empty.settings.accent;

  const bRow = typeof sRow.bot === "object" && sRow.bot !== null ? (sRow.bot as Record<string, unknown>) : {};
  const rawTime = typeof bRow.pushTime === "string" && /^\d{2}:\d{2}$/.test(bRow.pushTime) ? bRow.pushTime : empty.settings.bot.pushTime;

  const deletedPassages: Record<string, number> = {};
  if (typeof row.deletedPassages === "object" && row.deletedPassages !== null && !Array.isArray(row.deletedPassages)) {
    for (const [id, ts] of Object.entries(row.deletedPassages)) {
      if (typeof ts === "number" && Number.isFinite(ts) && ts > 0) {
        deletedPassages[id] = ts;
      }
    }
  }

  const explicitProvider =
    typeof sRow.aiProvider === "string" && AI_PROVIDERS.has(sRow.aiProvider as AIProvider)
      ? (sRow.aiProvider as AIProvider)
      : undefined;
  const apiBase = explicitProvider && typeof sRow.apiBase === "string"
    ? sRow.apiBase
    : kept(typeof sRow.apiBase === "string" ? sRow.apiBase : "", STALE_BASES, empty.settings.apiBase);
  const model = explicitProvider && typeof sRow.model === "string"
    ? sRow.model
    : kept(typeof sRow.model === "string" ? sRow.model : "", STALE_MODELS, empty.settings.model);
  const apiKey = typeof sRow.apiKey === "string" && (explicitProvider || sRow.apiKey)
    ? sRow.apiKey : empty.settings.apiKey;
  const aiProvider = explicitProvider ?? inferProviderFromBase(apiBase);

  const providerProfiles: Partial<Record<AIProvider, AIProviderProfile>> = {};
  if (typeof sRow.providerProfiles === "object" && sRow.providerProfiles !== null && !Array.isArray(sRow.providerProfiles)) {
    const pMap = sRow.providerProfiles as Record<string, unknown>;
    for (const key of AI_PROVIDERS) {
      const entry = pMap[key];
      if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
      const eRow = entry as Record<string, unknown>;
      const eMode =
        typeof eRow.apiMode === "string" && API_MODES.has(eRow.apiMode as ApiMode)
          ? (eRow.apiMode as ApiMode)
          : "auto";
      const eEffort =
        typeof eRow.reasoningEffort === "string" && REASONING_EFFORTS.has(eRow.reasoningEffort as ReasoningEffort)
          ? (eRow.reasoningEffort as ReasoningEffort)
          : "auto";
      providerProfiles[key] = {
        apiBase: typeof eRow.apiBase === "string" ? eRow.apiBase : "",
        model: typeof eRow.model === "string" ? eRow.model : "",
        apiKey: typeof eRow.apiKey === "string" ? eRow.apiKey : "",
        apiMode: eMode,
        reasoningEffort: eEffort,
      };
    }
  }
  if (!providerProfiles[aiProvider]) {
    providerProfiles[aiProvider] = {
      apiBase,
      model,
      apiKey,
      apiMode,
      reasoningEffort,
    };
  }

  return {
    schemaVersion: 2,
    progress,
    highlights: parseHighlights(row.highlights),
    vocabSrs: parseVocabSrs(row),
    sessionSize: typeof row.sessionSize === "number" && row.sessionSize >= 1 ? Math.floor(row.sessionSize) : empty.sessionSize,
    settings: {
      apiBase,
      model,
      apiKey,
      apiMode,
      reasoningEffort,
      aiProvider,
      providerProfiles,
      fontSize,
      showTimer: typeof sRow.showTimer === "boolean" ? sRow.showTimer : empty.settings.showTimer,
      accent,
      bot: {
        enabled: typeof bRow.enabled === "boolean" ? bRow.enabled : empty.settings.bot.enabled,
        pushTime: rawTime,
        timezone: typeof bRow.timezone === "string" && bRow.timezone ? bRow.timezone : empty.settings.bot.timezone,
        chatId: typeof bRow.chatId === "string" ? bRow.chatId : empty.settings.bot.chatId,
      },
    },
    settingsUpdatedAt: typeof row.settingsUpdatedAt === "number" && Number.isFinite(row.settingsUpdatedAt) ? row.settingsUpdatedAt : 0,
    passages,
    deletedPassages,
  };
}
