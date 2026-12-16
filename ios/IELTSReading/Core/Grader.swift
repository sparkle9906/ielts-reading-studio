import Foundation

enum Grader {
    static func normalize(_ answer: String) -> String {
        let trimmed = answer.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let components = trimmed.components(separatedBy: .whitespacesAndNewlines).filter { !$0.isEmpty }
        return components.joined(separator: " ")
    }

    static func wordCount(_ answer: String) -> Int {
        let trimmed = answer.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty { return 0 }
        return trimmed.components(separatedBy: .whitespacesAndNewlines).filter { !$0.isEmpty }.count
    }

    static func questionsIn(_ passage: Passage) -> [(question: Question, group: QuestionGroup)] {
        passage.groups.flatMap { group in
            group.questions.map { (question: $0, group: group) }
        }
    }

    static func acceptableAnswers(for question: Question) -> [String] {
        var seen = Set<String>()
        var out: [String] = []
        let candidates = [question.answer] + (question.alternates ?? [])
        for raw in candidates {
            let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.isEmpty { continue }
            let key = normalize(trimmed)
            if seen.contains(key) { continue }
            seen.insert(key)
            out.append(trimmed)
        }
        return out
    }

    static func isAnswerCorrect(question: Question, group: QuestionGroup, given: String?) -> Bool {
        guard let given else { return false }
        let normalized = normalize(given)
        if normalized.isEmpty { return false }
        if group.kind == .completion, let limit = group.wordLimit, wordCount(given) > limit {
            return false
        }
        return acceptableAnswers(for: question).contains { normalize($0) == normalized }
    }

    static func grade(passage: Passage, answers: [Int: String]) -> (correct: Int, total: Int) {
        let rows = questionsIn(passage)
        var correct = 0
        for row in rows {
            if isAnswerCorrect(question: row.question, group: row.group, given: answers[row.question.number]) {
                correct += 1
            }
        }
        return (correct, rows.count)
    }
}
