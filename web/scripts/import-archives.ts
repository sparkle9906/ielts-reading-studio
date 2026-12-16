import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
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
} from "../src/types/domain.ts";
import { grade, wordCount } from "../src/core/grade.ts";

const HAN = /\p{Script=Han}/u;
const QUESTION_LINE = /^(?:\*\*)?(\d{1,2})\.(?:\*\*)?\s*(.*)$/;
const ID_SRC = "not given|yes|no|true|false|x|ix|viii|vii|vi|v|iv|iii|ii|i|[A-H]";
const OPTION_LINE = new RegExp(
  `^[-*]\\s+(?:\\*\\*)?(${ID_SRC})(?:\\*\\*)?(?:[.)]\\s*|\\s*[：:]\\s*|\\s+)(.*)$`,
  "i",
);

const DIFFICULTY: Record<string, Difficulty> = {
  "2026-11-19": "passage-1",
  "2026-11-20": "passage-2",
  "2026-11-20b": "passage-3",
  "2026-11-20c": "passage-2",
  "2026-11-21": "passage-3",
  "2026-11-21b": "passage-2",
  "2026-11-22": "passage-2",
  "2026-11-23": "passage-2",
  "2026-11-24": "passage-3",
  "2026-11-25": "passage-3",
  "2026-11-26-kpop": "passage-3",
  "2026-11-26-calculus": "passage-2",
  "2026-11-27": "passage-3",
};

type DraftQ = { number: number; stemEn: string; stemZh: string; options: Option[] };
type DraftGroup = {
  kind: QuestionKind;
  reuse: boolean;
  wordLimit?: number;
  options: Option[];
  questions: DraftQ[];
};
type KeyBlock = { raw: string; block: string };
type SumWord = {
  ipa: string;
  glossZh: string;
  otherSenses: string;
  collocations: string;
  usage: string;
  exampleEn: string;
  exampleZh: string;
};
type SumSection = {
  title: string;
  date: string;
  words: Map<string, SumWord>;
  patterns: Pattern[];
};

const here = path.dirname(fileURLToPath(import.meta.url));
const archivesDir = path.resolve(here, "../../achives");
const outDir = path.resolve(here, "../src/data");

function clean(value: string): string {
  return value
    .replace(/\*\*/g, "")
    .replace(/\*/g, "")
    .replace(/`/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\s*\n\s*/g, " ")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function optionId(raw: string): string {
  const text = raw.trim();
  if (/^not given$/i.test(text)) return "NOT GIVEN";
  if (/^(yes|no|true|false)$/i.test(text)) return text.toUpperCase();
  if (/^(x|ix|viii|vii|vi|v|iv|iii|ii|i)$/i.test(text)) return text.toLowerCase();
  if (/^[a-h]$/i.test(text)) return text.toUpperCase();
  return text;
}

function toOption(idRaw: string, rest: string): Option {
  const id = optionId(idRaw);
  const text = clean(rest);
  const paren = text.match(/^(.*?)（([^）]*\p{Script=Han}[^）]*)）\s*$/u);
  if (paren) return { id, en: paren[1].trim() || id, zh: paren[2].trim() };
  if (text && HAN.test(text) && !/[A-Za-z]{3}/.test(text)) return { id, en: id, zh: text };
  return { id, en: text || id, zh: "" };
}

function dedupeOptions(options: Option[]): Option[] {
  const seen = new Set<string>();
  const out: Option[] = [];
  for (const option of options) {
    if (seen.has(option.id)) continue;
    seen.add(option.id);
    out.push(option);
  }
  return out;
}

function detectKind(section: string): QuestionKind {
  if (/Matching Headings|List of Headings|标题列表|最合适的标题/i.test(section)) return "headings";
  if (/Which paragraph contains|contains the following information|出现在哪一段/i.test(section)) return "information";
  if (/List of People|List of Ice|人物或机构|correct person|correct archive|list of people/i.test(section)) return "features";
  if (/YES\s*\/\s*NO|符合作者的观点|作者的观点|claims of the writer/i.test(section)) return "yes-no";
  if (/TRUE\s*\/\s*FALSE|与文章信息|文章信息是否|agree with the information|information given/i.test(section)) return "true-false";
  if (/Multiple Choice|选择正确的字母|A、B、C 或 D|Choose the correct letter|A,\s*B,\s*C\s*or\s*D/i.test(section)) return "choice";
  if (/Complete the|ONE WORD|NO MORE THAN|填空|完成摘要|完成句子|完成下面|回答下列问题/i.test(section)) return "completion";
  throw new Error(`unknown question kind:\n${section.slice(0, 240)}`);
}

function detectLimit(section: string): number | undefined {
  if (/ONE WORD ONLY|只填一个词|仅一个单词/i.test(section)) return 1;
  if (/NO MORE THAN TWO WORDS|不超过两个词/i.test(section)) return 2;
  return undefined;
}

function inlineBlanks(section: string, taken: Set<number>): { number: number; stemEn: string }[] {
  const out: { number: number; stemEn: string }[] = [];
  for (const raw of section.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (HAN.test(line) && !/[A-Za-z]{4}/.test(line)) continue;
    for (const match of line.matchAll(/\*\*(\d{1,2})\*\*|\((\d{1,2})\)\s*_{2,}/g)) {
      const number = Number(match[1] || match[2]);
      if (taken.has(number)) continue;
      taken.add(number);
      const at = match.index ?? 0;
      const before = line.lastIndexOf(". ", at);
      const after = line.indexOf(". ", at + match[0].length);
      const from = before >= 0 ? before + 2 : 0;
      const to = after >= 0 ? after + 1 : line.length;
      out.push({ number, stemEn: clean(line.slice(from, to)) });
    }
  }
  return out;
}

function parseSection(section: string): DraftGroup {
  const kind = detectKind(section);
  const reuse = /more than once|不止一次/i.test(section);
  const wordLimit = kind === "completion" ? detectLimit(section) : undefined;
  const questions: DraftQ[] = [];
  const groupOptions: Option[] = [];
  const taken = new Set<number>();
  let current: DraftQ | null = null;

  for (const rawLine of section.split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#") || line.startsWith("<") || line === "---") continue;
    const question = line.match(QUESTION_LINE);
    if (question && !/\*\*\d{1,2}\*\*/.test(line)) {
      current = { number: Number(question[1]), stemEn: clean(question[2] ?? ""), stemZh: "", options: [] };
      questions.push(current);
      taken.add(current.number);
      continue;
    }
    const option = line.match(OPTION_LINE);
    if (option) {
      const parsed = toOption(option[1], option[2]);
      if (kind === "choice" && current) current.options.push(parsed);
      else groupOptions.push(parsed);
    }
  }

  if (kind === "completion") {
    for (const item of inlineBlanks(section, taken)) {
      questions.push({ number: item.number, stemEn: item.stemEn, stemZh: "", options: [] });
    }
  }
  questions.sort((a, b) => a.number - b.number);

  if (kind === "yes-no" && groupOptions.length === 0) {
    groupOptions.push(
      { id: "YES", en: "YES", zh: "" },
      { id: "NO", en: "NO", zh: "" },
      { id: "NOT GIVEN", en: "NOT GIVEN", zh: "" },
    );
  }
  if (kind === "true-false" && groupOptions.length === 0) {
    groupOptions.push(
      { id: "TRUE", en: "TRUE", zh: "" },
      { id: "FALSE", en: "FALSE", zh: "" },
      { id: "NOT GIVEN", en: "NOT GIVEN", zh: "" },
    );
  }

  return { kind, reuse, wordLimit, options: dedupeOptions(groupOptions), questions };
}

function applyBilingual(group: DraftGroup, section: string) {
  const lines = section.split("\n");
  let current = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    const question = line.match(QUESTION_LINE);
    if (question && !/\*\*\d{1,2}\*\*/.test(line)) {
      current = Number(question[1]);
      const target = group.questions.find((item) => item.number === current);
      const next = lines[i + 1]?.trim() ?? "";
      if (target && !target.stemZh && HAN.test(next) && !QUESTION_LINE.test(next) && !OPTION_LINE.test(next)) {
        target.stemZh = clean(next);
      }
      continue;
    }
    const option = line.match(OPTION_LINE);
    if (!option) continue;
    const parsed = toOption(option[1], option[2]);
    const next = lines[i + 1]?.trim() ?? "";
    const zh = parsed.zh || (HAN.test(next) && !QUESTION_LINE.test(next) && !OPTION_LINE.test(next) ? clean(next) : "");
    if (!zh) continue;
    const bucket = group.kind === "choice"
      ? group.questions.find((item) => item.number === current)?.options
      : group.options;
    const found = bucket?.find((item) => item.id === parsed.id);
    if (found && !found.zh) found.zh = zh;
  }

  for (const raw of section.split("\n")) {
    if (!HAN.test(raw) || !/\*\*\d{1,2}\*\*/.test(raw)) continue;
    const pieces = (raw.match(/\*\*\d{1,2}\*\*/g)?.length ?? 0) > 1 ? raw.split(/(?<=。)/) : [raw];
    for (const piece of pieces) {
      const match = piece.match(/\*\*(\d{1,2})\*\*/);
      if (!match) continue;
      const target = group.questions.find((item) => item.number === Number(match[1]));
      if (target && !target.stemZh) target.stemZh = clean(piece);
    }
  }
}

function sectionAfter(md: string, heading: RegExp): string {
  const match = heading.exec(md);
  if (!match || match.index == null) return "";
  const rest = md.slice(match.index + match[0].length);
  const end = rest.search(/^## /m);
  return end < 0 ? rest : rest.slice(0, end);
}

function splitQuestionSections(exam: string): string[] {
  return exam.split(/^(?=#{2,3} Questions?\b)/m).filter((part) => /^#{2,3} Questions?\b/m.test(part));
}

function paragraphFrom(label: string, chunk: string): Paragraph {
  const en: string[] = [];
  const zh: string[] = [];
  for (const raw of chunk.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith(">")) {
      en.push(line.replace(/^>\s?/, ""));
      continue;
    }
    if (HAN.test(line)) zh.push(clean(line));
    else if (en.length === 0) en.push(line);
  }
  return { label, en: clean(en.join(" ")), zh: zh.join("") };
}

function parseParagraphs(lecture: string): Paragraph[] {
  const body = sectionAfter(lecture, /^## [^\n]*原文与逐段翻译[^\n]*\n/m);
  if (!body) return [];
  const marks = [...body.matchAll(/^### Paragraph ([A-G])[^\n]*\n/gm)];
  const out: Paragraph[] = [];
  for (let i = 0; i < marks.length; i += 1) {
    const start = (marks[i].index ?? 0) + marks[i][0].length;
    const end = i + 1 < marks.length ? (marks[i + 1].index ?? body.length) : body.length;
    let chunk = body.slice(start, end);
    const stop = chunk.search(/^### /m);
    if (stop >= 0) chunk = chunk.slice(0, stop);
    out.push(paragraphFrom(marks[i][1], chunk));
  }
  return out;
}

function paragraphsFromExam(exam: string): Paragraph[] {
  const marks = [...exam.matchAll(/^\*\*([A-G])\*\*\.?\s*(.*)$/gm)];
  const out: Paragraph[] = [];
  for (let i = 0; i < marks.length; i += 1) {
    const start = (marks[i].index ?? 0) + marks[i][0].length;
    const next = marks[i + 1]?.index ?? exam.length;
    const heading = exam.slice(start, next).search(/^## /m);
    const rest = exam.slice(start, heading >= 0 ? start + heading : next);
    const en = clean([marks[i][2], rest].filter(Boolean).join(" "));
    if (en) out.push({ label: marks[i][1], en, zh: "" });
  }
  return out;
}

function glossParts(cell: string): { glossZh: string; otherSenses: string } {
  const bolds = [...cell.matchAll(/\*\*([^*]+)\*\*/g)].map((match) => match[1].trim()).filter((part) => HAN.test(part));
  let other = cell;
  for (const bold of bolds) other = other.replace(`**${bold}**`, "");
  const otherSenses = clean(other).replace(/^[；;，,\s]+|[；;，,\s]+$/g, "");
  if (bolds.length) return { glossZh: bolds.join("；"), otherSenses };
  const plain = clean(cell);
  const first = plain.split(/[；;]/)[0]?.trim() ?? plain;
  return { glossZh: first, otherSenses: plain.slice(first.length).replace(/^[；;，,\s]+/, "") };
}

function parseVocabTable(lecture: string): Vocab[] {
  let body = sectionAfter(lecture, /^## [^\n]*重点词汇[^\n]*\n/m);
  const cut = body.search(/^\*\*值得背下来的句型\*\*/m);
  if (cut >= 0) body = body.slice(0, cut);
  const out: Vocab[] = [];
  const seen = new Set<string>();
  for (const raw of body.split("\n")) {
    if (!raw.trim().startsWith("|")) continue;
    const cells = raw.split("|").slice(1, -1).map((cell) => cell.trim());
    if (cells.length < 4) continue;
    if (cells[0].includes("词汇") || /^:?-+:?$/.test(cells[0].replace(/\s/g, ""))) continue;
    const ipas = [...cells[0].matchAll(/\/[^/\n]+\//g)].map((match) => match[0]);
    const word = clean(cells[0].replace(/\/[^/\n]+\//g, " ")).replace(/[（(].*$/, "").trim();
    if (!word || seen.has(word.toLowerCase())) continue;
    seen.add(word.toLowerCase());
    const gloss = glossParts(cells[2] ?? "");
    out.push({
      word,
      ipa: ipas.join("；"),
      pos: clean(cells[1] ?? ""),
      glossZh: gloss.glossZh,
      otherSenses: gloss.otherSenses,
      collocations: clean(cells[cells.length - 1] ?? ""),
      usage: "",
      exampleEn: "",
      exampleZh: "",
    });
  }
  return out;
}

function parsePatterns(lecture: string): Pattern[] {
  const body = sectionAfter(lecture, /^## [^\n]*重点词汇[^\n]*\n/m);
  const start = body.search(/^\*\*值得背下来的句型\*\*/m);
  if (start < 0) return [];
  const out: Pattern[] = [];
  for (const raw of body.slice(start).split("\n")) {
    const match = raw.match(/^[-*]\s+\*\*(.+?)\*\*\s*[：:]\s*(.+)$/);
    if (!match) continue;
    out.push({ structure: clean(match[1]), usage: clean(match[2]), quote: "" });
  }
  return out;
}

function parseAttempt(md: string): Record<number, string> {
  const line = md.match(/^你的作答：[^\n]+/m)?.[0] ?? "";
  const out: Record<number, string> = {};
  for (const part of line.replace(/^你的作答：/, "").split(/[，,]/)) {
    const match = part.trim().match(/^(\d+)\s+(.+)$/);
    if (!match) continue;
    const answer = match[2].trim();
    if (!answer || answer === "未作答") continue;
    out[Number(match[1])] = answer;
  }
  return out;
}

function parseKeys(lecture: string): Map<number, KeyBlock> {
  const body = sectionAfter(lecture, /^## [^\n]*逐题解析[^\n]*\n/m);
  const parts = body.split(/^(?=\*\*\d{1,2}\.\s+)/m);
  const out = new Map<number, KeyBlock>();
  for (const part of parts) {
    const match = part.match(/^\*\*(\d{1,2})\.\s+(.+?)\*\*/);
    if (!match) continue;
    out.set(Number(match[1]), { raw: match[2], block: part });
  }
  return out;
}

function cleanKeyAnswer(raw: string, kind: QuestionKind): { answer: string; voided: boolean; alternates?: string[] } {
  let text = raw.replace(/✅|❌|⚠️/gu, "").trim();
  text = text.replace(/（[\s\S]*$/, "").replace(/\([\s\S]*$/, "").trim();
  if (!text || /作废/.test(raw)) return { answer: "", voided: true };
  if (kind === "headings") {
    const match = text.match(/^(x|ix|viii|vii|vi|v|iv|iii|ii|i)\b/i);
    return { answer: match ? match[1].toLowerCase() : text, voided: false };
  }
  if (kind === "choice" || kind === "information" || kind === "features") {
    const match = text.match(/^([A-H])\b/i);
    return { answer: match ? match[1].toUpperCase() : text, voided: false };
  }
  if (kind === "yes-no") {
    const match = text.match(/^(NOT GIVEN|YES|NO)\b/i);
    return { answer: match ? match[1].toUpperCase() : text, voided: false };
  }
  if (kind === "true-false") {
    const match = text.match(/^(NOT GIVEN|TRUE|FALSE)\b/i);
    return { answer: match ? match[1].toUpperCase() : text, voided: false };
  }
  const parts = text.split(/\s*[/／]\s*/).map((part) => part.trim()).filter(Boolean);
  const alternates = parts.slice(1).filter((part, idx, arr) => part.toLowerCase() !== (parts[0] ?? "").toLowerCase() && arr.indexOf(part) === idx);
  return { answer: parts[0] ?? text, voided: false, alternates: alternates.length ? alternates : undefined };
}

function isEnglishQuote(text: string): boolean {
  return /[A-Za-z]{3}/.test(text) && !HAN.test(text);
}

function locateOf(block: string): { locateParagraph?: string; locateQuote?: string } {
  const at = block.search(/定位/);
  const window = at >= 0 ? block.slice(at, at + 600) : "";
  const paragraph = window.match(/([A-G])\s*段/);

  const locateLines = block.split("\n").filter((line) => /定位/.test(line));
  const lineQuotes: string[] = [];
  for (const line of locateLines) {
    for (const match of line.matchAll(/["“]([^"\n“”]+)["”]/g)) {
      const candidate = clean(match[1]);
      if (isEnglishQuote(candidate)) lineQuotes.push(candidate);
    }
  }

  const blockQuotes = [...block.matchAll(/^[ \t]*>\s?(.+)$/gm)]
    .map((match) => clean(match[1]))
    .filter((candidate) => isEnglishQuote(candidate));

  const locateQuote = blockQuotes.length
    ? blockQuotes.join(" ")
    : lineQuotes.length
      ? lineQuotes.join(" ... ")
      : "";

  return {
    locateParagraph: paragraph?.[1],
    locateQuote: locateQuote || undefined,
  };
}

function explanationOf(block: string, locateQuote?: string): string {
  const bullets: string[] = [];
  for (const raw of block.split("\n").slice(1)) {
    const line = raw.trim();
    if (!line.startsWith("-") && !line.startsWith("*")) continue;
    const text = clean(line.replace(/^[-*]\s+/, ""));
    if (!text || /^(题干|你的答案|正确答案)(：|:)/.test(text)) continue;
    bullets.push(text);
  }
  const body = bullets.filter((text) => !(locateQuote && /^定位/.test(text)));
  const chosen = body.length ? body : bullets;
  return chosen
    .map((text) => text.replace(/^(同义替换|说明|解析|为什么不是|干扰项|干扰|逻辑|技巧|定位句|定位说明|定位)(（[^）]*）)?(：|:)\s*/, ""))
    .filter(Boolean)
    .join("\n");
}

function stemZhFromKey(block: string): string {
  const lines = block.split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const text = lines[i].replace(/^[-*]\s+/, "").replace(/\*\*/g, "").trim();
    if (!/^题干(：|:)/.test(text)) continue;
    const same = text.match(/（([^）]*\p{Script=Han}[^）]*)）/u);
    if (same) return clean(same[1]);
    const next = lines[i + 1]?.trim() ?? "";
    const paren = next.match(/^（([^）]+)）/);
    if (paren && HAN.test(paren[1])) return clean(paren[1]);
  }
  return "";
}

function topicFromName(file: string): string {
  const base = file.replace(/\.md$/, "");
  return base.match(/雅思阅读-(.+?)(?:-考题\+精讲)?$/)?.[1] ?? "";
}

function titles(exam: string, file: string): { titleEn: string; titleZh: string } {
  const headings = [...exam.matchAll(/^# (.+)$/gm)].map((match) => match[1].trim());
  let titleZh = topicFromName(file);
  let titleEn = "";
  for (const heading of headings) {
    if (heading.startsWith("雅思")) {
      const after = heading.split("：")[1]?.trim() ?? "";
      if (after && HAN.test(after)) titleZh = after.replace(/（[^）]*）/g, "").trim() || titleZh;
      const paren = heading.match(/（([^）]*\p{Script=Han}[^）]*)）/u);
      if (paren && !after) titleZh = paren[1].trim();
      if (after && !HAN.test(after)) titleEn = after;
      continue;
    }
    if (/[A-Za-z]/.test(heading)) titleEn = heading;
  }
  if (!titleEn) {
    const bold = exam.match(/\*\*([^*A-G][^*]{10,})\*\*/);
    titleEn = bold?.[1].trim() ?? "";
  }
  return { titleEn, titleZh };
}

function baseId(file: string): string {
  const match = file.match(/^(\d{4}-\d{2}-\d{2}[a-z]?)/);
  if (!match) throw new Error(`no date in ${file}`);
  return match[1];
}

function passageId(file: string, duplicated: Set<string>): string {
  const base = baseId(file);
  if (!duplicated.has(base)) return base;
  if (/kpop/i.test(file)) return `${base}-kpop`;
  if (file.includes("牙结石")) return `${base}-calculus`;
  throw new Error(`duplicate passage id in ${file}`);
}

function dateOf(id: string): string {
  const match = id.match(/^(\d{4}-\d{2}-\d{2})/);
  if (!match) throw new Error(id);
  return match[1];
}

function normTitle(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function field(body: string, label: string): string {
  return body.match(new RegExp(`\\*\\*${label}[：:]\\*\\*\\s*([^\\n]+)`))?.[1]?.trim() ?? "";
}

function parseSummary(md: string): SumSection[] {
  return md.split(/^(?=## \d+\.\s)/m).slice(1).map((part) => {
    const heading = part.split("\n")[0] ?? "";
    const title = heading.match(/^## \d+\.\s+(.+?)（/)?.[1]?.trim() ?? "";
    const date = heading.match(/｜(\d{4}-\d{2}-\d{2})/)?.[1] ?? "";
    const words = new Map<string, SumWord>();
    const wordBody = part.split(/^### 句型\s*$/m)[0] ?? "";
    for (const chunk of wordBody.split(/^#### /m).slice(1)) {
      const head = chunk.split("\n")[0] ?? "";
      const word = clean(head.split("/")[0] ?? "");
      if (!word) continue;
      const ipas = [...head.matchAll(/\/[^/\n]+\//g)].map((match) => match[0]);
      const gloss = glossParts(field(chunk, "释义"));
      const exampleBlock = chunk.split(/\*\*例句[：:]\*\*/)[1] ?? "";
      const exampleLines = exampleBlock.split("\n").map((line) => line.trim()).filter(Boolean);
      const exampleIndex = exampleLines.findIndex((line) => /^1[.)]/.test(line));
      const exampleEn = exampleIndex >= 0 ? clean(exampleLines[exampleIndex].replace(/^1[.)]\s*/, "")) : "";
      const exampleZhLine = exampleLines[exampleIndex + 1] ?? "";
      words.set(word.toLowerCase(), {
        ipa: ipas.join("；"),
        glossZh: gloss.glossZh,
        otherSenses: gloss.otherSenses,
        collocations: clean(field(chunk, "搭配")),
        usage: clean(field(chunk, "用法")),
        exampleEn,
        exampleZh: HAN.test(exampleZhLine) ? clean(exampleZhLine) : "",
      });
    }
    const patternBody = part.split(/^### 句型\s*$/m)[1] ?? "";
    const patterns: Pattern[] = [];
    for (const chunk of patternBody.split(/^#### /m).slice(1)) {
      const structure = clean((chunk.split("\n")[0] ?? "").replace(/\*\*/g, ""));
      const usage = clean(field(chunk, "用法说明"));
      const quoteBody = (chunk.split(/\*\*例句/)[0] ?? chunk);
      const quote = [...quoteBody.matchAll(/^>\s?(.+)$/gm)].map((match) => clean(match[1])).join(" ");
      if (structure) patterns.push({ structure, usage, quote });
    }
    return { title, date, words, patterns };
  });
}

function matchSummary(titleEn: string, date: string, sections: SumSection[]): SumSection | undefined {
  const title = normTitle(titleEn);
  const hits = sections.filter((section) => {
    const name = normTitle(section.title);
    return title.startsWith(name) || name.startsWith(title);
  });
  return hits.find((section) => section.date === date) ?? hits[0];
}

function enrichVocab(vocab: Vocab[], section?: SumSection): Vocab[] {
  if (!section) return vocab;
  return vocab.map((entry) => {
    const extra = section.words.get(entry.word.toLowerCase());
    if (!extra) return entry;
    return {
      ...entry,
      ipa: entry.ipa || extra.ipa,
      glossZh: entry.glossZh || extra.glossZh,
      otherSenses: entry.otherSenses || extra.otherSenses,
      collocations: entry.collocations || extra.collocations,
      usage: entry.usage || extra.usage,
      exampleEn: entry.exampleEn || extra.exampleEn,
      exampleZh: entry.exampleZh || extra.exampleZh,
    };
  });
}

function enrichPatterns(patterns: Pattern[], paragraphs: Paragraph[], section?: SumSection): Pattern[] {
  return patterns.map((pattern) => {
    const extra = section?.patterns.find((item) => {
      const left = normTitle(item.structure);
      const right = normTitle(pattern.structure);
      return left === right || left.startsWith(right) || right.startsWith(left);
    });
    let quote = pattern.quote || extra?.quote || "";
    if (!quote) {
      const token = pattern.structure
        .replace(/\b[A-Z]\b/g, " ")
        .split(/[^A-Za-z']+/)
        .filter((word) => word.length >= 5)
        .sort((a, b) => b.length - a.length)[0]
        ?.toLowerCase();
      if (token) {
        for (const paragraph of paragraphs) {
          const sentence = paragraph.en.split(/(?<=[.?!])\s+/).find((item) => item.toLowerCase().includes(token));
          if (sentence) {
            quote = sentence;
            break;
          }
        }
      }
    }
    return { structure: pattern.structure, usage: pattern.usage || extra?.usage || "", quote };
  });
}

function finishGroups(
  groups: DraftGroup[],
  keys: Map<number, KeyBlock>,
  paragraphs: Paragraph[],
  id: string,
  notes: string[],
): QuestionGroup[] {
  const kindOf = new Map<number, QuestionKind>();
  for (const group of groups) for (const question of group.questions) kindOf.set(question.number, group.kind);

  const finished: QuestionGroup[] = [];
  for (const group of groups) {
    const questions: Question[] = [];
    for (const question of group.questions) {
      const key = keys.get(question.number);
      if (!key) throw new Error(`${id}: question ${question.number} has no answer key`);
      const parsed = cleanKeyAnswer(key.raw, group.kind);
      if (parsed.voided) {
        notes.push(`${id}: skipped voided question ${question.number}`);
        continue;
      }
      if (parsed.alternates?.length) notes.push(`${id}: question ${question.number} also accepts ${parsed.alternates.join(" / ")}; stored ${parsed.answer}`);
      const located = locateOf(key.block);
      const stemZh = question.stemZh || stemZhFromKey(key.block);
      const built: Question = {
        number: question.number,
        stemEn: question.stemEn,
        stemZh,
        answer: parsed.answer,
        explanation: explanationOf(key.block, located.locateQuote),
      };
      if (parsed.alternates?.length) built.alternates = parsed.alternates;
      if (question.options.length) built.options = question.options;
      if (located.locateParagraph) built.locateParagraph = located.locateParagraph;
      if (located.locateQuote) built.locateQuote = located.locateQuote;
      if (!built.answer.trim()) throw new Error(`${id}: empty answer for ${question.number}`);
      questions.push(built);
    }
    if (!questions.length) continue;
    let options = group.options;
    if (group.kind === "information" && options.length === 0) {
      options = paragraphs.map((paragraph) => ({ id: paragraph.label, en: paragraph.label, zh: "" }));
    }
    const out: QuestionGroup = { kind: group.kind, reuse: group.reuse, questions };
    if (group.wordLimit != null) out.wordLimit = group.wordLimit;
    if (options.length) out.options = options;
    finished.push(out);
  }

  for (const [number, key] of keys) {
    if (!kindOf.has(number) && !/作废/.test(key.raw)) notes.push(`${id}: answer key ${number} had no parsed question`);
  }
  return finished;
}

function checkPassage(passage: Passage) {
  const numbers = new Set<number>();
  for (const group of passage.groups) {
    if (group.kind === "headings" || group.kind === "features") {
      if (!group.options?.length) throw new Error(`${passage.id}: ${group.kind} has no options`);
    }
    for (const question of group.questions) {
      if (numbers.has(question.number)) throw new Error(`${passage.id}: duplicate question ${question.number}`);
      numbers.add(question.number);
      if (!question.answer.trim()) throw new Error(`${passage.id}: empty answer ${question.number}`);
      if (group.kind === "choice" && !question.options?.length) throw new Error(`${passage.id}: choice ${question.number} has no options`);
      if (group.wordLimit != null && wordCount(question.answer) > group.wordLimit) {
        throw new Error(`${passage.id}: answer "${question.answer}" exceeds word limit ${group.wordLimit}`);
      }
      const options = question.options ?? group.options ?? [];
      if (group.kind !== "completion" && options.length && !options.some((option) => option.id.toLowerCase() === question.answer.toLowerCase())) {
        throw new Error(`${passage.id}: answer ${question.answer} is not an option on question ${question.number}`);
      }
    }
  }
}

function readPassage(file: string, duplicated: Set<string>, sections: SumSection[], notes: string[]): { passage: Passage; answers: Record<number, string> } {
  const md = fs.readFileSync(path.join(archivesDir, file), "utf8").replace(/<[^>]+>/g, "");
  const cut = md.search(/^# 精讲\s*$/m);
  const exam = cut < 0 ? md : md.slice(0, cut);
  const lecture = cut < 0 ? "" : md.slice(cut);
  const id = passageId(file, duplicated);
  const difficulty = DIFFICULTY[id] ?? "passage-2";
  const { titleEn, titleZh } = titles(exam, file);
  const minutes = md.match(/(\d+)\s*分钟/);
  let paragraphs = parseParagraphs(lecture);
  if (!paragraphs.length) paragraphs = paragraphsFromExam(exam);
  const groups = splitQuestionSections(exam).map(parseSection);
  const bilingual = sectionAfter(lecture, /^## 题目中英对照\s*\n/m);
  if (bilingual) {
    for (const section of splitQuestionSections(bilingual)) {
      const numbers = section.split("\n").flatMap((line) => {
        const match = line.trim().match(QUESTION_LINE);
        return match && !/\*\*\d{1,2}\*\*/.test(line) ? [Number(match[1])] : [];
      });
      const group = groups.find((item) => item.questions.some((question) => numbers.includes(question.number)));
      if (group) applyBilingual(group, section);
    }
  }
  const finished = finishGroups(groups, parseKeys(lecture), paragraphs, id, notes);
  const summary = matchSummary(titleEn, dateOf(id), sections);
  if (!summary) notes.push(`${id}: no vocab summary section`);
  const passage: Passage = {
    id,
    date: dateOf(id),
    titleEn,
    titleZh,
    suggestedMinutes: minutes ? Number(minutes[1]) : 20,
    difficulty,
    paragraphs,
    groups: finished,
    vocab: enrichVocab(parseVocabTable(lecture), summary),
    patterns: enrichPatterns(parsePatterns(lecture), paragraphs, summary),
  };
  checkPassage(passage);
  const answers: Record<number, string> = {};
  const attempt = parseAttempt(md);
  for (const group of passage.groups) {
    for (const question of group.questions) {
      if (attempt[question.number]) answers[question.number] = attempt[question.number];
    }
  }
  return { passage, answers };
}

function main() {
  const files = fs.readdirSync(archivesDir).filter((file) => file.endsWith(".md") && /^\d{4}-\d{2}-\d{2}/.test(file)).sort();
  const bases = files.map(baseId);
  const duplicated = new Set(bases.filter((base, index) => bases.indexOf(base) !== index));
  const summaryFile = fs.readdirSync(archivesDir).find((file) => file.includes("词汇句型汇总"));
  if (!summaryFile) throw new Error("missing vocab summary");
  const sections = parseSummary(fs.readFileSync(path.join(archivesDir, summaryFile), "utf8"));
  const notes: string[] = [];
  const built = files.map((file) => readPassage(file, duplicated, sections, notes));
  built.sort((a, b) => a.passage.date.localeCompare(b.passage.date) || a.passage.id.localeCompare(b.passage.id));

  if (built.length === 0) throw new Error("expected at least 1 passage, got 0");
  const ids = new Set<string>();
  for (const { passage } of built) {
    if (ids.has(passage.id)) throw new Error(`duplicate id ${passage.id}`);
    ids.add(passage.id);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(passage.date)) throw new Error(`${passage.id}: bad date`);
    if (!passage.paragraphs.length || !passage.groups.some((group) => group.questions.length) || !passage.vocab.length) {
      throw new Error(`${passage.id}: missing paragraph, question, or vocab`);
    }
    if (!passage.titleEn || !passage.titleZh) throw new Error(`${passage.id}: missing title`);
  }

  const attempts: Record<string, Record<string, string>> = {};
  console.log("id\tquestions\tgrade\ttitle");
  for (const { passage, answers } of built) {
    const result = grade(passage, answers);
    const count = passage.groups.reduce((sum, group) => sum + group.questions.length, 0);
    const kinds = passage.groups.map((group) => `${group.kind}:${group.questions.map((question) => question.number).join(",")}`).join(" | ");
    console.log(`${passage.id}\t${count}\t${result.correct}/${result.total}\t${passage.titleEn}`);
    console.log(`  ${kinds}`);
    attempts[passage.id] = Object.fromEntries(Object.entries(answers).map(([key, value]) => [key, value]));
  }
  if (notes.length) {
    console.log("notes");
    for (const note of notes) console.log(`- ${note}`);
  }

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "passages.json"), `${JSON.stringify(built.map((item) => item.passage), null, 2)}\n`);
  fs.writeFileSync(path.join(outDir, "attempts.json"), `${JSON.stringify(attempts, null, 2)}\n`);
}

main();
