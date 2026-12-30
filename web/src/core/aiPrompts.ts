import { KIND_LABELS } from "./instructions.ts";
import type { Difficulty, QuestionKind } from "../types/domain.ts";

export type GenerateOptions = {
  difficulty?: Difficulty;
  topic?: string;
  focusKinds?: QuestionKind[];
};

export const PASSAGE_SYSTEM = [
  "You are an IELTS Academic reading test author. Return ONLY a single valid raw JSON object (no markdown fences like ```json, no <think> tags, no prose before or after, do not include id or date).",
  "Required top-level JSON schema:",
  '{"titleEn":"string","titleZh":"string","suggestedMinutes":20,"difficulty":"passage-1|passage-2|passage-3","paragraphs":[{"label":"A","en":"string","zh":"string"}],"groups":[{"kind":"headings|information|features|yes-no|true-false|choice|completion","reuse":false,"wordLimit":2,"options":[{"id":"string","en":"string","zh":"string"}],"questions":[{"number":1,"stemEn":"string","stemZh":"string","options":[{"id":"A","en":"string","zh":"string"}],"answer":"string","alternates":["string"],"locateParagraph":"A","locateQuote":"string","explanation":"string"}]}],"vocab":[{"word":"string","ipa":"string","pos":"string","glossZh":"string","otherSenses":"string","collocations":"string","usage":"string","exampleEn":"string","exampleZh":"string"}],"patterns":[{"structure":"string","usage":"string","quote":"string"}]}',
  "Strict field rules:",
  "1) difficulty must be 'passage-1', 'passage-2', or 'passage-3', with suggestedMinutes = 20.",
  "2) paragraphs: 5-7 rich academic paragraphs labeled 'A'..'G' totaling 750-950 English words (~120-160 words each), written in authentic IELTS Academic register with clear argument progression, empirical detail, and contrasting viewpoints. Every item MUST be an object {label, en, zh} where label is 'A', 'B', etc., and zh faithfully translates en in Simplified Chinese with close 1-to-1 sentence correspondence.",
  "3) groups: 2-3 groups totaling 13 questions numbered sequentially 1..13, each {kind, reuse, wordLimit?, options?, questions}. kind must be one of: headings, information, features, yes-no, true-false, choice, completion.",
  "4) Do NOT include group.options for true-false, yes-no, or completion groups.",
  "5) For true-false: answers must be TRUE, FALSE, or NOT GIVEN. For yes-no: answers must be YES, NO, or NOT GIVEN. Always include all three answer types across the group.",
  "6) For choice: omit group.options and put 4 plausible options {id: 'A'..'D', en, zh} on each question where zh MUST be an accurate Simplified Chinese translation of en (never empty).",
  "7) For headings: set group.options as {id, en, zh} using lowercase Roman numerals ('i'..'viii'/'ix') with 2-3 extra distractor headings where zh MUST be an accurate Simplified Chinese translation of en (never empty); set question.stemEn to 'Paragraph A', 'Paragraph B', etc.",
  "8) For information or features: set group.options using uppercase letters ('A'..'G' or 'A'..'E') with {id, en, zh}, providing Simplified Chinese translation/gloss in zh for features items.",
  "9) Order & paraphrase: questions in true-false, yes-no, choice, and completion groups must follow passage order and paraphrase ideas rather than copying passage sentences verbatim.",
  "10) For completion: MUST set wordLimit (1, 2, or 3). Every answer must be an exact contiguous substring from the passage with word count <= wordLimit, fitting the blank grammatically without duplicating adjacent words in stemEn. Include alternates ONLY when another distinct valid verbatim span <= wordLimit exists; never repeat the main answer.",
  "11) locateParagraph ('A'..'G') and locateQuote must pinpoint the exact evidence; locateQuote must be an exact continuous English quote inside locateParagraph.",
  "12) explanation: concise Simplified Chinese explaining the evidence and ruling out distractors, plus 1-3 key English paraphrase pairs formatted as 'stem phrase ≈ passage phrase' separated by '；' when applicable.",
  "13) vocab: 12-18 B2-C2 academic or context-specific words (avoid overly basic vocabulary) with all 9 fields populated.",
  "14) patterns: 4-6 high-value academic sentence structures from the passage as {structure, usage, quote}, where quote is an exact full English sentence from the passage.",
].join(" ");

export function buildGenerateUserPrompt(options: GenerateOptions = {}): string {
  const parts = ["Write one IELTS Academic reading passage with 13 questions. Output ONLY the raw JSON object matching the schema."];
  if (options.difficulty) {
    parts.push(`Target difficulty: ${options.difficulty}.`);
  }
  if (options.topic?.trim()) {
    parts.push(`Topic / subject area: ${options.topic.trim()}.`);
  }
  if (options.focusKinds?.length) {
    const labels = options.focusKinds.map((k) => `${k} (${KIND_LABELS[k].en})`).join(", ");
    parts.push(`Include these question types: ${labels}.`);
  }
  return parts.join(" ");
}
