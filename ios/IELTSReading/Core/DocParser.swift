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
    private static let staleBases: Set<String> = []
    private static let staleModels: Set<String> = []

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

        // Verify this actually looks like an IELTS backup object
        let knownKeys: Set<String> = ["schemaVersion", "passages", "deletedPassages", "progress", "highlights", "vocabSrs", "misses", "generated", "settings", "settingsUpdatedAt", "sessionSize"]
        if Set(row.keys).isDisjoint(with: knownKeys) {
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

        let highlights = parseHighlights(row["highlights"])
        let vocabSrs = parseVocabSrs(row: row)

        let sessionSize: Int = {
            if let num = row["sessionSize"] as? NSNumber {
                return max(1, num.intValue)
            }
            return empty.sessionSize
        }()

        let settings = parseSettings(row["settings"], defaults: empty.settings)
        let settingsUpdatedAt = (row["settingsUpdatedAt"] as? NSNumber)?.int64Value ?? 0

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
            highlights: highlights,
            vocabSrs: vocabSrs,
            sessionSize: sessionSize,
            settings: settings,
            settingsUpdatedAt: settingsUpdatedAt,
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
        var result = current

        // Merge deletion tombstones (keep max timestamp per deleted passage id)
        var deletedPassages = current.deletedPassages
        for (id, ts) in incoming.deletedPassages {
            deletedPassages[id] = max(deletedPassages[id] ?? 0, ts)
        }
        result.deletedPassages = deletedPassages

        // Merge passages by id, skipping tombstoned ids and preserving non-empty option/stem translations
        var indexById: [String: Int] = [:]
        var mergedPassages: [Passage] = []
        for passage in current.passages + incoming.passages {
            if deletedPassages[passage.id] != nil { continue }
            if let existingIdx = indexById[passage.id] {
                mergedPassages[existingIdx] = mergePassageTranslations(
                    primary: mergedPassages[existingIdx],
                    fallback: passage
                )
                continue
            }
            indexById[passage.id] = mergedPassages.count
            mergedPassages.append(passage)
        }
        result.passages = mergedPassages

        // Merge progress (canonicalize seed-*/seeded-* to avoid duplicates, union errorTags, re-grade & drop stale active)
        func canonicalAttemptKey(_ attemptId: String, passageId: String) -> String {
            if attemptId == "seed-\(passageId)" || attemptId == "seeded-\(passageId)" {
                return "seeded-\(passageId)"
            }
            return attemptId
        }

        let passageById = Dictionary(uniqueKeysWithValues: mergedPassages.map { ($0.id, $0) })
        let allProgressIds = Set(current.progress.keys).union(incoming.progress.keys)
        var mergedProgress: [String: PassageProgress] = [:]

        for passageId in allProgressIds {
            if deletedPassages[passageId] != nil { continue }
            let curEntry = current.progress[passageId] ?? PassageProgress()
            let incEntry = incoming.progress[passageId] ?? PassageProgress()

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

            if let passage = passageById[passageId] {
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

            var pickedActive: ActiveAttempt?
            switch (curEntry.active, incEntry.active) {
            case (nil, let r): pickedActive = r
            case (let l, nil): pickedActive = l
            case (let l?, let r?):
                let lStart = parseTimestampMs(l.startedAt)
                let rStart = parseTimestampMs(r.startedAt)
                if rStart > lStart {
                    pickedActive = r
                } else if lStart > rStart {
                    pickedActive = l
                } else {
                    let lScore = (l.answers.count, l.elapsedSec)
                    let rScore = (r.answers.count, r.elapsedSec)
                    pickedActive = rScore > lScore ? r : l
                }
            }

            if let active = pickedActive, clearedMs > 0, parseTimestampMs(active.startedAt) <= clearedMs {
                pickedActive = nil
            }

            mergedProgress[passageId] = PassageProgress(
                active: pickedActive,
                attempts: attempts,
                activeClearedAt: newerClearedAt
            )
        }
        result.progress = mergedProgress

        // Merge highlights by id
        for (passageId, incList) in incoming.highlights {
            var curList = result.highlights[passageId] ?? []
            var seenIds = Set(curList.map { $0.id })
            for h in incList where !seenIds.contains(h.id) {
                curList.append(h)
                seenIds.insert(h.id)
            }
            if !curList.isEmpty {
                result.highlights[passageId] = curList
            }
        }

        // Drop progress & highlights for tombstoned passages
        for deletedId in deletedPassages.keys {
            result.progress.removeValue(forKey: deletedId)
            result.highlights.removeValue(forKey: deletedId)
        }

        // Merge vocabSrs: prefer newer lastReviewedAt, OR starred flags
        for (word, incState) in incoming.vocabSrs {
            let key = word.lowercased()
            if let curState = result.vocabSrs[key] {
                let newer = incState.lastReviewedAt >= curState.lastReviewedAt ? incState : curState
                var merged = newer
                merged.starred = curState.starred || incState.starred
                merged.misses = max(curState.misses, incState.misses)
                result.vocabSrs[key] = merged
            } else {
                result.vocabSrs[key] = incState
            }
        }

        // Merge settings by settingsUpdatedAt timestamp, preserving per-provider profiles
        let incomingWins = incoming.settingsUpdatedAt > current.settingsUpdatedAt
        var winner = incomingWins ? incoming.settings : current.settings
        let loser = incomingWins ? current.settings : incoming.settings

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
            } else if let w = wProf {
                mergedProfiles[key] = w
            } else if let l = lProf {
                mergedProfiles[key] = l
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
        result.settings = winner
        result.settingsUpdatedAt = max(current.settingsUpdatedAt, incoming.settingsUpdatedAt)
        result.sessionSize = incomingWins ? incoming.sessionSize : current.sessionSize

        return result
    }

    private static func stripThinkBlocks(_ text: String) -> String {
        var out = text
        for pattern in [#"(?is)<think>[\s\S]*?</think>"#, #"(?is)<thought>[\s\S]*?</thought>"#] {
            if let regex = try? NSRegularExpression(pattern: pattern) {
                let range = NSRange(out.startIndex..., in: out)
                out = regex.stringByReplacingMatches(in: out, range: range, withTemplate: "")
            }
        }
        return out.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private static func repairJsonText(_ input: String) -> String {
        var escapedLines = ""
        var inString = false
        var escaped = false
        for ch in input {
            if inString {
                if escaped {
                    escapedLines.append(ch)
                    escaped = false
                } else if ch == "\\" {
                    escapedLines.append(ch)
                    escaped = true
                } else if ch == "\"" {
                    escapedLines.append(ch)
                    inString = false
                } else if ch == "\n" {
                    escapedLines.append("\\n")
                } else if ch == "\r" {
                    escapedLines.append("\\r")
                } else if ch == "\t" {
                    escapedLines.append("\\t")
                } else {
                    escapedLines.append(ch)
                }
            } else {
                if ch == "\"" { inString = true }
                escapedLines.append(ch)
            }
        }

        var result = ""
        inString = false
        escaped = false
        let chars = Array(escapedLines)
        var i = 0
        while i < chars.count {
            let ch = chars[i]
            if inString {
                result.append(ch)
                if escaped {
                    escaped = false
                } else if ch == "\\" {
                    escaped = true
                } else if ch == "\"" {
                    inString = false
                }
                i += 1
                continue
            }
            if ch == "\"" {
                inString = true
                result.append(ch)
                i += 1
                continue
            }
            if ch == "," {
                var j = i + 1
                while j < chars.count && chars[j].isWhitespace {
                    j += 1
                }
                if j < chars.count && (chars[j] == "}" || chars[j] == "]") {
                    i += 1
                    continue
                }
            }
            result.append(ch)
            i += 1
        }
        return result
    }

    private static func tryParseJsonCandidate(_ candidate: String) -> Any? {
        let trimmed = candidate.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        for attempt in [trimmed, repairJsonText(trimmed)] {
            guard let data = attempt.data(using: .utf8),
                  var obj = try? JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed]) else {
                continue
            }
            if let innerStr = obj as? String {
                let innerTrim = innerStr.trimmingCharacters(in: .whitespacesAndNewlines)
                if (innerTrim.hasPrefix("{") || innerTrim.hasPrefix("[")),
                   let innerData = innerTrim.data(using: .utf8),
                   let innerObj = try? JSONSerialization.jsonObject(with: innerData) {
                    obj = innerObj
                }
            }
            if obj is [String: Any] || obj is [Any] {
                return obj
            }
        }
        return nil
    }

    private static func scanBalancedJsonObjects(_ text: String) -> [String] {
        var candidates: [String] = []
        var depth = 0
        var startIdx: String.Index?
        var inString = false
        var escaped = false

        var idx = text.startIndex
        while idx < text.endIndex {
            let ch = text[idx]
            if inString {
                if escaped {
                    escaped = false
                } else if ch == "\\" {
                    escaped = true
                } else if ch == "\"" {
                    inString = false
                }
            } else {
                if ch == "\"" {
                    inString = true
                } else if ch == "{" {
                    if depth == 0 { startIdx = idx }
                    depth += 1
                } else if ch == "}", depth > 0 {
                    depth -= 1
                    if depth == 0, let s = startIdx {
                        candidates.append(String(text[s...idx]))
                        startIdx = nil
                    }
                }
            }
            idx = text.index(after: idx)
        }
        return candidates
    }

    private static func looksLikePassageObject(_ val: Any) -> Bool {
        guard let dict = val as? [String: Any] else { return false }
        return dict["paragraphs"] != nil || dict["groups"] != nil || dict["titleEn"] != nil || dict["passage"] != nil
    }

    static func extractJsonObject(from text: String) throws -> Any {
        let cleaned = stripThinkBlocks(text)
        var pool: [String] = []

        if let regex = try? NSRegularExpression(pattern: "```(?:json)?\\s*([\\s\\S]*?)```", options: [.caseInsensitive]) {
            let nsRange = NSRange(cleaned.startIndex..., in: cleaned)
            for match in regex.matches(in: cleaned, range: nsRange) {
                if let r = Range(match.range(at: 1), in: cleaned) {
                    let block = String(cleaned[r]).trimmingCharacters(in: .whitespacesAndNewlines)
                    if !block.isEmpty { pool.append(block) }
                }
            }
        }

        pool.append(cleaned)
        pool.append(contentsOf: scanBalancedJsonObjects(cleaned))

        if let start = cleaned.firstIndex(of: "{"),
           let end = cleaned.lastIndex(of: "}"),
           end > start {
            pool.append(String(cleaned[start...end]))
        }

        var firstParsed: Any?
        for candidate in pool {
            guard let obj = tryParseJsonCandidate(candidate) else { continue }
            if looksLikePassageObject(obj) { return obj }
            if firstParsed == nil { firstParsed = obj }
        }
        if let firstParsed { return firstParsed }

        let snippet = cleaned.replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression).prefix(100)
        if snippet.isEmpty {
            throw DocParserError.invalidJson("模型返回内容为空或不是合法的 JSON 格式")
        }
        throw DocParserError.invalidJson("模型返回内容不是合法的 JSON 格式（开头：\(snippet)）")
    }

    private static func parseTimestampMs(_ raw: String?) -> Int64 {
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

    private static func firstNonEmptyString(_ dict: [String: Any], keys: [String]) -> String? {
        for key in keys {
            if let val = dict[key] as? String {
                let trimmed = val.trimmingCharacters(in: .whitespacesAndNewlines)
                if !trimmed.isEmpty { return trimmed }
            }
        }
        return nil
    }

    private static func unwrapModelPassageDict(_ rawObj: Any) -> [String: Any]? {
        if let arr = rawObj as? [Any], let first = arr.first {
            return unwrapModelPassageDict(first)
        }
        guard let dict = rawObj as? [String: Any] else { return nil }
        for wrapperKey in ["passage", "data", "result", "output"] {
            if let inner = dict[wrapperKey] as? [String: Any],
               inner["paragraphs"] != nil || inner["groups"] != nil {
                return inner
            }
        }
        return dict
    }

    private static func normalizeModelDifficulty(_ raw: Any?) -> String {
        if let num = raw as? NSNumber {
            if num.intValue == 1 { return "passage-1" }
            if num.intValue == 3 { return "passage-3" }
            return "passage-2"
        }
        guard let str = raw as? String else { return "passage-2" }
        let norm = str.trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()
            .replacingOccurrences(of: #"[_\s]+"#, with: "-", options: .regularExpression)
        if Difficulty(rawValue: norm) != nil { return norm }
        if norm.hasSuffix("1") || norm.contains("p1") || norm.contains("easy") { return "passage-1" }
        if norm.hasSuffix("3") || norm.contains("p3") || norm.contains("hard") { return "passage-3" }
        return "passage-2"
    }

    private static func letterFromIndex(_ idx: Int) -> String {
        let scalar = UnicodeScalar(65 + (idx % 26)) ?? UnicodeScalar(65)!
        return String(scalar)
    }

    private static func extractParagraphLabel(_ raw: Any?, fallbackIndex: Int) -> String {
        if let s = raw as? String {
            let trimmed = s.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty {
                if let regex = try? NSRegularExpression(pattern: #"^(?:Paragraph\s+)?([A-Z])$"#, options: [.caseInsensitive]),
                   let m = regex.firstMatch(in: trimmed, range: NSRange(trimmed.startIndex..., in: trimmed)),
                   let r = Range(m.range(at: 1), in: trimmed) {
                    return String(trimmed[r]).uppercased()
                }
                if let num = Int(trimmed), num >= 1, num <= 26 {
                    return letterFromIndex(num - 1)
                }
                return trimmed
            }
        } else if let n = raw as? NSNumber, n.intValue >= 1, n.intValue <= 26 {
            return letterFromIndex(n.intValue - 1)
        }
        return letterFromIndex(fallbackIndex)
    }

    private static func normalizeModelParagraphs(_ raw: Any?) -> [[String: Any]] {
        if let dict = raw as? [String: Any] {
            return dict.keys.sorted().enumerated().compactMap { idx, key in
                let val = dict[key]
                let fallback = key.trimmingCharacters(in: .whitespacesAndNewlines)
                let label = fallback.isEmpty ? letterFromIndex(idx) : fallback
                if let str = val as? String {
                    return ["label": label, "en": str.trimmingCharacters(in: .whitespacesAndNewlines), "zh": ""]
                }
                if let obj = val as? [String: Any] {
                    let en = firstNonEmptyString(obj, keys: ["en", "text", "content", "body", "english", "enText"]) ?? ""
                    let zh = firstNonEmptyString(obj, keys: ["zh", "translation", "zhText", "chinese", "cn"]) ?? ""
                    let lbl = firstNonEmptyString(obj, keys: ["label", "id", "letter", "paragraph", "name"]) ?? label
                    return ["label": lbl, "en": en, "zh": zh]
                }
                return nil
            }
        }
        guard let arr = raw as? [Any] else { return [] }
        var out: [[String: Any]] = []
        for (idx, item) in arr.enumerated() {
            if let str = item as? String {
                let trimmed = str.trimmingCharacters(in: .whitespacesAndNewlines)
                if let regex = try? NSRegularExpression(pattern: #"^\s*(?:Paragraph\s+)?([A-Z])[.:)\]]\s+([\s\S]+)$"#, options: [.caseInsensitive]),
                   let m = regex.firstMatch(in: trimmed, range: NSRange(trimmed.startIndex..., in: trimmed)),
                   let r1 = Range(m.range(at: 1), in: trimmed),
                   let r2 = Range(m.range(at: 2), in: trimmed) {
                    out.append([
                        "label": String(trimmed[r1]).uppercased(),
                        "en": String(trimmed[r2]).trimmingCharacters(in: .whitespacesAndNewlines),
                        "zh": ""
                    ])
                } else {
                    out.append(["label": letterFromIndex(idx), "en": trimmed, "zh": ""])
                }
            } else if let row = item as? [String: Any] {
                let rawLabel = row["label"] ?? row["id"] ?? row["letter"] ?? row["paragraph"] ?? row["name"] ?? row["heading"]
                let label = extractParagraphLabel(rawLabel, fallbackIndex: idx)
                let en = firstNonEmptyString(row, keys: ["en", "text", "content", "body", "english", "enText"]) ?? ""
                let zh = firstNonEmptyString(row, keys: ["zh", "translation", "zhText", "chinese", "cn"]) ?? ""
                out.append(["label": label, "en": en, "zh": zh])
            }
        }
        return out
    }

    private static func normalizeModelKind(_ raw: Any?) -> String {
        guard let str = raw as? String else { return "completion" }
        let k = str.trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()
            .replacingOccurrences(of: #"[_\s/]+"#, with: "-", options: .regularExpression)
        if QuestionKind(rawValue: k) != nil { return k }
        if k.contains("true") || k == "tfng" || k == "t-f-ng" { return "true-false" }
        if k.contains("yes") || k == "ynng" || k == "y-n-ng" { return "yes-no" }
        if k.contains("heading") { return "headings" }
        if k.contains("info") { return "information" }
        if k.contains("feature") { return "features" }
        if k.contains("choice") || k == "mcq" { return "choice" }
        if k.contains("complet") || k.contains("summary") || k.contains("blank") || k.contains("fill") { return "completion" }
        return k
    }

    private static func normalizeModelOptions(_ raw: Any?) -> [[String: Any]]? {
        guard let arr = raw as? [Any] else { return nil }
        var out: [[String: Any]] = []
        for (idx, item) in arr.enumerated() {
            if let str = item as? String {
                let trimmed = str.trimmingCharacters(in: .whitespacesAndNewlines)
                if let regex = try? NSRegularExpression(pattern: #"^\s*([A-Za-z0-9ivxIVX]+)[.:)\]]\s+(.+)$"#),
                   let m = regex.firstMatch(in: trimmed, range: NSRange(trimmed.startIndex..., in: trimmed)),
                   let r1 = Range(m.range(at: 1), in: trimmed),
                   let r2 = Range(m.range(at: 2), in: trimmed) {
                    out.append(["id": String(trimmed[r1]), "en": String(trimmed[r2]).trimmingCharacters(in: .whitespacesAndNewlines), "zh": ""])
                } else {
                    out.append(["id": letterFromIndex(idx), "en": trimmed, "zh": ""])
                }
            } else if let row = item as? [String: Any] {
                let id: String
                if let s = row["id"] as? String, !s.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    id = s.trimmingCharacters(in: .whitespacesAndNewlines)
                } else if let n = row["id"] as? NSNumber {
                    id = n.stringValue
                } else {
                    id = firstNonEmptyString(row, keys: ["label", "key", "letter"]) ?? letterFromIndex(idx)
                }
                let en = firstNonEmptyString(row, keys: ["en", "text", "label", "content"]) ?? id
                let zh = firstNonEmptyString(row, keys: ["zh", "translation", "chinese", "cn"]) ?? ""
                out.append(["id": id, "en": en, "zh": zh])
            }
        }
        return out
    }

    private static func normalizeModelGroups(_ raw: Any?) -> [[String: Any]] {
        guard let arr = raw as? [Any] else { return [] }
        var seqNumber = 1
        var out: [[String: Any]] = []
        for gItem in arr {
            guard let g = gItem as? [String: Any] else { continue }
            var nextG: [String: Any] = [:]
            nextG["kind"] = normalizeModelKind(g["kind"])
            if let b = g["reuse"] as? Bool {
                nextG["reuse"] = b
            } else if let s = g["reuse"] as? String {
                nextG["reuse"] = (s.lowercased() == "true")
            } else {
                nextG["reuse"] = false
            }

            if let lim = g["wordLimit"] as? NSNumber {
                nextG["wordLimit"] = lim.intValue
            } else if let limStr = g["wordLimit"] as? String, let parsed = Int(limStr.trimmingCharacters(in: .whitespacesAndNewlines)) {
                nextG["wordLimit"] = parsed
            }
            if let opts = normalizeModelOptions(g["options"]) {
                nextG["options"] = opts
            }

            let rawQs = g["questions"] as? [Any] ?? []
            var questions: [[String: Any]] = []
            for qItem in rawQs {
                guard let q = qItem as? [String: Any] else { continue }
                var nextQ: [String: Any] = [:]
                let number: Int
                if let n = q["number"] as? NSNumber {
                    number = n.intValue
                } else if let s = q["number"] as? String, let parsed = Int(s.trimmingCharacters(in: .whitespacesAndNewlines)) {
                    number = parsed
                } else {
                    number = seqNumber
                }
                seqNumber = number + 1
                nextQ["number"] = number
                nextQ["stemEn"] = firstNonEmptyString(q, keys: ["stemEn", "stem", "question", "text", "prompt"]) ?? "Question \(number)"
                nextQ["stemZh"] = firstNonEmptyString(q, keys: ["stemZh", "translation", "zh", "stem_zh"]) ?? ""

                var answer = ""
                var extraAlts: [String] = []
                if let s = q["answer"] as? String {
                    answer = s
                } else if let n = q["answer"] as? NSNumber {
                    answer = n.stringValue
                } else if let arrAns = q["answer"] as? [Any] {
                    let strs = arrAns.compactMap { $0 as? String }.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
                    answer = strs.first ?? ""
                    extraAlts = Array(strs.dropFirst())
                }
                nextQ["answer"] = answer

                var alts: [String] = []
                if let arrAlt = q["alternates"] as? [Any] {
                    alts = arrAlt.compactMap { $0 as? String }.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
                } else if let strAlt = q["alternates"] as? String, !strAlt.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    alts = [strAlt.trimmingCharacters(in: .whitespacesAndNewlines)]
                }
                alts.append(contentsOf: extraAlts)
                if !alts.isEmpty {
                    nextQ["alternates"] = alts
                }

                if let qOpts = normalizeModelOptions(q["options"]) {
                    nextQ["options"] = qOpts
                }

                if let lp = q["locateParagraph"] ?? q["paragraph"] {
                    if let s = lp as? String, !s.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                        nextQ["locateParagraph"] = extractParagraphLabel(s, fallbackIndex: 0)
                    } else if let n = lp as? NSNumber, n.intValue >= 1, n.intValue <= 26 {
                        nextQ["locateParagraph"] = letterFromIndex(n.intValue - 1)
                    }
                }
                if let lq = q["locateQuote"] as? String, !lq.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    nextQ["locateQuote"] = lq
                }
                nextQ["explanation"] = firstNonEmptyString(q, keys: ["explanation", "analysis", "reason"]) ?? ""
                questions.append(nextQ)
            }
            nextG["questions"] = questions
            out.append(nextG)
        }
        return out
    }

    private static func normalizeModelVocab(_ raw: Any?) -> [[String: Any]] {
        guard let arr = raw as? [Any] else { return [] }
        var out: [[String: Any]] = []
        for item in arr {
            guard let row = item as? [String: Any],
                  let word = firstNonEmptyString(row, keys: ["word", "term", "vocab"]) else { continue }
            out.append([
                "word": word,
                "ipa": (row["ipa"] as? String) ?? "",
                "pos": (row["pos"] as? String) ?? "",
                "glossZh": firstNonEmptyString(row, keys: ["glossZh", "gloss", "meaning", "zh", "definition"]) ?? "",
                "otherSenses": (row["otherSenses"] as? String) ?? "",
                "collocations": (row["collocations"] as? String) ?? "",
                "usage": (row["usage"] as? String) ?? "",
                "exampleEn": (row["exampleEn"] as? String) ?? "",
                "exampleZh": (row["exampleZh"] as? String) ?? ""
            ])
        }
        return out
    }

    private static func normalizeModelPatterns(_ raw: Any?) -> [[String: Any]] {
        guard let arr = raw as? [Any] else { return [] }
        return arr.compactMap { item in
            guard let row = item as? [String: Any] else { return nil }
            return [
                "structure": (row["structure"] as? String) ?? "",
                "usage": (row["usage"] as? String) ?? "",
                "quote": (row["quote"] as? String) ?? ""
            ]
        }
    }

    static func parseModelPassage(from text: String, id: String, date: String) throws -> Passage {
        let rawObj = try extractJsonObject(from: text)
        guard let row = unwrapModelPassageDict(rawObj) else {
            throw DocParserError.invalidJson("模型返回结果不是 JSON 对象")
        }

        let titleEn = firstNonEmptyString(row, keys: ["titleEn", "title", "title_en"]) ?? "Untitled Passage"
        let titleZh = firstNonEmptyString(row, keys: ["titleZh", "title_zh", "zhTitle"]) ?? titleEn
        let suggestedMinutes: Int
        if let n = row["suggestedMinutes"] as? NSNumber {
            suggestedMinutes = n.intValue
        } else if let s = row["suggestedMinutes"] as? String, let parsed = Int(s.trimmingCharacters(in: .whitespacesAndNewlines)) {
            suggestedMinutes = parsed
        } else {
            suggestedMinutes = 20
        }

        let normalized: [String: Any] = [
            "id": id,
            "date": date,
            "titleEn": titleEn,
            "titleZh": titleZh,
            "suggestedMinutes": suggestedMinutes,
            "difficulty": normalizeModelDifficulty(row["difficulty"]),
            "paragraphs": normalizeModelParagraphs(row["paragraphs"]),
            "groups": normalizeModelGroups(row["groups"]),
            "vocab": normalizeModelVocab(row["vocab"]),
            "patterns": normalizeModelPatterns(row["patterns"])
        ]

        let data = try JSONSerialization.data(withJSONObject: normalized)
        var passage = try JSONDecoder().decode(Passage.self, from: data)
        passage.groups = passage.groups.map(normalizeModelGroup)
        return passage
    }

    private static func normalizeModelGroup(_ group: QuestionGroup) -> QuestionGroup {
        var out = group
        if group.kind == .trueFalse || group.kind == .yesNo || group.kind == .completion {
            out.options = nil
        }

        var effectiveLimit = group.wordLimit
        if group.kind == .completion, let limit = effectiveLimit {
            let maxPrimaryWords = group.questions.reduce(0) { max($0, Grader.wordCount($1.answer)) }
            effectiveLimit = max(limit, maxPrimaryWords)
            out.wordLimit = effectiveLimit
        }

        out.questions = group.questions.map { q in
            guard let alts = q.alternates, !alts.isEmpty else { return q }
            var seen: Set<String> = [Grader.normalize(q.answer)]
            var filtered: [String] = []
            for alt in alts {
                let trimmed = alt.trimmingCharacters(in: .whitespacesAndNewlines)
                let key = Grader.normalize(trimmed)
                if trimmed.isEmpty || seen.contains(key) { continue }
                if group.kind == .completion, let limit = effectiveLimit, Grader.wordCount(trimmed) > limit {
                    continue
                }
                seen.insert(key)
                filtered.append(trimmed)
            }
            var copy = q
            copy.alternates = filtered.isEmpty ? nil : filtered
            return copy
        }
        return out
    }

    // MARK: - Private helpers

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
        // v2 format
        if row.keys.contains("attempts") || row.keys.contains("active") {
            var attempts: [AttemptRecord] = []
            if let rawAttempts = row["attempts"] as? [Any] {
                for (idx, item) in rawAttempts.enumerated() {
                    if let parsed = parseAttemptRecord(item, index: idx) {
                        attempts.append(parsed)
                    }
                }
            }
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

        // v1 legacy misses migration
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

    private static func parseSettings(_ value: Any?, defaults: Settings) -> Settings {
        guard let r = value as? [String: Any] else { return defaults }
        func kept(_ raw: String?, stale: Set<String>, fallback: String) -> String {
            let trimmed = (raw ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            let stripped = trimmed.hasSuffix("/") ? String(trimmed.dropLast()) : trimmed
            if stripped.isEmpty || stale.contains(stripped) { return fallback }
            return trimmed
        }
        let fontSize = (r["fontSize"] as? String).flatMap(FontSizePreference.init(rawValue:)) ?? defaults.fontSize
        let apiMode = (r["apiMode"] as? String).flatMap(ApiMode.init(rawValue:)) ?? defaults.apiMode
        let reasoningEffort = (r["reasoningEffort"] as? String).flatMap(ReasoningEffort.init(rawValue:)) ?? defaults.reasoningEffort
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
            ?? kept(rawBase, stale: staleBases, fallback: defaults.apiBase)
        let model = (explicitProvider == nil ? nil : rawModel?.trimmingCharacters(in: .whitespacesAndNewlines))
            ?? kept(rawModel, stale: staleModels, fallback: defaults.model)
        let parsedProvider = explicitProvider ?? AIClient.detectProvider(apiBase: apiBase)
        var profiles: [String: AIProviderProfile] = [:]
        if let rawProfiles = r["providerProfiles"] as? [String: Any] {
            for provider in AIProvider.allCases {
                guard let entry = rawProfiles[provider.rawValue] as? [String: Any] else { continue }
                let eBase = (entry["apiBase"] as? String) ?? ""
                let eModel = (entry["model"] as? String) ?? ""
                let eKey = (entry["apiKey"] as? String) ?? ""
                let eMode = (entry["apiMode"] as? String).flatMap(ApiMode.init(rawValue:)) ?? .auto
                let eEffort = (entry["reasoningEffort"] as? String).flatMap(ReasoningEffort.init(rawValue:)) ?? .auto
                profiles[provider.rawValue] = AIProviderProfile(
                    apiBase: eBase,
                    model: eModel,
                    apiKey: eKey,
                    apiMode: eMode,
                    reasoningEffort: eEffort
                )
            }
        }
        if profiles[parsedProvider.rawValue] == nil {
            profiles[parsedProvider.rawValue] = AIProviderProfile(
                apiBase: apiBase,
                model: model,
                apiKey: apiKey,
                apiMode: apiMode,
                reasoningEffort: reasoningEffort
            )
        }
        return Settings(
            apiBase: apiBase,
            model: model,
            apiKey: apiKey,
            apiMode: apiMode,
            reasoningEffort: reasoningEffort,
            aiProvider: parsedProvider,
            providerProfiles: profiles,
            fontSize: fontSize,
            showTimer: showTimer,
            accent: accent,
            bot: bot
        )
    }
}
