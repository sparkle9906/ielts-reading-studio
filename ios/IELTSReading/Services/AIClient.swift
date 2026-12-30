import Foundation
import OSLog

private let aiLogger = Logger(subsystem: "com.brian.ieltsreading", category: "AIClient")

struct GenerateOptions {
    var difficulty: Difficulty?
    var topic: String = ""
    var focusKinds: [QuestionKind] = []
}

enum AIClientError: LocalizedError {
    case missingApiKey
    case invalidEndpoint
    case httpError(status: Int, message: String)
    case emptyResponse
    case network(String)

    var errorDescription: String? {
        switch self {
        case .missingApiKey: return "请先在设置中填写 API Key"
        case .invalidEndpoint: return "API Base URL 格式无效"
        case .httpError(let status, let msg):
            if status == 401 || status == 403 { return "API Key 无效或无权限，请检查设置" }
            if status == 404 {
                let clean = msg.trimmingCharacters(in: .whitespacesAndNewlines)
                let lower = clean.lowercased()
                if !clean.isEmpty && !lower.contains("<html") && !lower.contains("<!doctype") {
                    return "接口地址或模型名不存在 (404)：\(clean)"
                }
                return "接口地址或模型名不存在 (404)"
            }
            if status == 429 { return "请求过于频繁或额度不足 (429)" }
            return msg.isEmpty ? "请求失败 (\(status))" : msg
        case .emptyResponse: return "模型返回内容为空"
        case .network(let msg): return "网络连接失败：\(msg)"
        }
    }
}

enum AIClient {
    private static let logLock = NSLock()
    private static var recentLogs: [AILogEntry] = []
    private static let maxLogs = 80
    private static let isoFormatter: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()

    static let googleGeminiBase = "https://generativelanguage.googleapis.com/v1beta/openai"
    static let openAIBase = "https://api.openai.com/v1"
    static let anthropicBase = "https://api.anthropic.com/v1"

    static let googleGeminiModels = [
        "gemini-3.5-flash",
        "gemini-3.5-flash-lite",
        "gemini-flash-latest",
        "gemini-pro-latest",
        "gemini-3.8-flash",
        "gemini-4-hydrogen"
    ]
    static let openAIModels = ["gpt-5.4", "gpt-5.4-mini", "gpt-5.3", "gpt-4.1", "o4-mini"]
    static let anthropicModels = ["claude-sonnet-4-6", "claude-opus-4-6", "claude-haiku-4-5"]

    static let systemPrompt = [
        "You are an IELTS Academic reading test author. Return ONLY a single valid raw JSON object (no markdown fences like ```json, no <think> tags, no prose before or after, do not include id or date).",
        "Required top-level JSON schema:",
        #"{"titleEn":"string","titleZh":"string","suggestedMinutes":20,"difficulty":"passage-1|passage-2|passage-3","paragraphs":[{"label":"A","en":"string","zh":"string"}],"groups":[{"kind":"headings|information|features|yes-no|true-false|choice|completion","reuse":false,"wordLimit":2,"options":[{"id":"string","en":"string","zh":"string"}],"questions":[{"number":1,"stemEn":"string","stemZh":"string","options":[{"id":"A","en":"string","zh":"string"}],"answer":"string","alternates":["string"],"locateParagraph":"A","locateQuote":"string","explanation":"string"}]}],"vocab":[{"word":"string","ipa":"string","pos":"string","glossZh":"string","otherSenses":"string","collocations":"string","usage":"string","exampleEn":"string","exampleZh":"string"}],"patterns":[{"structure":"string","usage":"string","quote":"string"}]}"#,
        "Strict field rules:",
        "1) difficulty must be 'passage-1', 'passage-2', or 'passage-3', with suggestedMinutes = 20.",
        "2) paragraphs: 5-7 rich academic paragraphs labeled 'A'..'G' totaling 750-950 English words (~120-160 words each), written in authentic IELTS Academic register with clear argument progression, empirical detail, and contrasting viewpoints. Every item MUST be an object {label, en, zh} where label is 'A', 'B', etc., and zh faithfully translates en in Simplified Chinese with close 1-to-1 sentence correspondence.",
        "3) groups: 2-3 groups totaling 13 questions numbered sequentially 1..13, each {kind, reuse, wordLimit?, options?, questions}. kind must be one of: headings, information, features, yes-no, true-false, choice, completion.",
        "4) Do NOT include group.options for true-false, yes-no, or completion groups.",
        "5) For true-false: answers must be TRUE, FALSE, or NOT GIVEN. For yes-no: answers must be YES, NO, or NOT GIVEN. Always include all three answer types across the group.",
        "6) For choice: omit group.options and put 4 plausible options {id: 'A'..'D', en, zh} on each question where zh MUST be an accurate Simplified Chinese translation of en (never empty).",
        "7) For headings: set group.options as {id, en, zh} using lowercase Roman numerals ('i'..'viii'/'ix') with 2-3 extra distractor headings where zh MUST be an accurate Simplified Chinese translation of en (never empty); set question.stemEn to 'Paragraph A', 'Paragraph B', etc.",
        "8) For information or features: set group.options using uppercase letters ('A'..'G' or 'A'..'E') with {id, en, zh}, providing Simplified Chinese translation/gloss in zh for features items.",
        "9) Order & paraphrase: questions in true-false, yes-no, choice, and completion groups must follow passage order and paraphrase ideas rather than copying passage sentences verbatim.",
        "10) For completion: MUST set wordLimit (1, 2, or 3). Every answer must be an exact contiguous substring from the passage with word count <= wordLimit, fitting the blank grammatically without duplicating adjacent words in stemEn. Include alternates ONLY when another distinct valid verbatim span <= wordLimit exists; never repeat the main answer.",
        "11) locateParagraph ('A'..'G') and locateQuote must pinpoint the exact evidence; locateQuote must be an exact continuous English quote inside locateParagraph.",
        "12) explanation: concise Simplified Chinese explaining the evidence and ruling out distractors, plus 1-3 key English paraphrase pairs formatted as 'stem phrase ≈ passage phrase' separated by '；' when applicable.",
        "13) vocab: 12-18 B2-C2 academic or context-specific words (avoid overly basic vocabulary) with all 9 fields populated.",
        "14) patterns: 4-6 high-value academic sentence structures from the passage as {structure, usage, quote}, where quote is an exact full English sentence from the passage."
    ].joined(separator: " ")

    enum EndpointKind {
        case responses
        case chat
    }

    private static let nonChatModelRegex = try? NSRegularExpression(
        pattern: #"embedding|imagen|veo|aqa|tts|whisper|dall-e|moderation|audio|realtime|bison|gecko|image|nano-banana|lyria|transcribe|live|robotics|computer-use|genie|decision|deep-research"#,
        options: [.caseInsensitive]
    )

    private static let apiKeyHeaderRegexes: [NSRegularExpression] = [
        #"x-goog-api-key\s*:\s*['"]?([^\s'"\\]+)"#,
        #"x-api-key\s*:\s*['"]?([^\s'"\\]+)"#,
        #"bearer\s+([^\s'"\\]+)"#
    ].compactMap { try? NSRegularExpression(pattern: $0, options: [.caseInsensitive]) }

    static func getRecentLogs() -> [AILogEntry] {
        logLock.lock()
        defer { logLock.unlock() }
        return recentLogs
    }

    static func clearLogs() {
        logLock.lock()
        recentLogs.removeAll()
        logLock.unlock()
    }

    static func previewSnippet(_ text: String, head: Int = 280, tail: Int = 180) -> String {
        let compact = text
            .replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)
        if compact.count <= head + tail + 10 { return compact }
        return "\(compact.prefix(head)) ... \(compact.suffix(tail))"
    }

    static func recordLog(level: String, event: String, detail: [String: Any]) {
        let ts = isoFormatter.string(from: Date())
        let detailText: String = {
            if JSONSerialization.isValidJSONObject(detail),
               let data = try? JSONSerialization.data(withJSONObject: detail, options: [.sortedKeys]),
               let str = String(data: data, encoding: .utf8) {
                return str
            }
            return "{}"
        }()
        let entry = AILogEntry(
            id: "\(ts)-\(event)-\(UUID().uuidString.prefix(4))",
            ts: ts,
            level: level,
            event: event,
            detailText: detailText
        )
        logLock.lock()
        recentLogs.append(entry)
        if recentLogs.count > maxLogs {
            recentLogs.removeFirst(recentLogs.count - maxLogs)
        }
        logLock.unlock()

        if level == "error" {
            aiLogger.error("\(event, privacy: .public) \(detailText, privacy: .public)")
        } else {
            aiLogger.info("\(event, privacy: .public) \(detailText, privacy: .public)")
        }
    }

    static func detectProvider(apiBase: String) -> AIProvider {
        let norm = normalizeBase(apiBase).lowercased()
        if norm == googleGeminiBase.lowercased() { return .gemini }
        if norm == openAIBase.lowercased() { return .openai }
        if norm == anthropicBase.lowercased() { return .anthropic }
        return .custom
    }

    static func sanitizeApiKey(_ raw: String) -> String {
        let fullRange = NSRange(raw.startIndex..., in: raw)
        for regex in apiKeyHeaderRegexes {
            if let match = regex.firstMatch(in: raw, range: fullRange),
               let range = Range(match.range(at: 1), in: raw) {
                return String(raw[range]).trimmingCharacters(in: .whitespacesAndNewlines)
            }
        }
        let noNewlines = raw.replacingOccurrences(of: #"[\r\n]+"#, with: "", options: .regularExpression)
        return noNewlines.trimmingCharacters(in: .whitespacesAndNewlines.union(CharacterSet(charactersIn: "'\"")))
    }

    static func normalizeBase(_ apiBase: String) -> String {
        var trimmed = apiBase.trimmingCharacters(in: .whitespacesAndNewlines)
        while trimmed.hasSuffix("/") { trimmed.removeLast() }
        for suffix in ["/responses", "/chat/completions", "/messages", "/models"] {
            if trimmed.lowercased().hasSuffix(suffix) {
                trimmed.removeLast(suffix.count)
                while trimmed.hasSuffix("/") { trimmed.removeLast() }
                break
            }
        }
        guard !trimmed.isEmpty else { return "" }
        if var comps = URLComponents(string: trimmed),
           let scheme = comps.scheme?.lowercased(),
           (scheme == "http" || scheme == "https"),
           comps.host != nil,
           comps.path.isEmpty || comps.path == "/" {
            comps.path = "/v1"
            return comps.string ?? trimmed
        }
        return trimmed
    }

    static func isAnthropicBase(_ apiBase: String) -> Bool {
        normalizeBase(apiBase).lowercased().contains("api.anthropic.com")
    }

    static func isPacky(_ base: String) -> Bool {
        base == "https://www.packyapi.ai" || base == "https://www.packyapi.ai/v1"
    }

    static func endpointURL(apiBase: String, kind: EndpointKind) -> URL? {
        let base = normalizeBase(apiBase)
        guard !base.isEmpty else { return nil }
        return URL(string: kind == .responses ? "\(base)/responses" : "\(base)/chat/completions")
    }

    static func cleanModelIds(_ rawIds: [String]) -> [String] {
        var seen = Set<String>()
        var out: [String] = []
        for raw in rawIds {
            var cleaned = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            if cleaned.lowercased().hasPrefix("models/") {
                cleaned = String(cleaned.dropFirst("models/".count))
            }
            guard !cleaned.isEmpty else { continue }
            if let regex = nonChatModelRegex,
               regex.firstMatch(in: cleaned, range: NSRange(cleaned.startIndex..., in: cleaned)) != nil {
                continue
            }
            if !seen.contains(cleaned) {
                seen.insert(cleaned)
                out.append(cleaned)
            }
        }
        return out.sorted()
    }

    static func todayDateString() -> String {
        let f = DateFormatter()
        f.dateFormat = "yyyy-MM-dd"
        f.locale = Locale(identifier: "en_US_POSIX")
        return f.string(from: Date())
    }
}
