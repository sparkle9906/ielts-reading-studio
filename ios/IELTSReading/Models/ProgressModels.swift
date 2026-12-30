import Foundation

enum ErrorTag: String, Codable, CaseIterable, Hashable {
    case locate
    case paraphrase
    case vocab
    case overinfer
    case trap
    case time
}

// Web JSON uses stringified numeric keys ("1", "2") for answers and errorTags.
private func decodeIntStringMap(_ raw: [String: String]) -> [Int: String] {
    var out: [Int: String] = [:]
    for (k, v) in raw {
        if let num = Int(k) { out[num] = v }
    }
    return out
}

private func encodeIntStringMap(_ map: [Int: String]) -> [String: String] {
    Dictionary(uniqueKeysWithValues: map.map { (String($0.key), $0.value) })
}

struct AttemptRecord: Codable, Hashable, Identifiable {
    var id: String
    var completedAt: String
    var answers: [Int: String]
    var elapsedSec: Int?
    var correct: Int
    var total: Int
    var errorTags: [Int: ErrorTag]

    init(
        id: String,
        completedAt: String,
        answers: [Int: String],
        elapsedSec: Int?,
        correct: Int,
        total: Int,
        errorTags: [Int: ErrorTag] = [:]
    ) {
        self.id = id
        self.completedAt = completedAt
        self.answers = answers
        self.elapsedSec = elapsedSec
        self.correct = correct
        self.total = total
        self.errorTags = errorTags
    }

    enum CodingKeys: String, CodingKey {
        case id, completedAt, answers, elapsedSec, correct, total, errorTags
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decodeIfPresent(String.self, forKey: .id) ?? UUID().uuidString
        completedAt = try c.decodeIfPresent(String.self, forKey: .completedAt) ?? ISO8601DateFormatter().string(from: Date())
        answers = decodeIntStringMap(try c.decodeIfPresent([String: String].self, forKey: .answers) ?? [:])

        if let secDouble = try? c.decodeIfPresent(Double.self, forKey: .elapsedSec) {
            elapsedSec = secDouble.isFinite ? Int(secDouble.rounded()) : nil
        } else {
            elapsedSec = nil
        }
        correct = try c.decode(Int.self, forKey: .correct)
        total = try c.decode(Int.self, forKey: .total)

        let rawTags = try c.decodeIfPresent([String: String].self, forKey: .errorTags) ?? [:]
        var parsedTags: [Int: ErrorTag] = [:]
        for (k, v) in rawTags {
            if let num = Int(k), let tag = ErrorTag(rawValue: v) {
                parsedTags[num] = tag
            }
        }
        errorTags = parsedTags
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(completedAt, forKey: .completedAt)
        try c.encode(encodeIntStringMap(answers), forKey: .answers)
        try c.encode(elapsedSec, forKey: .elapsedSec)
        try c.encode(correct, forKey: .correct)
        try c.encode(total, forKey: .total)
        let stringTags = Dictionary(uniqueKeysWithValues: errorTags.map { (String($0.key), $0.value.rawValue) })
        try c.encode(stringTags, forKey: .errorTags)
    }
}

struct ActiveAttempt: Codable, Hashable {
    var answers: [Int: String]
    var flags: [Int]
    var elapsedSec: Int
    var startedAt: String

    init(
        answers: [Int: String] = [:],
        flags: [Int] = [],
        elapsedSec: Int = 0,
        startedAt: String = ISO8601DateFormatter().string(from: Date())
    ) {
        self.answers = answers
        self.flags = flags
        self.elapsedSec = elapsedSec
        self.startedAt = startedAt
    }

    enum CodingKeys: String, CodingKey {
        case answers, flags, elapsedSec, startedAt
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        answers = decodeIntStringMap(try c.decodeIfPresent([String: String].self, forKey: .answers) ?? [:])
        flags = try c.decodeIfPresent([Int].self, forKey: .flags) ?? []
        if let sec = try? c.decodeIfPresent(Double.self, forKey: .elapsedSec) {
            elapsedSec = sec.isFinite ? max(0, Int(sec.rounded())) : 0
        } else {
            elapsedSec = 0
        }
        startedAt = try c.decodeIfPresent(String.self, forKey: .startedAt) ?? ISO8601DateFormatter().string(from: Date())
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(encodeIntStringMap(answers), forKey: .answers)
        try c.encode(flags, forKey: .flags)
        try c.encode(elapsedSec, forKey: .elapsedSec)
        try c.encode(startedAt, forKey: .startedAt)
    }
}

struct PassageProgress: Codable, Hashable {
    var active: ActiveAttempt?
    var attempts: [AttemptRecord]
    var activeClearedAt: String?

    init(active: ActiveAttempt? = nil, attempts: [AttemptRecord] = [], activeClearedAt: String? = nil) {
        self.active = active
        self.attempts = attempts
        self.activeClearedAt = activeClearedAt
    }

    enum CodingKeys: String, CodingKey {
        case active, attempts, activeClearedAt
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        active = try c.decodeIfPresent(ActiveAttempt.self, forKey: .active)
        attempts = try c.decodeIfPresent([AttemptRecord].self, forKey: .attempts) ?? []
        activeClearedAt = try c.decodeIfPresent(String.self, forKey: .activeClearedAt)
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(active, forKey: .active)
        try c.encode(attempts, forKey: .attempts)
        try c.encodeIfPresent(activeClearedAt, forKey: .activeClearedAt)
    }
}

enum HighlightColor: String, Codable, CaseIterable, Hashable {
    case yellow
    case cyan

    var label: String {
        switch self {
        case .yellow: return "黄荧光"
        case .cyan: return "青荧光"
        }
    }
}

struct PassageHighlight: Codable, Hashable, Identifiable {
    var id: String
    var paragraphLabel: String
    var start: Int
    var end: Int
    var color: HighlightColor
}

struct VocabSrsState: Codable, Hashable {
    var level: Int // 0...3
    var correctStreak: Int
    var misses: Int
    var nextDueAt: Int64 // Epoch ms (matches JS Date.now())
    var lastReviewedAt: Int64
    var starred: Bool

    static func empty() -> VocabSrsState {
        VocabSrsState(level: 0, correctStreak: 0, misses: 0, nextDueAt: 0, lastReviewedAt: 0, starred: false)
    }

    enum CodingKeys: String, CodingKey {
        case level, correctStreak, misses, nextDueAt, lastReviewedAt, starred
    }

    init(level: Int, correctStreak: Int, misses: Int, nextDueAt: Int64, lastReviewedAt: Int64, starred: Bool) {
        self.level = min(3, max(0, level))
        self.correctStreak = correctStreak
        self.misses = misses
        self.nextDueAt = nextDueAt
        self.lastReviewedAt = lastReviewedAt
        self.starred = starred
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let rawLevel = try c.decodeIfPresent(Int.self, forKey: .level) ?? 0
        level = min(3, max(0, rawLevel))
        correctStreak = try c.decodeIfPresent(Int.self, forKey: .correctStreak) ?? 0
        misses = try c.decodeIfPresent(Int.self, forKey: .misses) ?? 0
        if let due = try? c.decodeIfPresent(Double.self, forKey: .nextDueAt) {
            nextDueAt = Int64(due)
        } else {
            nextDueAt = 0
        }
        if let last = try? c.decodeIfPresent(Double.self, forKey: .lastReviewedAt) {
            lastReviewedAt = Int64(last)
        } else {
            lastReviewedAt = 0
        }
        starred = try c.decodeIfPresent(Bool.self, forKey: .starred) ?? false
    }
}
