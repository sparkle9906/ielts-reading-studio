import Foundation

struct KindStat: Identifiable, Hashable {
    var id: QuestionKind { kind }
    let kind: QuestionKind
    let correct: Int
    let total: Int
    let accuracy: Int
}

struct ErrorTagStat: Identifiable, Hashable {
    var id: ErrorTag { tag }
    let tag: ErrorTag
    let count: Int
}

struct TimelinePoint: Identifiable, Hashable {
    var id: String { "\(passageId)-\(attemptId)" }
    let attemptId: String
    let passageId: String
    let titleEn: String
    let titleZh: String
    let completedAt: String
    let correct: Int
    let total: Int
    let accuracy: Int
}

struct WrongQuestionItem: Identifiable, Hashable {
    var id: String { "\(passageId)-\(attemptId)-\(questionNumber)" }
    let passageId: String
    let passageTitleEn: String
    let passageTitleZh: String
    let attemptId: String
    let questionNumber: Int
    let kind: QuestionKind
    let stemEn: String
    let stemZh: String
    let userAnswer: String
    let correctAnswer: String
    let locateParagraph: String?
    let errorTag: ErrorTag?
}

struct AnalyticsSummary {
    let completedPassages: Int
    let totalPassages: Int
    let totalAttempts: Int
    let totalQuestions: Int
    let totalCorrect: Int
    let overallAccuracy: Int
    let estimatedBand: Double?
    let kindStats: [KindStat]
    let errorTagStats: [ErrorTagStat]
    let untaggedWrongCount: Int
    let totalWrongCount: Int
    let timeline: [TimelinePoint]
    let wrongItems: [WrongQuestionItem]
}

enum BandAnalytics {
    static func estimateBand(ratio: Double) -> Double {
        let clamped = max(0.0, min(1.0, ratio))
        let scaled = Int((clamped * 40.0).rounded())
        if scaled >= 39 { return 9.0 }
        if scaled >= 37 { return 8.5 }
        if scaled >= 35 { return 8.0 }
        if scaled >= 33 { return 7.5 }
        if scaled >= 30 { return 7.0 }
        if scaled >= 27 { return 6.5 }
        if scaled >= 23 { return 6.0 }
        if scaled >= 19 { return 5.5 }
        if scaled >= 15 { return 5.0 }
        if scaled >= 13 { return 4.5 }
        return 4.0
    }

    static func computeAnalytics(passages: [Passage], progress: [String: PassageProgress]) -> AnalyticsSummary {
        var kindMap: [QuestionKind: (correct: Int, total: Int)] = [:]
        var tagMap: [ErrorTag: Int] = [:]
        var timeline: [TimelinePoint] = []
        var wrongItems: [WrongQuestionItem] = []

        var completedPassages = 0
        var totalAttempts = 0
        var totalQuestions = 0
        var totalCorrect = 0
        var untaggedWrongCount = 0

        for passage in passages {
            guard let entry = progress[passage.id], !entry.attempts.isEmpty else { continue }
            completedPassages += 1
            totalAttempts += entry.attempts.count

            for attempt in entry.attempts {
                let acc = attempt.total > 0 ? Int((Double(attempt.correct) / Double(attempt.total) * 100.0).rounded()) : 0
                timeline.append(TimelinePoint(
                    attemptId: attempt.id,
                    passageId: passage.id,
                    titleEn: passage.titleEn,
                    titleZh: passage.titleZh,
                    completedAt: attempt.completedAt,
                    correct: attempt.correct,
                    total: attempt.total,
                    accuracy: acc
                ))
            }

            if let latest = entry.attempts.last {
                for group in passage.groups {
                    var bucket = kindMap[group.kind] ?? (correct: 0, total: 0)
                    for question in group.questions {
                        let given = latest.answers[question.number] ?? ""
                        let right = Grader.isAnswerCorrect(question: question, group: group, given: given)
                        bucket.total += 1
                        totalQuestions += 1
                        if right {
                            bucket.correct += 1
                            totalCorrect += 1
                        } else {
                            let tag = latest.errorTags[question.number]
                            if let tag {
                                tagMap[tag, default: 0] += 1
                            } else {
                                untaggedWrongCount += 1
                            }
                            wrongItems.append(WrongQuestionItem(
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
                                errorTag: tag
                            ))
                        }
                    }
                    kindMap[group.kind] = bucket
                }
            }
        }

        let kindStats = kindMap.map { (kind, stats) -> KindStat in
            let acc = stats.total > 0 ? Int((Double(stats.correct) / Double(stats.total) * 100.0).rounded()) : 0
            return KindStat(kind: kind, correct: stats.correct, total: stats.total, accuracy: acc)
        }.sorted {
            if $0.accuracy != $1.accuracy { return $0.accuracy < $1.accuracy }
            return $0.total > $1.total
        }

        let errorTagStats = tagMap.map { ErrorTagStat(tag: $0.key, count: $0.value) }
            .sorted { $0.count > $1.count }

        timeline.sort { $0.completedAt < $1.completedAt }

        let overallAccuracy = totalQuestions > 0 ? Int((Double(totalCorrect) / Double(totalQuestions) * 100.0).rounded()) : 0
        let estimatedBand = totalQuestions > 0 ? estimateBand(ratio: Double(totalCorrect) / Double(totalQuestions)) : nil

        return AnalyticsSummary(
            completedPassages: completedPassages,
            totalPassages: passages.count,
            totalAttempts: totalAttempts,
            totalQuestions: totalQuestions,
            totalCorrect: totalCorrect,
            overallAccuracy: overallAccuracy,
            estimatedBand: estimatedBand,
            kindStats: kindStats,
            errorTagStats: errorTagStats,
            untaggedWrongCount: untaggedWrongCount,
            totalWrongCount: wrongItems.count,
            timeline: timeline,
            wrongItems: wrongItems
        )
    }
}
