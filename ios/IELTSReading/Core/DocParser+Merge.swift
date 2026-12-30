import Foundation

extension DocParser {
    private static func mergeOptionsZh(
        primary: [QuestionOption]?,
        fallback: [QuestionOption]?
    ) -> [QuestionOption]? {
        guard let primary, let fallback, !fallback.isEmpty else { return primary }
        let fbMap = Dictionary(
            fallback.map { ($0.id.trimmingCharacters(in: .whitespacesAndNewlines).lowercased(), $0) },
            uniquingKeysWith: { first, _ in first }
        )
        var changed = false
        let next = primary.map { opt -> QuestionOption in
            if !opt.zh.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                return opt
            }
            let key = opt.id.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            if let fb = fbMap[key], !fb.zh.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                changed = true
                var updated = opt
                updated.zh = fb.zh
                return updated
            }
            return opt
        }
        return changed ? next : primary
    }

    static func mergePassageTranslations(primary: Passage, fallback: Passage) -> Passage {
        var out = primary
        var groupsChanged = false
        for gi in out.groups.indices {
            guard gi < fallback.groups.count else { break }
            let fbGroup = fallback.groups[gi]
            guard fbGroup.kind == out.groups[gi].kind else { continue }

            var g = out.groups[gi]
            var gChanged = false
            if let mergedOpts = mergeOptionsZh(primary: g.options, fallback: fbGroup.options),
               mergedOpts != g.options {
                g.options = mergedOpts
                gChanged = true
            }

            let fbQByNum = Dictionary(
                fbGroup.questions.map { ($0.number, $0) },
                uniquingKeysWith: { first, _ in first }
            )
            for qi in g.questions.indices {
                guard let fbQ = fbQByNum[g.questions[qi].number] else { continue }
                var q = g.questions[qi]
                var qChanged = false
                if q.stemZh.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
                   !fbQ.stemZh.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    q.stemZh = fbQ.stemZh
                    qChanged = true
                }
                if let mergedQOpts = mergeOptionsZh(primary: q.options, fallback: fbQ.options),
                   mergedQOpts != q.options {
                    q.options = mergedQOpts
                    qChanged = true
                }
                if qChanged {
                    g.questions[qi] = q
                    gChanged = true
                }
            }
            if gChanged {
                out.groups[gi] = g
                groupsChanged = true
            }
        }
        return groupsChanged ? out : primary
    }

    static func merge(current: Doc, incoming: Doc) -> Doc {
        var deletedPassages = current.deletedPassages
        for (id, ts) in incoming.deletedPassages {
            deletedPassages[id] = max(deletedPassages[id] ?? 0, ts)
        }

        let mergedPassages = mergePassages(
            current.passages,
            incoming.passages,
            deletedPassages: deletedPassages
        )
        let passageById = Dictionary(uniqueKeysWithValues: mergedPassages.map { ($0.id, $0) })
        let mergedProgress = mergeProgress(
            current.progress,
            incoming.progress,
            deletedPassages: deletedPassages,
            passageById: passageById
        )
        let mergedHighlights = mergeHighlights(
            current.highlights,
            incoming.highlights,
            deletedPassages: deletedPassages
        )
        let mergedVocab = mergeVocabSrs(current.vocabSrs, incoming.vocabSrs)

        let incomingWins = incoming.settingsUpdatedAt > current.settingsUpdatedAt
        let mergedSettings = incomingWins
            ? mergeSettings(winner: incoming.settings, loser: current.settings)
            : mergeSettings(winner: current.settings, loser: incoming.settings)

        return Doc(
            schemaVersion: 2,
            progress: mergedProgress,
            highlights: mergedHighlights,
            vocabSrs: mergedVocab,
            sessionSize: incomingWins ? incoming.sessionSize : current.sessionSize,
            settings: mergedSettings,
            settingsUpdatedAt: max(current.settingsUpdatedAt, incoming.settingsUpdatedAt),
            passages: mergedPassages,
            deletedPassages: deletedPassages
        )
    }

    private static func mergePassages(
        _ current: [Passage],
        _ incoming: [Passage],
        deletedPassages: [String: Int64]
    ) -> [Passage] {
        var indexById: [String: Int] = [:]
        var merged: [Passage] = []
        for passage in current + incoming where deletedPassages[passage.id] == nil {
            if let existingIdx = indexById[passage.id] {
                merged[existingIdx] = mergePassageTranslations(
                    primary: merged[existingIdx],
                    fallback: passage
                )
                continue
            }
            indexById[passage.id] = merged.count
            merged.append(passage)
        }
        return merged
    }

    private static func canonicalAttemptKey(_ attemptId: String, passageId: String) -> String {
        if attemptId == "seed-\(passageId)" || attemptId == "seeded-\(passageId)" {
            return "seeded-\(passageId)"
        }
        return attemptId
    }

    private static func mergePassageProgressEntry(
        passageId: String,
        curEntry: PassageProgress,
        incEntry: PassageProgress,
        passage: Passage?
    ) -> PassageProgress {
        var attempts = curEntry.attempts
        var indexByKey: [String: Int] = [:]
        for (idx, existing) in attempts.enumerated() {
            indexByKey[canonicalAttemptKey(existing.id, passageId: passageId)] = idx
        }
        for incAtt in incEntry.attempts {
            let key = canonicalAttemptKey(incAtt.id, passageId: passageId)
            if let existingIdx = indexByKey[key] {
                var updated = attempts[existingIdx]
                for (qNum, tag) in incAtt.errorTags where updated.errorTags[qNum] == nil {
                    updated.errorTags[qNum] = tag
                }
                attempts[existingIdx] = updated
            } else {
                indexByKey[key] = attempts.count
                attempts.append(incAtt)
            }
        }
        attempts.sort { $0.completedAt < $1.completedAt }

        if let passage {
            for i in attempts.indices where !attempts[i].answers.isEmpty {
                let graded = Grader.grade(passage: passage, answers: attempts[i].answers)
                attempts[i].correct = graded.correct
                attempts[i].total = graded.total
            }
        }

        let curCleared = parseTimestampMs(curEntry.activeClearedAt)
        let incCleared = parseTimestampMs(incEntry.activeClearedAt)
        let newerClearedAt: String? = {
            switch (curEntry.activeClearedAt, incEntry.activeClearedAt) {
            case (nil, let r): return r
            case (let l, nil): return l
            case (let l?, let r?): return curCleared >= incCleared ? l : r
            }
        }()

        var clearedMs = max(curCleared, incCleared)
        for att in attempts {
            clearedMs = max(clearedMs, parseTimestampMs(att.completedAt))
        }

        var pickedActive = pickActive(curEntry.active, incEntry.active)
        if let active = pickedActive, clearedMs > 0, parseTimestampMs(active.startedAt) <= clearedMs {
            pickedActive = nil
        }

        return PassageProgress(active: pickedActive, attempts: attempts, activeClearedAt: newerClearedAt)
    }

    private static func pickActive(_ left: ActiveAttempt?, _ right: ActiveAttempt?) -> ActiveAttempt? {
        guard let left else { return right }
        guard let right else { return left }
        let lStart = parseTimestampMs(left.startedAt)
        let rStart = parseTimestampMs(right.startedAt)
        if rStart > lStart { return right }
        if lStart > rStart { return left }
        return (right.answers.count, right.elapsedSec) > (left.answers.count, left.elapsedSec) ? right : left
    }

    private static func mergeProgress(
        _ current: [String: PassageProgress],
        _ incoming: [String: PassageProgress],
        deletedPassages: [String: Int64],
        passageById: [String: Passage]
    ) -> [String: PassageProgress] {
        var merged: [String: PassageProgress] = [:]
        for passageId in Set(current.keys).union(incoming.keys) where deletedPassages[passageId] == nil {
            merged[passageId] = mergePassageProgressEntry(
                passageId: passageId,
                curEntry: current[passageId] ?? PassageProgress(),
                incEntry: incoming[passageId] ?? PassageProgress(),
                passage: passageById[passageId]
            )
        }
        return merged
    }

    private static func mergeHighlights(
        _ current: [String: [PassageHighlight]],
        _ incoming: [String: [PassageHighlight]],
        deletedPassages: [String: Int64]
    ) -> [String: [PassageHighlight]] {
        var merged = current
        for (passageId, incList) in incoming {
            var curList = merged[passageId] ?? []
            var seenIds = Set(curList.map { $0.id })
            for h in incList where !seenIds.contains(h.id) {
                curList.append(h)
                seenIds.insert(h.id)
            }
            if !curList.isEmpty { merged[passageId] = curList }
        }
        for deletedId in deletedPassages.keys {
            merged.removeValue(forKey: deletedId)
        }
        return merged
    }

    private static func mergeVocabSrs(
        _ current: [String: VocabSrsState],
        _ incoming: [String: VocabSrsState]
    ) -> [String: VocabSrsState] {
        var merged = current
        for (word, incState) in incoming {
            let key = word.lowercased()
            guard let curState = merged[key] else {
                merged[key] = incState
                continue
            }
            var next = incState.lastReviewedAt >= curState.lastReviewedAt ? incState : curState
            next.starred = curState.starred || incState.starred
            next.misses = max(curState.misses, incState.misses)
            merged[key] = next
        }
        return merged
    }

    private static func mergeSettings(winner base: Settings, loser: Settings) -> Settings {
        var winner = base
        var mergedProfiles: [String: AIProviderProfile] = [:]
        for provider in AIProvider.allCases {
            let key = provider.rawValue
            let wProf = winner.providerProfiles[key]
            let lProf = loser.providerProfiles[key]
            if var w = wProf, let l = lProf {
                if w.apiKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
                   !l.apiKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    w.apiKey = l.apiKey
                }
                mergedProfiles[key] = w
            } else if let w = wProf ?? lProf {
                mergedProfiles[key] = w
            }
        }
        winner.providerProfiles = mergedProfiles

        let sameProvider = winner.aiProvider == nil || loser.aiProvider == nil || winner.aiProvider == loser.aiProvider
        if sameProvider,
           winner.apiKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
           !loser.apiKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            winner.apiKey = loser.apiKey
            winner.apiBase = loser.apiBase
            winner.model = loser.model
            winner.apiMode = loser.apiMode
            winner.reasoningEffort = loser.reasoningEffort
        }
        if winner.bot.chatId.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
           !loser.bot.chatId.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            winner.bot.chatId = loser.bot.chatId
        }
        return winner
    }

    static func parseTimestampMs(_ raw: String?) -> Int64 {
        guard let raw else { return 0 }
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return 0 }

        let frac = ISO8601DateFormatter()
        frac.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = frac.date(from: trimmed) {
            return Int64((d.timeIntervalSince1970 * 1000.0).rounded())
        }

        let iso = ISO8601DateFormatter()
        iso.formatOptions = [.withInternetDateTime]
        if let d = iso.date(from: trimmed) {
            return Int64((d.timeIntervalSince1970 * 1000.0).rounded())
        }

        if trimmed.range(of: #"^\d{4}-\d{2}-\d{2}$"#, options: .regularExpression) != nil {
            let df = DateFormatter()
            df.locale = Locale(identifier: "en_US_POSIX")
            df.timeZone = TimeZone(secondsFromGMT: 0)
            df.dateFormat = "yyyy-MM-dd"
            if let d = df.date(from: trimmed) {
                return Int64((d.timeIntervalSince1970 * 1000.0).rounded())
            }
        }
        return 0
    }
}
