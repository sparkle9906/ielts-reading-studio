import Foundation

enum VocabRating: String {
    case again
    case hard
    case good
}

struct PoolVocab: Identifiable, Hashable {
    var id: String { vocab.word.lowercased() }
    let vocab: Vocab
    var sourceIds: [String]
    var sourceTitles: [String]
}

enum SRS {
    static let dayMs: Int64 = 24 * 60 * 60 * 1000
    static let intervalDays: [Int] = [0, 1, 3, 7, 14]

    static func nowMs() -> Int64 {
        Int64(Date().timeIntervalSince1970 * 1000)
    }

    static func dictionaryURL(for word: String) -> URL? {
        let encoded = word.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? word
        return URL(string: "https://dictionary.cambridge.org/dictionary/english-chinese-simplified/\(encoded)")
    }

    static func matchWord(_ typed: String, target: String) -> Bool {
        let a = Grader.normalize(typed)
        let b = Grader.normalize(target)
        return !b.isEmpty && a == b
    }

    static func reviewCard(prev: VocabSrsState?, rating: VocabRating, now: Int64 = nowMs()) -> VocabSrsState {
        let base = prev ?? .empty()
        switch rating {
        case .again:
            return VocabSrsState(
                level: 0,
                correctStreak: 0,
                misses: base.misses + 1,
                nextDueAt: now,
                lastReviewedAt: now,
                starred: base.starred
            )
        case .hard:
            let nextLevel = base.level == 0 ? 1 : base.level
            return VocabSrsState(
                level: nextLevel,
                correctStreak: base.correctStreak + 1,
                misses: base.misses,
                nextDueAt: now + dayMs,
                lastReviewedAt: now,
                starred: base.starred
            )
        case .good:
            let nextLevel = min(3, base.level + 1)
            let days = Int64(intervalDays[min(intervalDays.count - 1, nextLevel)])
            return VocabSrsState(
                level: nextLevel,
                correctStreak: base.correctStreak + 1,
                misses: base.misses,
                nextDueAt: now + days * dayMs,
                lastReviewedAt: now,
                starred: base.starred
            )
        }
    }

    static func cardWeight(state: VocabSrsState?, now: Int64 = nowMs()) -> Int {
        let s = state ?? .empty()
        let dueBoost = s.nextDueAt <= now ? 6 : 1
        let starBoost = s.starred ? 3 : 0
        let missBoost = min(6, max(0, s.misses) * 2)
        let levelBoost = 4 - min(3, max(0, s.level))
        return max(1, dueBoost + starBoost + missBoost + levelBoost)
    }

    static func poolOf(
        passages: [Passage],
        progress: [String: PassageProgress],
        srsMap: [String: VocabSrsState] = [:]
    ) -> [PoolVocab] {
        var order: [String] = []
        var map: [String: PoolVocab] = [:]

        for passage in passages {
            let completed = !(progress[passage.id]?.attempts.isEmpty ?? true)
            for vocab in passage.vocab {
                let key = vocab.word.lowercased()
                let starred = srsMap[key]?.starred == true
                if !completed && !starred { continue }
                if var existing = map[key] {
                    if !existing.sourceIds.contains(passage.id) {
                        existing.sourceIds.append(passage.id)
                        existing.sourceTitles.append(passage.titleEn)
                        map[key] = existing
                    }
                } else {
                    order.append(key)
                    map[key] = PoolVocab(
                        vocab: vocab,
                        sourceIds: [passage.id],
                        sourceTitles: [passage.titleEn]
                    )
                }
            }
        }
        return order.compactMap { map[$0] }
    }

    static func countDue(pool: [PoolVocab], srsMap: [String: VocabSrsState], now: Int64 = nowMs()) -> Int {
        var count = 0
        for item in pool {
            let state = srsMap[item.id]
            if state == nil || state!.nextDueAt <= now {
                count += 1
            }
        }
        return count
    }

    static func drawSession(
        pool: [PoolVocab],
        srsMap: [String: VocabSrsState],
        size: Int,
        now: Int64 = nowMs(),
        random: () -> Double = { Double.random(in: 0..<1) }
    ) -> [PoolVocab] {
        var bag = pool
        var picked: [PoolVocab] = []
        let count = min(bag.count, max(0, size))
        for _ in 0..<count {
            let weights = bag.map { cardWeight(state: srsMap[$0.id], now: now) }
            let sum = weights.reduce(0, +)
            var cursor = random() * Double(max(1, sum))
            var index = bag.count - 1
            for n in 0..<weights.count {
                cursor -= Double(weights[n])
                if cursor < 0 {
                    index = n
                    break
                }
            }
            picked.append(bag[index])
            bag.remove(at: index)
        }
        return picked
    }
}
