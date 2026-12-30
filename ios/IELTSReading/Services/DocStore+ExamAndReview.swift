import Foundation

extension DocStore {
    // MARK: - Exam lifecycle

    func progress(for passageId: String) -> PassageProgress {
        doc.progress[passageId] ?? PassageProgress()
    }

    func startOrResumeExam(passageId: String) {
        var entry = progress(for: passageId)
        if entry.active == nil {
            entry.active = ActiveAttempt(
                answers: [:],
                flags: [],
                elapsedSec: 0,
                startedAt: ISO8601DateFormatter().string(from: Date())
            )
            doc.progress[passageId] = entry
        }
    }

    func setAnswer(passageId: String, questionNumber: Int, value: String, elapsedSec: Int? = nil) {
        var entry = progress(for: passageId)
        guard var active = entry.active else { return }
        if value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            active.answers.removeValue(forKey: questionNumber)
        } else {
            active.answers[questionNumber] = value
        }
        if let elapsedSec { active.elapsedSec = max(active.elapsedSec, elapsedSec) }
        entry.active = active
        doc.progress[passageId] = entry
    }

    func toggleFlag(passageId: String, questionNumber: Int, elapsedSec: Int? = nil) {
        var entry = progress(for: passageId)
        guard var active = entry.active else { return }
        if let idx = active.flags.firstIndex(of: questionNumber) {
            active.flags.remove(at: idx)
        } else {
            active.flags.append(questionNumber)
        }
        if let elapsedSec { active.elapsedSec = max(active.elapsedSec, elapsedSec) }
        entry.active = active
        doc.progress[passageId] = entry
    }

    func saveElapsed(passageId: String, elapsedSec: Int) {
        var entry = progress(for: passageId)
        guard var active = entry.active else { return }
        let clamped = max(0, elapsedSec)
        guard active.elapsedSec != clamped else { return }
        active.elapsedSec = clamped
        entry.active = active
        suppressDidSetSideEffects = true
        doc.progress[passageId] = entry
        suppressDidSetSideEffects = false
        scheduleSave()
    }

    func abandonActiveAttempt(passageId: String) {
        var entry = progress(for: passageId)
        entry.active = nil
        entry.activeClearedAt = ISO8601DateFormatter().string(from: Date())
        commitAndSyncImmediately {
            doc.progress[passageId] = entry
        }
    }

    @discardableResult
    func submitExam(passage: Passage, elapsedSec: Int? = nil) -> AttemptRecord? {
        var entry = progress(for: passage.id)
        guard var active = entry.active else { return nil }
        if let elapsedSec { active.elapsedSec = max(active.elapsedSec, elapsedSec) }
        let graded = Grader.grade(passage: passage, answers: active.answers)
        let nowIso = ISO8601DateFormatter().string(from: Date())
        let record = AttemptRecord(
            id: "att-\(UUID().uuidString.prefix(8).lowercased())",
            completedAt: nowIso,
            answers: active.answers,
            elapsedSec: active.elapsedSec,
            correct: graded.correct,
            total: graded.total,
            errorTags: [:]
        )
        entry.active = nil
        entry.activeClearedAt = nowIso
        entry.attempts.append(record)
        commitAndSyncImmediately {
            doc.progress[passage.id] = entry
        }
        return record
    }

    // MARK: - Review, Error Tags & Highlights

    func setErrorTag(passageId: String, attemptId: String, questionNumber: Int, tag: ErrorTag?) {
        var entry = progress(for: passageId)
        guard let idx = entry.attempts.firstIndex(where: { $0.id == attemptId }) else { return }
        if let tag {
            entry.attempts[idx].errorTags[questionNumber] = tag
        } else {
            entry.attempts[idx].errorTags.removeValue(forKey: questionNumber)
        }
        doc.progress[passageId] = entry
    }

    func highlights(for passageId: String, paragraphLabel: String? = nil) -> [PassageHighlight] {
        let all = doc.highlights[passageId] ?? []
        guard let paragraphLabel else { return all }
        return all.filter { $0.paragraphLabel == paragraphLabel }
    }

    func addHighlight(passageId: String, paragraphLabel: String, start: Int, end: Int, color: HighlightColor) {
        guard end > start else { return }
        var list = doc.highlights[passageId] ?? []
        let exists = list.contains {
            $0.paragraphLabel == paragraphLabel && $0.start == start && $0.end == end && $0.color == color
        }
        guard !exists else { return }
        list.append(PassageHighlight(
            id: "hl-\(UUID().uuidString.prefix(8).lowercased())",
            paragraphLabel: paragraphLabel,
            start: start,
            end: end,
            color: color
        ))
        doc.highlights[passageId] = list
    }

    func removeHighlight(passageId: String, highlightId: String) {
        guard var list = doc.highlights[passageId] else { return }
        list.removeAll { $0.id == highlightId }
        doc.highlights[passageId] = list.isEmpty ? nil : list
    }

    func clearParagraphHighlights(passageId: String, paragraphLabel: String) {
        guard var list = doc.highlights[passageId] else { return }
        list.removeAll { $0.paragraphLabel == paragraphLabel }
        doc.highlights[passageId] = list.isEmpty ? nil : list
    }

    // MARK: - Vocab SRS & Passages

    func rateVocab(word: String, rating: VocabRating) {
        let key = word.lowercased()
        doc.vocabSrs[key] = SRS.reviewCard(prev: doc.vocabSrs[key], rating: rating)
    }

    func toggleStar(word: String) {
        let key = word.lowercased()
        var state = doc.vocabSrs[key] ?? .empty()
        state.starred.toggle()
        doc.vocabSrs[key] = state
    }

    func isStarred(word: String) -> Bool {
        doc.vocabSrs[word.lowercased()]?.starred ?? false
    }

    func isGenerated(passageId: String) -> Bool {
        passageId.hasPrefix("g-")
    }

    func deletePassage(id: String) {
        doc.passages.removeAll { $0.id == id }
        doc.progress.removeValue(forKey: id)
        doc.highlights.removeValue(forKey: id)
        doc.deletedPassages[id] = SRS.nowMs()
    }
}
