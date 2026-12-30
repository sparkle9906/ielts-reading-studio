import type { ErrorTag, QuestionGroup, QuestionKind } from "../types/domain.ts";

export const KIND_LABELS: Record<QuestionKind, { en: string; zh: string }> = {
  "true-false": { en: "TRUE / FALSE / NOT GIVEN", zh: "判断正误 (T/F/NG)" },
  "yes-no": { en: "YES / NO / NOT GIVEN", zh: "作者观点 (Y/N/NG)" },
  headings: { en: "Matching Headings", zh: "段落小标题" },
  information: { en: "Matching Information", zh: "段落信息定位" },
  features: { en: "Matching Features", zh: "特征/人物匹配" },
  choice: { en: "Multiple Choice", zh: "单项选择" },
  completion: { en: "Summary / Note Completion", zh: "摘要/笔记填空" },
};

export const ERROR_TAG_META: Record<
  ErrorTag,
  { label: string; tip: string }
> = {
  locate: { label: "定位偏差", tip: "未找准对应段落或核心定位句，建议先划题干锚点词再扫读。" },
  paraphrase: { label: "同义替换", tip: "未识别出原文与题干的同义改写，建议复盘时积累词组替换。" },
  vocab: { label: "词汇障碍", tip: "关键词或熟词僻义理解有误，建议将本题生词加入重点复习。" },
  overinfer: { label: "过度推断", tip: "主观脑补了原文未提及的比较或因果，混淆 FALSE 与 NOT GIVEN。" },
  trap: { label: "干扰陷阱", tip: "被局部原词重现或细节修饰语吸引，忽略了否定/转折信号。" },
  time: { label: "字数/超时", tip: "填空超出词数限制、词性未匹配，或时间紧张导致仓促作答。" },
};

export const ERROR_TAGS: ErrorTag[] = ["locate", "paraphrase", "vocab", "overinfer", "trap", "time"];

export const QUESTION_KINDS: QuestionKind[] = [
  "true-false",
  "yes-no",
  "headings",
  "information",
  "features",
  "choice",
  "completion",
];

function wordLimitText(limit: number | undefined): string {
  if (limit === 1) return "ONE WORD ONLY";
  if (limit === 2) return "NO MORE THAN TWO WORDS";
  if (limit === 3) return "NO MORE THAN THREE WORDS";
  if (limit != null) return `NO MORE THAN ${limit} WORDS`;
  return "WORDS FROM THE PASSAGE";
}

export function groupInstruction(group: QuestionGroup): {
  title: string;
  subtitle: string;
  note?: string;
} {
  const nums = group.questions.map((q) => q.number);
  const first = nums[0] ?? 1;
  const last = nums[nums.length - 1] ?? first;
  const title = first === last ? `Question ${first}` : `Questions ${first}–${last}`;
  const note = group.reuse ? "NB: You may use any letter more than once." : undefined;

  switch (group.kind) {
    case "true-false":
      return {
        title,
        subtitle: "Do the following statements agree with the information given in the passage? Choose TRUE, FALSE, or NOT GIVEN.",
      };
    case "yes-no":
      return {
        title,
        subtitle: "Do the following statements agree with the claims of the writer? Choose YES, NO, or NOT GIVEN.",
      };
    case "headings":
      return {
        title,
        subtitle: "Choose the correct heading for each paragraph from the list of headings below.",
        note,
      };
    case "information":
      return {
        title,
        subtitle: "Which paragraph contains the following information? Choose the correct letter.",
        note,
      };
    case "features":
      return {
        title,
        subtitle: "Match each statement with the correct item from the list below.",
        note,
      };
    case "choice":
      return {
        title,
        subtitle: "Choose the correct letter, A, B, C or D.",
      };
    case "completion":
      return {
        title,
        subtitle: `Complete the summary/notes below. Write ${wordLimitText(group.wordLimit)} from the passage for each answer.`,
      };
  }
}
