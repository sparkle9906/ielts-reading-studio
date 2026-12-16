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

    static func detectProvider(apiBase: String) -> AIProvider {
        let norm = normalizeBase(apiBase).lowercased()
        if norm == googleGeminiBase.lowercased() { return .gemini }
        if norm == openAIBase.lowercased() { return .openai }
        if norm == anthropicBase.lowercased() { return .anthropic }
        return .custom
    }

    private static let nonChatModelRegex = try? NSRegularExpression(
        pattern: #"embedding|imagen|veo|aqa|tts|whisper|dall-e|moderation|audio|realtime|bison|gecko|image|nano-banana|lyria|transcribe|live|robotics|computer-use|genie|decision|deep-research"#,
        options: [.caseInsensitive]
    )

    static func sanitizeApiKey(_ raw: String) -> String {
        if let regex = try? NSRegularExpression(pattern: #"x-goog-api-key\s*:\s*['"]?([^\s'"\\]+)"#, options: [.caseInsensitive]),
           let match = regex.firstMatch(in: raw, range: NSRange(raw.startIndex..., in: raw)),
           let r = Range(match.range(at: 1), in: raw) {
            return String(raw[r]).trimmingCharacters(in: .whitespacesAndNewlines)
        }
        if let regex = try? NSRegularExpression(pattern: #"x-api-key\s*:\s*['"]?([^\s'"\\]+)"#, options: [.caseInsensitive]),
           let match = regex.firstMatch(in: raw, range: NSRange(raw.startIndex..., in: raw)),
           let r = Range(match.range(at: 1), in: raw) {
            return String(raw[r]).trimmingCharacters(in: .whitespacesAndNewlines)
        }
        if let regex = try? NSRegularExpression(pattern: #"bearer\s+([^\s'"\\]+)"#, options: [.caseInsensitive]),
           let match = regex.firstMatch(in: raw, range: NSRange(raw.startIndex..., in: raw)),
           let r = Range(match.range(at: 1), in: raw) {
            return String(raw[r]).trimmingCharacters(in: .whitespacesAndNewlines)
        }
        let noNewlines = raw.replacingOccurrences(of: #"[\r\n]+"#, with: "", options: .regularExpression)
        return noNewlines.trimmingCharacters(in: .whitespacesAndNewlines.union(CharacterSet(charactersIn: "'\"")))
    }

    private static let systemPrompt = [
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

    private static func normalizeBase(_ apiBase: String) -> String {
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

    private static func isAnthropicBase(_ apiBase: String) -> Bool {
        normalizeBase(apiBase).lowercased().contains("api.anthropic.com")
    }

    private static func isPacky(_ base: String) -> Bool {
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

    static func fetchAvailableModels(settings: Settings) async throws -> [String] {
        let key = sanitizeApiKey(settings.apiKey)
        guard !key.isEmpty else { throw AIClientError.missingApiKey }
        let base = normalizeBase(settings.apiBase)
        guard !base.isEmpty, let url = URL(string: "\(base)/models") else {
            throw AIClientError.invalidEndpoint
        }
        var request = URLRequest(url: url)
        request.httpMethod = "GET"
        request.timeoutInterval = 30
        if isAnthropicBase(settings.apiBase) {
            request.setValue(key, forHTTPHeaderField: "x-api-key")
            request.setValue("2023-06-01", forHTTPHeaderField: "anthropic-version")
        } else {
            request.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization")
        }

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await URLSession.shared.data(for: request)
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            throw AIClientError.network(error.localizedDescription)
        }

        guard let http = response as? HTTPURLResponse else {
            throw AIClientError.network("无效的服务器响应")
        }
        guard (200..<300).contains(http.statusCode) else {
            let raw = String(data: data, encoding: .utf8)?
                .replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
                .prefix(140) ?? ""
            throw AIClientError.httpError(status: http.statusCode, message: String(raw))
        }

        guard let payload = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            throw AIClientError.emptyResponse
        }
        var ids: [String] = []
        if let list = payload["data"] as? [[String: Any]] {
            ids.append(contentsOf: list.compactMap { $0["id"] as? String })
        }
        if let list = payload["models"] as? [[String: Any]] {
            ids.append(contentsOf: list.compactMap { $0["name"] as? String ?? $0["id"] as? String })
        }
        return cleanModelIds(ids)
    }

    static func generatePassage(settings: Settings, options: GenerateOptions) async throws -> Passage {
        var parts = ["Write one IELTS Academic reading passage with 13 questions. Output ONLY the raw JSON object matching the schema."]
        if let diff = options.difficulty {
            parts.append("Target difficulty: \(diff.rawValue).")
        }
        let topic = options.topic.trimmingCharacters(in: .whitespacesAndNewlines)
        if !topic.isEmpty {
            parts.append("Topic / subject area: \(topic).")
        }
        if !options.focusKinds.isEmpty {
            let labels = options.focusKinds.map { "\($0.rawValue) (\(Instructions.kindLabel($0).en))" }.joined(separator: ", ")
            parts.append("Include these question types: \(labels).")
        }

        aiLogger.info("generate start model=\(settings.model, privacy: .public) base=\(normalizeBase(settings.apiBase), privacy: .public)")
        let content = try await requestWithFallback(
            settings: settings,
            system: systemPrompt,
            user: parts.joined(separator: " "),
            maxTokens: nil,
            expectJson: true
        )
        let date = todayDateString()
        let suffix = UUID().uuidString.prefix(8).lowercased()
        do {
            return try DocParser.parseModelPassage(from: content, id: "g-\(date)-\(suffix)", date: date)
        } catch {
            aiLogger.error("parseModelPassage failed: \(error.localizedDescription, privacy: .public) preview=\(String(content.prefix(300)), privacy: .public)")
            throw error
        }
    }

    static func testConnection(settings: Settings) async throws -> String {
        var fastSettings = settings
        fastSettings.reasoningEffort = .none
        let text = try await requestWithFallback(
            settings: fastSettings,
            system: "Reply with a short confirmation.",
            user: "Say OK.",
            maxTokens: 256,
            expectJson: false
        )
        let cleaned = text.trimmingCharacters(in: .whitespacesAndNewlines)
        return cleaned.isEmpty ? "OK" : String(cleaned.prefix(40))
    }

    private static func requestWithFallback(
        settings: Settings,
        system: String,
        user: String,
        maxTokens: Int?,
        expectJson: Bool = false
    ) async throws -> String {
        let key = sanitizeApiKey(settings.apiKey)
        guard !key.isEmpty else { throw AIClientError.missingApiKey }
        if isAnthropicBase(settings.apiBase) {
            return try await callAnthropic(settings: settings, system: system, user: user, maxTokens: maxTokens)
        }

        let base = normalizeBase(settings.apiBase)
        let primary: EndpointKind
        switch settings.apiMode {
        case .responses: primary = .responses
        case .chat: primary = .chat
        case .auto: primary = isPacky(base) ? .responses : .chat
        }

        func callWithParamRetries(_ kind: EndpointKind) async throws -> String {
            var omitEffort = false
            var omitJsonFormat = !expectJson
            while true {
                do {
                    return try await callEndpoint(
                        settings: settings,
                        kind: kind,
                        system: system,
                        user: user,
                        maxTokens: maxTokens,
                        omitReasoningEffort: omitEffort,
                        expectJson: expectJson,
                        omitResponseFormat: omitJsonFormat
                    )
                } catch let err as AIClientError {
                    if case .httpError(let status, let msg) = err, status == 400 {
                        let lower = msg.lowercased()
                        let isModelOrProviderError = lower.contains("model_not_found") || lower.contains("unknown provider")
                        if !isModelOrProviderError {
                            let unsupportedJson = !omitJsonFormat && (
                                lower.contains("response_format") || lower.contains("json_object")
                                || lower.contains("text.format") || lower.contains("structured") || lower.contains("format")
                            )
                            if unsupportedJson {
                                aiLogger.info("retrying without json_object format")
                                omitJsonFormat = true
                                continue
                            }
                            let unsupportedEffort = kind == .chat && !omitEffort && settings.reasoningEffort != .auto && (
                                lower.contains("reasoning_effort") || lower.contains("unsupported")
                                || lower.contains("unrecognized") || lower.contains("unknown")
                            )
                            if unsupportedEffort {
                                aiLogger.info("retrying without reasoning_effort")
                                omitEffort = true
                                continue
                            }
                        }
                    }
                    throw err
                }
            }
        }

        do {
            return try await callWithParamRetries(primary)
        } catch let primaryError as AIClientError {
            if case .httpError(let status, let msg) = primaryError, settings.apiMode == .auto {
                let lower = msg.lowercased()
                let isModelError = lower.contains("model_not_found") || lower.contains("unknown provider")
                if status == 404 || status == 405 || (status == 400 && !isModelError) {
                    let secondary: EndpointKind = (primary == .responses) ? .chat : .responses
                    aiLogger.info("protocol fallback \(String(describing: primary), privacy: .public) -> \(String(describing: secondary), privacy: .public)")
                    do {
                        return try await callWithParamRetries(secondary)
                    } catch let secondaryError as AIClientError {
                        if case .httpError(_, let secMsg) = secondaryError,
                           secMsg.lowercased().contains("protocol_not_supported") {
                            throw primaryError
                        }
                        throw secondaryError
                    }
                }
            }
            throw primaryError
        }
    }

    private static func callAnthropic(
        settings: Settings,
        system: String,
        user: String,
        maxTokens: Int?
    ) async throws -> String {
        let base = normalizeBase(settings.apiBase)
        guard !base.isEmpty, let url = URL(string: "\(base)/messages") else {
            throw AIClientError.invalidEndpoint
        }
        let effectiveMax = maxTokens ?? 8192
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.timeoutInterval = (maxTokens ?? 9999) <= 256 ? 45 : 180
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue(sanitizeApiKey(settings.apiKey), forHTTPHeaderField: "x-api-key")
        request.setValue("2023-06-01", forHTTPHeaderField: "anthropic-version")

        var body: [String: Any] = [
            "model": settings.model.trimmingCharacters(in: .whitespacesAndNewlines),
            "max_tokens": effectiveMax,
            "system": system,
            "messages": [
                ["role": "user", "content": user]
            ]
        ]
        let budget: Int
        switch settings.reasoningEffort {
        case .low: budget = 1024
        case .medium: budget = 2048
        case .high: budget = 4096
        case .auto, .none: budget = 0
        }
        if budget > 0 && effectiveMax > budget {
            body["thinking"] = ["type": "enabled", "budget_tokens": budget]
        }

        request.httpBody = try JSONSerialization.data(withJSONObject: body)

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await URLSession.shared.data(for: request)
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            throw AIClientError.network(error.localizedDescription)
        }

        guard let http = response as? HTTPURLResponse else {
            throw AIClientError.network("无效的服务器响应")
        }
        guard (200..<300).contains(http.statusCode) else {
            let raw = String(data: data, encoding: .utf8)?
                .replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
                .prefix(140) ?? ""
            throw AIClientError.httpError(status: http.statusCode, message: String(raw))
        }

        guard let payload = try parseApiResponseBody(data: data, kind: "anthropic") else {
            throw AIClientError.emptyResponse
        }
        let text = extractAnthropicText(payload)
        if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            throw AIClientError.emptyResponse
        }
        return text
    }

    private static func callEndpoint(
        settings: Settings,
        kind: EndpointKind,
        system: String,
        user: String,
        maxTokens: Int?,
        omitReasoningEffort: Bool = false,
        expectJson: Bool = false,
        omitResponseFormat: Bool = false
    ) async throws -> String {
        guard let url = endpointURL(apiBase: settings.apiBase, kind: kind) else {
            throw AIClientError.invalidEndpoint
        }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.timeoutInterval = (maxTokens ?? 9999) <= 256 ? 45 : 180
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer \(sanitizeApiKey(settings.apiKey))", forHTTPHeaderField: "Authorization")

        let model = settings.model.trimmingCharacters(in: .whitespacesAndNewlines)
        let effort = settings.reasoningEffort
        let useJsonFormat = expectJson && !omitResponseFormat
        var body: [String: Any]
        switch kind {
        case .responses:
            body = [
                "model": model,
                "input": [
                    ["role": "system", "content": system],
                    ["role": "user", "content": user]
                ]
            ]
            if !omitReasoningEffort {
                if effort == .low || effort == .medium || effort == .high {
                    body["reasoning"] = ["effort": effort.rawValue]
                } else if effort == .auto {
                    body["reasoning"] = ["effort": "low"]
                }
            }
            if useJsonFormat {
                body["text"] = ["format": ["type": "json_object"]]
            }
            if expectJson {
                body["stream"] = true
            }
            if let maxTokens { body["max_output_tokens"] = maxTokens }
        case .chat:
            body = [
                "model": model,
                "messages": [
                    ["role": "system", "content": system],
                    ["role": "user", "content": user]
                ]
            ]
            if !omitReasoningEffort && effort != .auto {
                body["reasoning_effort"] = effort.rawValue
            }
            if useJsonFormat {
                body["response_format"] = ["type": "json_object"]
            }
            if let maxTokens { body["max_tokens"] = maxTokens }
        }

        request.httpBody = try JSONSerialization.data(withJSONObject: body)

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await URLSession.shared.data(for: request)
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            throw AIClientError.network(error.localizedDescription)
        }

        guard let http = response as? HTTPURLResponse else {
            throw AIClientError.network("无效的服务器响应")
        }
        guard (200..<300).contains(http.statusCode) else {
            let raw = String(data: data, encoding: .utf8)?
                .replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
                .prefix(140) ?? ""
            throw AIClientError.httpError(status: http.statusCode, message: String(raw))
        }

        let kindTag = kind == .responses ? "responses" : "chat"
        guard let payload = try parseApiResponseBody(data: data, kind: kindTag) else {
            throw AIClientError.emptyResponse
        }

        let text = kind == .responses ? extractResponsesText(payload) : extractChatText(payload)
        if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            throw AIClientError.emptyResponse
        }
        return text
    }

    private static func parseApiResponseBody(data: Data, kind: String) throws -> [String: Any]? {
        guard let rawText = String(data: data, encoding: .utf8) else { return nil }
        let trimmed = rawText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        let lower = trimmed.lowercased()
        if lower.hasPrefix("<!doctype") || lower.hasPrefix("<html") {
            throw AIClientError.network("接口返回了 HTML 页面而非 JSON，请检查 Base URL 是否正确")
        }
        if let dict = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            return dict
        }
        if trimmed.contains("data:") {
            let assembled = assembleSseText(trimmed)
            if !assembled.isEmpty {
                if kind == "anthropic" { return ["content": [["type": "text", "text": assembled]]] }
                if kind == "responses" { return ["output_text": assembled] }
                return ["choices": [["message": ["content": assembled]]]]
            }
        }
        if trimmed.contains("{") {
            return ["choices": [["message": ["content": trimmed]]]]
        }
        return nil
    }

    private static func assembleSseText(_ rawSse: String) -> String {
        var deltaChunks: [String] = []
        var completedFallback = ""

        for rawLine in rawSse.components(separatedBy: .newlines) {
            let line = rawLine.trimmingCharacters(in: .whitespacesAndNewlines)
            guard line.hasPrefix("data:") else { continue }
            let dataStr = String(line.dropFirst(5)).trimmingCharacters(in: .whitespacesAndNewlines)
            guard !dataStr.isEmpty, dataStr != "[DONE]",
                  let data = dataStr.data(using: .utf8),
                  let event = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
                continue
            }

            if let eventType = event["type"] as? String, !eventType.isEmpty {
                if eventType == "response.output_text.delta", let d = event["delta"] as? String {
                    deltaChunks.append(d)
                    continue
                }
                if eventType == "response.output_text.done", let t = event["text"] as? String,
                   t.count > completedFallback.count {
                    completedFallback = t
                    continue
                }
                if eventType == "response.completed", let resp = event["response"] as? [String: Any] {
                    let respText = extractResponsesText(resp)
                    if respText.count > completedFallback.count {
                        completedFallback = respText
                    }
                    continue
                }
                if eventType == "content_block_delta",
                   let d = event["delta"] as? [String: Any],
                   (d["type"] as? String) == "text_delta",
                   let t = d["text"] as? String {
                    deltaChunks.append(t)
                    continue
                }
                continue
            }

            if let d = event["delta"] as? String {
                deltaChunks.append(d)
                continue
            }
            if let d = event["delta"] as? [String: Any] {
                if let t = d["text"] as? String { deltaChunks.append(t); continue }
                if let c = d["content"] as? String { deltaChunks.append(c); continue }
            }
            let chatText = extractChatText(event)
            if !chatText.isEmpty { deltaChunks.append(chatText) }
        }

        return deltaChunks.isEmpty ? completedFallback : deltaChunks.joined()
    }

    private static func collectContentPartsText(_ parts: [Any]) -> String {
        var chunks: [String] = []
        for part in parts {
            if let s = part as? String {
                chunks.append(s)
                continue
            }
            guard let dict = part as? [String: Any] else { continue }
            if (dict["thought"] as? Bool) == true { continue }
            let type = dict["type"] as? String
            if type == "thinking" || type == "reasoning" { continue }
            if let text = dict["text"] as? String { chunks.append(text) }
        }
        return chunks.joined()
    }

    private static func extractGeminiNativeText(_ payload: [String: Any]) -> String {
        guard let candidates = payload["candidates"] as? [[String: Any]],
              let content = candidates.first?["content"] as? [String: Any],
              let parts = content["parts"] as? [Any] else {
            return ""
        }
        return collectContentPartsText(parts)
    }

    private static func extractAnthropicText(_ payload: [String: Any]) -> String {
        let contentParts = payload["content"] as? [[String: Any]] ?? []
        return contentParts
            .filter { ($0["type"] as? String) == "text" }
            .compactMap { $0["text"] as? String }
            .joined()
    }

    private static func extractResponsesText(_ payload: [String: Any]) -> String {
        if let direct = payload["output_text"] as? String, !direct.isEmpty {
            return direct
        }
        if let output = payload["output"] as? [[String: Any]] {
            var out: [String] = []
            for item in output where (item["type"] as? String) == "message" {
                guard let content = item["content"] as? [[String: Any]] else { continue }
                for part in content {
                    let t = part["type"] as? String
                    if (t == nil || t == "output_text" || t == "text"), let text = part["text"] as? String {
                        out.append(text)
                    }
                }
            }
            if !out.isEmpty { return out.joined() }
        }
        if let outputStr = payload["output"] as? String, !outputStr.isEmpty { return outputStr }
        if payload["choices"] != nil { return extractChatText(payload) }
        if payload["candidates"] != nil { return extractGeminiNativeText(payload) }
        if let text = payload["text"] as? String, !text.isEmpty { return text }
        if let resp = payload["response"] as? String, !resp.isEmpty { return resp }
        return ""
    }

    private static func extractChatText(_ payload: [String: Any]) -> String {
        if let choices = payload["choices"] as? [[String: Any]],
           let first = choices.first {
            let message = first["message"] as? [String: Any]
            let delta = first["delta"] as? [String: Any]
            let content = message?["content"] ?? delta?["content"]
            if let str = content as? String { return str }
            if let parts = content as? [Any] {
                let joined = collectContentPartsText(parts)
                if !joined.isEmpty { return joined }
            }
            if let text = first["text"] as? String, !text.isEmpty { return text }
        }
        let gemini = extractGeminiNativeText(payload)
        if !gemini.isEmpty { return gemini }
        if let direct = payload["output_text"] as? String, !direct.isEmpty { return direct }
        if payload["output"] != nil { return extractResponsesText(payload) }
        if let text = payload["text"] as? String, !text.isEmpty { return text }
        if let resp = payload["response"] as? String, !resp.isEmpty { return resp }
        return ""
    }

    static func todayDateString() -> String {
        let f = DateFormatter()
        f.dateFormat = "yyyy-MM-dd"
        f.locale = Locale(identifier: "en_US_POSIX")
        return f.string(from: Date())
    }
}
