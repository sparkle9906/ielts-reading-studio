import Foundation

enum DocImportMode: String, CaseIterable {
    case merge
    case replace

    var title: String {
        switch self {
        case .merge: return "智能合并（保留本机已有记录）"
        case .replace: return "完全覆盖（替换为备份内容）"
        }
    }
}

struct DocImportSummary {
    let passageWithProgressCount: Int
    let totalAttemptsCount: Int
    let activeCount: Int
    let passagesCount: Int
    let highlightCount: Int
    let vocabStateCount: Int
    let starredVocabCount: Int
    let hasApiKey: Bool
}

enum DocParserError: LocalizedError {
    case invalidJson(String)
    case emptyBackup

    var errorDescription: String? {
        switch self {
        case .invalidJson(let msg): return msg
        case .emptyBackup: return "JSON 中未识别到有效的学习记录或题库配置"
        }
    }
}

enum DocParser {
    private static let knownBackupKeys: Set<String> = [
        "schemaVersion", "passages", "deletedPassages", "progress", "highlights",
        "vocabSrs", "misses", "generated", "settings", "settingsUpdatedAt", "sessionSize"
    ]

    static func parseDoc(from data: Data) throws -> Doc {
        guard let rawObject = try? JSONSerialization.jsonObject(with: data) else {
            throw DocParserError.invalidJson("文件不是合法的 JSON 格式")
        }

        // Support importing a raw Passage[] JSON array directly
        if let rawArray = rawObject as? [Any] {
            var passages: [Passage] = []
            var seen = Set<String>()
            decodePassageList(rawArray, into: &passages, seen: &seen)
            if passages.isEmpty && !rawArray.isEmpty {
                throw DocParserError.emptyBackup
            }
            var doc = Doc.empty()
            doc.passages = passages
            return doc
        }

        guard let row = rawObject as? [String: Any] else {
            throw DocParserError.invalidJson("文件不是合法的 JSON 对象或题库数组")
        }

        if Set(row.keys).isDisjoint(with: knownBackupKeys) {
            throw DocParserError.emptyBackup
        }

        let empty = Doc.empty()
        var progress: [String: PassageProgress] = [:]
        if let rawProgress = row["progress"] as? [String: Any] {
            for (id, item) in rawProgress {
                if let parsed = parsePassageProgress(id: id, value: item) {
                    progress[id] = parsed
                }
            }
        }

        var passages: [Passage] = []
        var seenPassageIds = Set<String>()
        if let rawPassages = row["passages"] as? [Any] {
            decodePassageList(rawPassages, into: &passages, seen: &seenPassageIds)
        }
        if let rawGen = row["generated"] as? [Any] {
            decodePassageList(rawGen, into: &passages, seen: &seenPassageIds)
        }

        let sessionSize = (row["sessionSize"] as? NSNumber).map { max(1, $0.intValue) } ?? empty.sessionSize
        var deletedPassages: [String: Int64] = [:]
        if let rawDeleted = row["deletedPassages"] as? [String: Any] {
            for (k, v) in rawDeleted {
                if let num = (v as? NSNumber)?.int64Value, num > 0 {
                    deletedPassages[k] = num
                }
            }
        }

        return Doc(
            schemaVersion: 2,
            progress: progress,
            highlights: parseHighlights(row["highlights"]),
            vocabSrs: parseVocabSrs(row: row),
            sessionSize: sessionSize,
            settings: parseSettings(row["settings"], defaults: empty.settings),
            settingsUpdatedAt: (row["settingsUpdatedAt"] as? NSNumber)?.int64Value ?? 0,
            passages: passages,
            deletedPassages: deletedPassages
        )
    }

    static func summarize(_ doc: Doc) -> DocImportSummary {
        let attemptsCount = doc.progress.values.reduce(0) { $0 + $1.attempts.count }
        let activeCount = doc.progress.values.filter { $0.active != nil }.count
        let highlightCount = doc.highlights.values.reduce(0) { $0 + $1.count }
        let starredCount = doc.vocabSrs.values.filter { $0.starred }.count
        return DocImportSummary(
            passageWithProgressCount: doc.progress.filter { !$0.value.attempts.isEmpty || $0.value.active != nil }.count,
            totalAttemptsCount: attemptsCount,
            activeCount: activeCount,
            passagesCount: doc.passages.count,
            highlightCount: highlightCount,
            vocabStateCount: doc.vocabSrs.count,
            starredVocabCount: starredCount,
            hasApiKey: !doc.settings.apiKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        )
    }

    private static func decodePassageList(_ array: [Any], into out: inout [Passage], seen: inout Set<String>) {
        let decoder = JSONDecoder()
        for item in array {
            if let itemData = try? JSONSerialization.data(withJSONObject: item),
               let p = try? decoder.decode(Passage.self, from: itemData),
               !seen.contains(p.id) {
                seen.insert(p.id)
                out.append(p)
            }
        }
    }

    private static func parseAnswers(_ value: Any?) -> [Int: String] {
        guard let dict = value as? [String: Any] else { return [:] }
        var out: [Int: String] = [:]
        for (k, v) in dict {
            if let qNum = Int(k), let text = v as? String {
                out[qNum] = text
            }
        }
        return out
    }

    private static func parseErrorTags(_ value: Any?) -> [Int: ErrorTag] {
        guard let dict = value as? [String: Any] else { return [:] }
        var out: [Int: ErrorTag] = [:]
        for (k, v) in dict {
            if let qNum = Int(k), let raw = v as? String, let tag = ErrorTag(rawValue: raw) {
                out[qNum] = tag
            }
        }
        return out
    }

    private static func parseAttemptRecord(_ value: Any, index: Int) -> AttemptRecord? {
        guard let row = value as? [String: Any],
              let correct = (row["correct"] as? NSNumber)?.intValue,
              let total = (row["total"] as? NSNumber)?.intValue else {
            return nil
        }
        let id = (row["id"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "att-\(index)"
        let completedAt = (row["completedAt"] as? String).flatMap { $0.isEmpty ? nil : $0 }
            ?? ISO8601DateFormatter().string(from: Date())
        let elapsedSec = (row["elapsedSec"] as? NSNumber).map { Int($0.doubleValue.rounded()) }
        return AttemptRecord(
            id: id,
            completedAt: completedAt,
            answers: parseAnswers(row["answers"]),
            elapsedSec: elapsedSec,
            correct: correct,
            total: total,
            errorTags: parseErrorTags(row["errorTags"])
        )
    }

    private static func parseActiveAttempt(_ value: Any?) -> ActiveAttempt? {
        guard let row = value as? [String: Any] else { return nil }
        let flags = (row["flags"] as? [Any])?.compactMap { ($0 as? NSNumber)?.intValue } ?? []
        let elapsed = (row["elapsedSec"] as? NSNumber)?.intValue ?? 0
        let startedAt = (row["startedAt"] as? String) ?? ISO8601DateFormatter().string(from: Date())
        return ActiveAttempt(
            answers: parseAnswers(row["answers"]),
            flags: flags,
            elapsedSec: max(0, elapsed),
            startedAt: startedAt
        )
    }

    private static func parsePassageProgress(id: String, value: Any) -> PassageProgress? {
        guard let row = value as? [String: Any] else { return nil }
        if row.keys.contains("attempts") || row.keys.contains("active") {
            let attempts = (row["attempts"] as? [Any])?.enumerated().compactMap {
                parseAttemptRecord($0.element, index: $0.offset)
            } ?? []
            let active = (row["active"] is NSNull) ? nil : parseActiveAttempt(row["active"])
            let activeClearedAt = (row["activeClearedAt"] as? String).flatMap { $0.isEmpty ? nil : $0 }
            return PassageProgress(active: active, attempts: attempts, activeClearedAt: activeClearedAt)
        }

        // v1 legacy migration
        guard let status = row["status"] as? String else { return nil }
        switch status {
        case "unread":
            return PassageProgress(active: nil, attempts: [])
        case "in-progress":
            let elapsed = (row["elapsedSec"] as? NSNumber)?.intValue ?? 0
            return PassageProgress(
                active: ActiveAttempt(
                    answers: parseAnswers(row["answers"]),
                    flags: [],
                    elapsedSec: max(0, elapsed),
                    startedAt: ISO8601DateFormatter().string(from: Date())
                ),
                attempts: []
            )
        case "completed":
            guard let correct = (row["correct"] as? NSNumber)?.intValue,
                  let total = (row["total"] as? NSNumber)?.intValue else {
                return nil
            }
            let elapsed = (row["elapsedSec"] as? NSNumber).map { Int($0.doubleValue.rounded()) }
            let completedAt = id.count >= 10 && id.prefix(10).range(of: #"^\d{4}-\d{2}-\d{2}$"#, options: .regularExpression) != nil
                ? String(id.prefix(10))
                : ISO8601DateFormatter().string(from: Date())
            return PassageProgress(
                active: nil,
                attempts: [
                    AttemptRecord(
                        id: "migrated-\(id)",
                        completedAt: completedAt,
                        answers: parseAnswers(row["answers"]),
                        elapsedSec: elapsed,
                        correct: correct,
                        total: total,
                        errorTags: [:]
                    )
                ]
            )
        default:
            return nil
        }
    }

    private static func parseHighlights(_ value: Any?) -> [String: [PassageHighlight]] {
        guard let dict = value as? [String: Any] else { return [:] }
        var out: [String: [PassageHighlight]] = [:]
        for (passageId, items) in dict {
            guard let list = items as? [Any] else { continue }
            var valid: [PassageHighlight] = []
            for item in list {
                guard let r = item as? [String: Any],
                      let id = r["id"] as? String,
                      let paragraphLabel = r["paragraphLabel"] as? String,
                      let start = (r["start"] as? NSNumber)?.intValue,
                      let end = (r["end"] as? NSNumber)?.intValue,
                      end > start,
                      let rawColor = r["color"] as? String,
                      let color = HighlightColor(rawValue: rawColor) else {
                    continue
                }
                valid.append(PassageHighlight(id: id, paragraphLabel: paragraphLabel, start: start, end: end, color: color))
            }
            if !valid.isEmpty { out[passageId] = valid }
        }
        return out
    }

    private static func parseVocabSrs(row: [String: Any]) -> [String: VocabSrsState] {
        var out: [String: VocabSrsState] = [:]
        if let srsDict = row["vocabSrs"] as? [String: Any] {
            for (word, item) in srsDict {
                guard let r = item as? [String: Any] else { continue }
                let level = (r["level"] as? NSNumber)?.intValue ?? 0
                out[word.lowercased()] = VocabSrsState(
                    level: min(3, max(0, level)),
                    correctStreak: (r["correctStreak"] as? NSNumber)?.intValue ?? 0,
                    misses: (r["misses"] as? NSNumber)?.intValue ?? 0,
                    nextDueAt: (r["nextDueAt"] as? NSNumber)?.int64Value ?? 0,
                    lastReviewedAt: (r["lastReviewedAt"] as? NSNumber)?.int64Value ?? 0,
                    starred: (r["starred"] as? Bool) ?? false
                )
            }
            return out
        }

        if let missesDict = row["misses"] as? [String: Any] {
            for (word, val) in missesDict {
                if let misses = (val as? NSNumber)?.intValue, misses > 0 {
                    out[word.lowercased()] = VocabSrsState(
                        level: 0,
                        correctStreak: 0,
                        misses: misses,
                        nextDueAt: 0,
                        lastReviewedAt: 0,
                        starred: false
                    )
                }
            }
        }
        return out
    }

    private static func parseNonEmptySetting(_ raw: String?, fallback: String) -> String {
        let trimmed = (raw ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let stripped = trimmed.hasSuffix("/") ? String(trimmed.dropLast()) : trimmed
        return stripped.isEmpty ? fallback : trimmed
    }

    private static func parseProviderProfiles(
        _ rawProfiles: Any?,
        activeProvider: AIProvider,
        fallbackProfile: AIProviderProfile
    ) -> [String: AIProviderProfile] {
        var profiles: [String: AIProviderProfile] = [:]
        if let map = rawProfiles as? [String: Any] {
            for provider in AIProvider.allCases {
                guard let entry = map[provider.rawValue] as? [String: Any] else { continue }
                profiles[provider.rawValue] = AIProviderProfile(
                    apiBase: (entry["apiBase"] as? String) ?? "",
                    model: (entry["model"] as? String) ?? "",
                    apiKey: (entry["apiKey"] as? String) ?? "",
                    apiMode: (entry["apiMode"] as? String).flatMap(ApiMode.init(rawValue:)) ?? .auto,
                    reasoningEffort: (entry["reasoningEffort"] as? String).flatMap(ReasoningEffort.init(rawValue:)) ?? .auto
                )
            }
        }
        if profiles[activeProvider.rawValue] == nil {
            profiles[activeProvider.rawValue] = fallbackProfile
        }
        return profiles
    }

    private static func parseSettings(_ value: Any?, defaults: Settings) -> Settings {
        guard let r = value as? [String: Any] else { return defaults }
        let fontSize = (r["fontSize"] as? String).flatMap(FontSizePreference.init(rawValue:)) ?? defaults.fontSize
        let apiMode = (r["apiMode"] as? String).flatMap(ApiMode.init(rawValue:)) ?? defaults.apiMode
        let reasoningEffort = (r["reasoningEffort"] as? String).flatMap(ReasoningEffort.init(rawValue:)) ?? defaults.reasoningEffort
        let aiRoute = (r["aiRoute"] as? String).flatMap(AIRouteMode.init(rawValue:)) ?? defaults.aiRoute
        let accent = (r["accent"] as? String).flatMap(Accent.init(rawValue:)) ?? defaults.accent
        let apiKey = (r["apiKey"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? defaults.apiKey
        let showTimer = (r["showTimer"] as? Bool) ?? defaults.showTimer

        var bot = defaults.bot
        if let b = r["bot"] as? [String: Any] {
            if let en = b["enabled"] as? Bool { bot.enabled = en }
            if let pt = b["pushTime"] as? String, pt.range(of: #"^\d{2}:\d{2}$"#, options: .regularExpression) != nil {
                bot.pushTime = pt
            }
            if let tz = b["timezone"] as? String, !tz.isEmpty { bot.timezone = tz }
            if let cid = b["chatId"] as? String { bot.chatId = cid }
        }

        let explicitProvider = (r["aiProvider"] as? String).flatMap(AIProvider.init(rawValue:))
        let rawBase = r["apiBase"] as? String
        let rawModel = r["model"] as? String
        let apiBase = (explicitProvider == nil ? nil : rawBase?.trimmingCharacters(in: .whitespacesAndNewlines))
            ?? parseNonEmptySetting(rawBase, fallback: defaults.apiBase)
        let model = (explicitProvider == nil ? nil : rawModel?.trimmingCharacters(in: .whitespacesAndNewlines))
            ?? parseNonEmptySetting(rawModel, fallback: defaults.model)
        let parsedProvider = explicitProvider ?? AIClient.detectProvider(apiBase: apiBase)
        let profiles = parseProviderProfiles(
            r["providerProfiles"],
            activeProvider: parsedProvider,
            fallbackProfile: AIProviderProfile(
                apiBase: apiBase,
                model: model,
                apiKey: apiKey,
                apiMode: apiMode,
                reasoningEffort: reasoningEffort
            )
        )

        return Settings(
            apiBase: apiBase,
            model: model,
            apiKey: apiKey,
            apiMode: apiMode,
            reasoningEffort: reasoningEffort,
            aiProvider: parsedProvider,
            aiRoute: aiRoute,
            providerProfiles: profiles,
            fontSize: fontSize,
            showTimer: showTimer,
            accent: accent,
            bot: bot
        )
    }
}
