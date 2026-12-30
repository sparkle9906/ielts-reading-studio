import type { ErrorTag, Passage, PassageProgress, QuestionKind } from "../types/domain.ts";
import { isAnswerCorrect } from "./grade.ts";

export type KindStat = {
  kind: QuestionKind;
  correct: number;
  total: number;
  accuracy: number;
};

export type ErrorTagStat = {
  tag: ErrorTag;
  count: number;
};

export type TimelinePoint = {
  attemptId: string;
  passageId: string;
  titleEn: string;
  titleZh: string;
  completedAt: string;
  correct: number;
  total: number;
  accuracy: number;
};

export type WrongQuestionItem = {
  passageId: string;
  passageTitleEn: string;
  passageTitleZh: string;
  attemptId: string;
  questionNumber: number;
  kind: QuestionKind;
  stemEn: string;
  stemZh: string;
  userAnswer: string;
  correctAnswer: string;
  locateParagraph?: string;
  errorTag?: ErrorTag;
};

export type AnalyticsSummary = {
  completedPassages: number;
  totalPassages: number;
  totalAttempts: number;
  totalQuestions: number;
  totalCorrect: number;
  overallAccuracy: number;
  estimatedBand: number | null;
  kindStats: KindStat[];
  errorTagStats: ErrorTagStat[];
  untaggedWrongCount: number;
  totalWrongCount: number;
  timeline: TimelinePoint[];
  wrongItems: WrongQuestionItem[];
};

export function estimateBand(ratio: number): number {
  const scaled = Math.round(Math.max(0, Math.min(1, ratio)) * 40);
  if (scaled >= 39) return 9.0;
  if (scaled >= 37) return 8.5;
  if (scaled >= 35) return 8.0;
  if (scaled >= 33) return 7.5;
  if (scaled >= 30) return 7.0;
  if (scaled >= 27) return 6.5;
  if (scaled >= 23) return 6.0;
  if (scaled >= 19) return 5.5;
  if (scaled >= 15) return 5.0;
  if (scaled >= 13) return 4.5;
  return 4.0;
}

function collectLatestAttemptStats(
  passage: Passage,
  latest: PassageProgress["attempts"][number],
  kindMap: Map<QuestionKind, { correct: number; total: number }>,
  tagMap: Map<ErrorTag, number>,
  wrongItems: WrongQuestionItem[],
): { questions: number; correct: number; untagged: number } {
  let questions = 0;
  let correct = 0;
  let untagged = 0;

  for (const group of passage.groups) {
    const bucket = kindMap.get(group.kind) ?? { correct: 0, total: 0 };
    for (const question of group.questions) {
      const given = latest.answers[question.number] ?? "";
      bucket.total += 1;
      questions += 1;
      if (isAnswerCorrect(question, group, given)) {
        bucket.correct += 1;
        correct += 1;
        continue;
      }
      const tag = latest.errorTags[question.number];
      if (tag) tagMap.set(tag, (tagMap.get(tag) ?? 0) + 1);
      else untagged += 1;
      wrongItems.push({
        passageId: passage.id,
        passageTitleEn: passage.titleEn,
        passageTitleZh: passage.titleZh,
        attemptId: latest.id,
        questionNumber: question.number,
        kind: group.kind,
        stemEn: question.stemEn,
        stemZh: question.stemZh,
        userAnswer: given,
        correctAnswer: question.answer,
        locateParagraph: question.locateParagraph,
        errorTag: tag,
      });
    }
    kindMap.set(group.kind, bucket);
  }

  return { questions, correct, untagged };
}

export function computeAnalytics(
  passages: Passage[],
  progress: Record<string, PassageProgress>,
): AnalyticsSummary {
  const kindMap = new Map<QuestionKind, { correct: number; total: number }>();
  const tagMap = new Map<ErrorTag, number>();
  const timeline: TimelinePoint[] = [];
  const wrongItems: WrongQuestionItem[] = [];

  let completedPassages = 0;
  let totalAttempts = 0;
  let totalQuestions = 0;
  let totalCorrect = 0;
  let untaggedWrongCount = 0;

  for (const passage of passages) {
    const attempts = progress[passage.id]?.attempts ?? [];
    if (attempts.length === 0) continue;

    completedPassages += 1;
    totalAttempts += attempts.length;

    for (const attempt of attempts) {
      timeline.push({
        attemptId: attempt.id,
        passageId: passage.id,
        titleEn: passage.titleEn,
        titleZh: passage.titleZh,
        completedAt: attempt.completedAt,
        correct: attempt.correct,
        total: attempt.total,
        accuracy: attempt.total > 0 ? Math.round((attempt.correct / attempt.total) * 100) : 0,
      });
    }

    const latestStats = collectLatestAttemptStats(
      passage,
      attempts[attempts.length - 1]!,
      kindMap,
      tagMap,
      wrongItems,
    );
    totalQuestions += latestStats.questions;
    totalCorrect += latestStats.correct;
    untaggedWrongCount += latestStats.untagged;
  }

  const kindStats: KindStat[] = [...kindMap.entries()]
    .map(([kind, stats]) => ({
      kind,
      correct: stats.correct,
      total: stats.total,
      accuracy: stats.total > 0 ? Math.round((stats.correct / stats.total) * 100) : 0,
    }))
    .sort((a, b) => a.accuracy - b.accuracy || b.total - a.total);

  const errorTagStats: ErrorTagStat[] = [...tagMap.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count);

  timeline.sort((a, b) => a.completedAt.localeCompare(b.completedAt));

  return {
    completedPassages,
    totalPassages: passages.length,
    totalAttempts,
    totalQuestions,
    totalCorrect,
    overallAccuracy: totalQuestions > 0 ? Math.round((totalCorrect / totalQuestions) * 100) : 0,
    estimatedBand: totalQuestions > 0 ? estimateBand(totalCorrect / totalQuestions) : null,
    kindStats,
    errorTagStats,
    untaggedWrongCount,
    totalWrongCount: wrongItems.length,
    timeline,
    wrongItems,
  };
}
