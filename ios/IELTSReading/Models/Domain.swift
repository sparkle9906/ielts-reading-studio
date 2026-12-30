import Foundation

struct Doc: Codable, Hashable {
    var schemaVersion: Int
    var progress: [String: PassageProgress]
    var highlights: [String: [PassageHighlight]]
    var vocabSrs: [String: VocabSrsState]
    var sessionSize: Int
    var settings: Settings
    var settingsUpdatedAt: Int64
    var passages: [Passage]
    var deletedPassages: [String: Int64]

    static func empty() -> Doc {
        Doc(
            schemaVersion: 2,
            progress: [:],
            highlights: [:],
            vocabSrs: [:],
            sessionSize: 10,
            settings: .default(),
            settingsUpdatedAt: 0,
            passages: [],
            deletedPassages: [:]
        )
    }

    enum CodingKeys: String, CodingKey {
        case schemaVersion, progress, highlights, vocabSrs, sessionSize, settings, settingsUpdatedAt, passages, generated, deletedPassages
    }

    init(
        schemaVersion: Int = 2,
        progress: [String: PassageProgress] = [:],
        highlights: [String: [PassageHighlight]] = [:],
        vocabSrs: [String: VocabSrsState] = [:],
        sessionSize: Int = 10,
        settings: Settings = .default(),
        settingsUpdatedAt: Int64 = 0,
        passages: [Passage] = [],
        deletedPassages: [String: Int64] = [:]
    ) {
        self.schemaVersion = schemaVersion
        self.progress = progress
        self.highlights = highlights
        self.vocabSrs = vocabSrs
        self.sessionSize = max(1, sessionSize)
        self.settings = settings
        self.settingsUpdatedAt = settingsUpdatedAt
        self.passages = passages
        self.deletedPassages = deletedPassages
    }

    init(from decoder: Decoder) throws {
        let d = Doc.empty()
        let c = try decoder.container(keyedBy: CodingKeys.self)
        schemaVersion = 2
        progress = (try? c.decodeIfPresent([String: PassageProgress].self, forKey: .progress)) ?? d.progress
        highlights = (try? c.decodeIfPresent([String: [PassageHighlight]].self, forKey: .highlights)) ?? d.highlights
        let rawSrs = (try? c.decodeIfPresent([String: VocabSrsState].self, forKey: .vocabSrs)) ?? [:]
        var normalizedSrs: [String: VocabSrsState] = [:]
        for (k, v) in rawSrs {
            normalizedSrs[k.lowercased()] = v
        }
        vocabSrs = normalizedSrs
        let rawSize = try c.decodeIfPresent(Int.self, forKey: .sessionSize) ?? d.sessionSize
        sessionSize = max(1, rawSize)
        settings = (try? c.decodeIfPresent(Settings.self, forKey: .settings)) ?? d.settings
        if let ts = try? c.decodeIfPresent(Double.self, forKey: .settingsUpdatedAt) {
            settingsUpdatedAt = Int64(ts)
        } else {
            settingsUpdatedAt = 0
        }

        let mainPassages = (try? c.decodeIfPresent([Passage].self, forKey: .passages)) ?? []
        let legacyGen = (try? c.decodeIfPresent([Passage].self, forKey: .generated)) ?? []
        var merged: [Passage] = []
        var seen = Set<String>()
        for item in mainPassages + legacyGen where !seen.contains(item.id) {
            seen.insert(item.id)
            merged.append(item)
        }
        passages = merged

        if let rawDeleted = try? c.decodeIfPresent([String: Double].self, forKey: .deletedPassages) {
            var map: [String: Int64] = [:]
            for (k, v) in rawDeleted where v > 0 {
                map[k] = Int64(v)
            }
            deletedPassages = map
        } else {
            deletedPassages = [:]
        }
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(schemaVersion, forKey: .schemaVersion)
        try c.encode(progress, forKey: .progress)
        try c.encode(highlights, forKey: .highlights)
        try c.encode(vocabSrs, forKey: .vocabSrs)
        try c.encode(sessionSize, forKey: .sessionSize)
        try c.encode(settings, forKey: .settings)
        try c.encode(settingsUpdatedAt, forKey: .settingsUpdatedAt)
        try c.encode(passages, forKey: .passages)
        try c.encode(deletedPassages, forKey: .deletedPassages)
    }
}
