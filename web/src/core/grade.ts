import type { Passage, Question, QuestionGroup } from "../types/domain.ts";

export function normalize(answer: string): string {
  return answer.trim().toLowerCase().replace(/\s+/g, " ");
}

export function wordCount(answer: string): number {
  const trimmed = answer.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function questionsIn(passage: Passage): { question: Question; group: QuestionGroup }[] {
  return passage.groups.flatMap((group) => group.questions.map((question) => ({ question, group })));
}

export function acceptableAnswers(question: Question): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of [question.answer, ...(question.alternates ?? [])]) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = normalize(trimmed);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

export function isAnswerCorrect(question: Question, group: QuestionGroup, given: string | undefined): boolean {
  if (given == null) return false;
  const trimmed = normalize(given);
  if (!trimmed) return false;
  if (group.kind === "completion" && group.wordLimit != null && wordCount(given) > group.wordLimit) {
    return false;
  }
  return acceptableAnswers(question).some((ans) => normalize(ans) === trimmed);
}

export function grade(passage: Passage, answers: Record<number, string>): { correct: number; total: number } {
  const rows = questionsIn(passage);
  let correct = 0;
  for (const { question, group } of rows) {
    if (isAnswerCorrect(question, group, answers[question.number])) {
      correct += 1;
    }
  }
  return { correct, total: rows.length };
}
