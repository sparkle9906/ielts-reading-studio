import Foundation

extension AIClient {
    private static func performRequest(_ request: URLRequest, kind: String) async throws -> (data: Data, http: HTTPURLResponse, elapsedMs: Int) {
        let startedAt = Date()
        let urlString = request.url?.absoluteString ?? ""
        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await URLSession.shared.data(for: request)
        } catch is CancellationError {
            recordLog(level: "error", event: "http_abort", detail: [
                "kind": kind,
                "url": urlString,
                "elapsedMs": Int(Date().timeIntervalSince(startedAt) * 1000)
            ])
            throw CancellationError()
        } catch {
            recordLog(level: "error", event: "http_network_error", detail: [
                "kind": kind,
                "url": urlString,
                "elapsedMs": Int(Date().timeIntervalSince(startedAt) * 1000),
                "error": error.localizedDescription
            ])
            throw AIClientError.network(error.localizedDescription)
        }

        guard let http = response as? HTTPURLResponse else {
            throw AIClientError.network("无效的服务器响应")
        }
        let ct = http.value(forHTTPHeaderField: "Content-Type") ?? ""
        let elapsedMs = Int(Date().timeIntervalSince(startedAt) * 1000)
        guard (200..<300).contains(http.statusCode) else {
            let raw = String(data: data, encoding: .utf8)?
                .replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression) ?? ""
            recordLog(level: "error", event: "http_error", detail: [
                "kind": kind,
                "url": urlString,
                "status": http.statusCode,
                "contentType": ct,
                "elapsedMs": elapsedMs,
                "bodyPreview": String(raw.prefix(200))
            ])
            throw AIClientError.httpError(status: http.statusCode, message: String(raw.prefix(140)))
        }
        return (data, http, elapsedMs)
    }

    private static func decodeAndLogPayload(data: Data, http: HTTPURLResponse, kind: String, elapsedMs: Int) throws -> [String: Any] {
        let urlString = http.url?.absoluteString ?? ""
        let ct = http.value(forHTTPHeaderField: "Content-Type") ?? ""
        let payload: [String: Any]?
        do {
            payload = try parseApiResponseBody(data: data, kind: kind)
        } catch {
            let rawText = String(data: data, encoding: .utf8) ?? ""
            recordLog(level: "error", event: "http_body_parse_error", detail: [
                "kind": kind,
                "url": urlString,
                "status": http.statusCode,
                "bytes": data.count,
                "rawPreview": previewSnippet(rawText),
                "error": error.localizedDescription
            ])
            throw error
        }
        guard let payload else { throw AIClientError.emptyResponse }
        let meta = extractResponseMeta(payload)
        recordLog(level: "info", event: "http_ok", detail: [
            "kind": kind,
            "url": urlString,
            "status": http.statusCode,
            "contentType": ct,
            "bytes": data.count,
            "elapsedMs": elapsedMs,
            "topKeys": meta.topKeys,
            "finishReason": meta.finishReason
        ])
        return payload
    }

    static func fetchAvailableModels(settings: Settings) async throws -> [String] {
        let key = sanitizeApiKey(settings.apiKey)
        guard !key.isEmpty else {
            recordLog(level: "error", event: "missing_api_key", detail: ["base": normalizeBase(settings.apiBase)])
            throw AIClientError.missingApiKey
        }
        let base = normalizeBase(settings.apiBase)
        guard !base.isEmpty, let url = URL(string: "\(base)/models") else {
            recordLog(level: "error", event: "invalid_endpoint", detail: ["rawBase": settings.apiBase])
            throw AIClientError.invalidEndpoint
        }
        let anthropic = isAnthropicBase(settings.apiBase)
        recordLog(level: "info", event: "models_start", detail: ["base": base, "anthropic": anthropic])

        var request = URLRequest(url: url)
        request.httpMethod = "GET"
        request.timeoutInterval = 30
        if anthropic {
            request.setValue(key, forHTTPHeaderField: "x-api-key")
            request.setValue("2023-06-01", forHTTPHeaderField: "anthropic-version")
        } else {
            request.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization")
        }

        let (data, http, elapsedMs) = try await performRequest(request, kind: "models")
        guard let payload = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            let rawText = String(data: data, encoding: .utf8) ?? ""
            recordLog(level: "error", event: "http_body_parse_error", detail: [
                "kind": "models",
                "url": url.absoluteString,
                "status": http.statusCode,
                "bytes": data.count,
                "rawPreview": previewSnippet(rawText)
            ])
            throw AIClientError.emptyResponse
        }
        let ct = http.value(forHTTPHeaderField: "Content-Type") ?? ""
        recordLog(level: "info", event: "http_ok", detail: [
            "kind": "models",
            "url": url.absoluteString,
            "status": http.statusCode,
            "contentType": ct,
            "bytes": data.count,
            "elapsedMs": elapsedMs
        ])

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

        let base = normalizeBase(settings.apiBase)
        recordLog(level: "info", event: "generate_start", detail: [
            "base": base,
            "model": settings.model,
            "apiMode": settings.apiMode.rawValue,
            "effort": settings.reasoningEffort.rawValue,
            "difficulty": options.difficulty?.rawValue ?? "auto",
            "hasTopic": !topic.isEmpty,
            "focusKinds": options.focusKinds.map(\.rawValue)
        ])

        let (content, finishReason) = try await requestWithFallback(
            settings: settings,
            system: systemPrompt,
            user: parts.joined(separator: " "),
            maxTokens: nil,
            expectJson: true
        )
        let date = todayDateString()
        let suffix = UUID().uuidString.prefix(8).lowercased()
        do {
            let passage = try DocParser.parseModelPassage(from: content, id: "g-\(date)-\(suffix)", date: date)
            recordLog(level: "info", event: "generate_parsed", detail: [
                "id": passage.id,
                "titleEn": passage.titleEn,
                "paragraphs": passage.paragraphs.count,
                "groups": passage.groups.count,
                "vocab": passage.vocab.count
            ])
            return passage
        } catch let parserErr as DocParserError {
            recordLog(level: "error", event: "json_extract_failed", detail: [
                "base": base,
                "model": settings.model,
                "finishReason": finishReason,
                "contentLen": content.count,
                "preview": previewSnippet(content, head: 400, tail: 300),
                "error": parserErr.localizedDescription
            ])
            let lowerReason = finishReason.lowercased()
            if lowerReason.contains("length") || lowerReason.contains("max_tokens") || lowerReason.contains("incomplete") {
                throw AIClientError.network("模型输出因长度限制被截断 (\(finishReason)，共 \(content.count) 字符)，导致 JSON 不完整，请重试或换用支持更长输出的模型")
            }
            throw parserErr
        } catch {
            recordLog(level: "error", event: "passage_schema_invalid", detail: [
                "base": base,
                "model": settings.model,
                "error": error.localizedDescription,
                "preview": previewSnippet(content, head: 400, tail: 200)
            ])
            throw error
        }
    }

    static func testConnection(settings: Settings) async throws -> String {
        recordLog(level: "info", event: "test_start", detail: [
            "base": normalizeBase(settings.apiBase),
            "model": settings.model,
            "apiMode": settings.apiMode.rawValue
        ])
        var fastSettings = settings
        fastSettings.reasoningEffort = .none
        let (text, _) = try await requestWithFallback(
            settings: fastSettings,
            system: "Reply with a short confirmation.",
            user: "Say OK.",
            maxTokens: 256,
            expectJson: false
        )
        let cleaned = text.trimmingCharacters(in: .whitespacesAndNewlines)
        return cleaned.isEmpty ? "OK" : String(cleaned.prefix(40))
    }

    private static func isModelOrProviderError(_ message: String) -> Bool {
        let lower = message.lowercased()
        return lower.contains("model_not_found") || lower.contains("unknown provider")
    }

    private static func shouldRetryWithoutJsonFormat(_ message: String) -> Bool {
        let lower = message.lowercased()
        return lower.contains("response_format") || lower.contains("json_object")
            || lower.contains("text.format") || lower.contains("structured") || lower.contains("format")
    }

    private static func shouldRetryWithoutReasoningEffort(_ message: String) -> Bool {
        let lower = message.lowercased()
        return lower.contains("reasoning_effort") || lower.contains("unsupported")
            || lower.contains("unrecognized") || lower.contains("unknown")
    }

    private static func callWithParamRetries(
        settings: Settings,
        kind: EndpointKind,
        system: String,
        user: String,
        maxTokens: Int?,
        expectJson: Bool
    ) async throws -> (text: String, finishReason: String) {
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
                guard case .httpError(let status, let msg) = err,
                      status == 400,
                      !isModelOrProviderError(msg) else {
                    throw err
                }
                if !omitJsonFormat && shouldRetryWithoutJsonFormat(msg) {
                    recordLog(level: "info", event: "retry_without_json_format", detail: ["kind": String(describing: kind), "status": status, "msg": msg])
                    omitJsonFormat = true
                    continue
                }
                if kind == .chat && !omitEffort && settings.reasoningEffort != .auto && shouldRetryWithoutReasoningEffort(msg) {
                    recordLog(level: "info", event: "retry_without_reasoning_effort", detail: ["kind": String(describing: kind), "status": status, "msg": msg])
                    omitEffort = true
                    continue
                }
                throw err
            }
        }
    }

    private static func requestWithFallback(
        settings: Settings,
        system: String,
        user: String,
        maxTokens: Int?,
        expectJson: Bool = false
    ) async throws -> (text: String, finishReason: String) {
        let key = sanitizeApiKey(settings.apiKey)
        guard !key.isEmpty else {
            recordLog(level: "error", event: "missing_api_key", detail: ["base": normalizeBase(settings.apiBase), "model": settings.model])
            throw AIClientError.missingApiKey
        }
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

        do {
            return try await callWithParamRetries(settings: settings, kind: primary, system: system, user: user, maxTokens: maxTokens, expectJson: expectJson)
        } catch let primaryError as AIClientError {
            guard case .httpError(let status, let msg) = primaryError,
                  settings.apiMode == .auto,
                  status == 404 || status == 405 || (status == 400 && !isModelOrProviderError(msg)) else {
                throw primaryError
            }
            let secondary: EndpointKind = (primary == .responses) ? .chat : .responses
            recordLog(level: "info", event: "protocol_fallback", detail: [
                "from": String(describing: primary),
                "to": String(describing: secondary),
                "status": status,
                "msg": msg
            ])
            do {
                return try await callWithParamRetries(settings: settings, kind: secondary, system: system, user: user, maxTokens: maxTokens, expectJson: expectJson)
            } catch let secondaryError as AIClientError {
                if case .httpError(_, let secMsg) = secondaryError,
                   secMsg.lowercased().contains("protocol_not_supported") {
                    throw primaryError
                }
                throw secondaryError
            }
        }
    }

    private static func callAnthropic(
        settings: Settings,
        system: String,
        user: String,
        maxTokens: Int?
    ) async throws -> (text: String, finishReason: String) {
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
            "messages": [["role": "user", "content": user]]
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
        let (data, http, elapsedMs) = try await performRequest(request, kind: "anthropic")
        let payload = try decodeAndLogPayload(data: data, http: http, kind: "anthropic", elapsedMs: elapsedMs)
        let meta = extractResponseMeta(payload)
        let text = extractAnthropicText(payload)
        if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            recordLog(level: "error", event: "empty_extracted_text", detail: ["kind": "anthropic", "topKeys": meta.topKeys, "finishReason": meta.finishReason])
            throw AIClientError.emptyResponse
        }
        return (text, meta.finishReason)
    }

    private static func buildEndpointBody(
        settings: Settings,
        kind: EndpointKind,
        system: String,
        user: String,
        maxTokens: Int?,
        omitReasoningEffort: Bool,
        expectJson: Bool,
        omitResponseFormat: Bool
    ) -> [String: Any] {
        let model = settings.model.trimmingCharacters(in: .whitespacesAndNewlines)
        let effort = settings.reasoningEffort
        let useJsonFormat = expectJson && !omitResponseFormat

        switch kind {
        case .responses:
            var body: [String: Any] = [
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
            if useJsonFormat { body["text"] = ["format": ["type": "json_object"]] }
            if expectJson { body["stream"] = true }
            if let maxTokens { body["max_output_tokens"] = maxTokens }
            return body
        case .chat:
            var body: [String: Any] = [
                "model": model,
                "messages": [
                    ["role": "system", "content": system],
                    ["role": "user", "content": user]
                ]
            ]
            if !omitReasoningEffort && effort != .auto {
                body["reasoning_effort"] = effort.rawValue
            }
            if useJsonFormat { body["response_format"] = ["type": "json_object"] }
            if let maxTokens { body["max_tokens"] = maxTokens }
            return body
        }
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
    ) async throws -> (text: String, finishReason: String) {
        guard let url = endpointURL(apiBase: settings.apiBase, kind: kind) else {
            throw AIClientError.invalidEndpoint
        }
        let kindTag = kind == .responses ? "responses" : "chat"
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.timeoutInterval = (maxTokens ?? 9999) <= 256 ? 45 : 180
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer \(sanitizeApiKey(settings.apiKey))", forHTTPHeaderField: "Authorization")
        request.httpBody = try JSONSerialization.data(withJSONObject: buildEndpointBody(
            settings: settings,
            kind: kind,
            system: system,
            user: user,
            maxTokens: maxTokens,
            omitReasoningEffort: omitReasoningEffort,
            expectJson: expectJson,
            omitResponseFormat: omitResponseFormat
        ))

        let (data, http, elapsedMs) = try await performRequest(request, kind: kindTag)
        let payload = try decodeAndLogPayload(data: data, http: http, kind: kindTag, elapsedMs: elapsedMs)
        let meta = extractResponseMeta(payload)
        let text = kind == .responses ? extractResponsesText(payload) : extractChatText(payload)
        if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            let payloadStr = (try? JSONSerialization.data(withJSONObject: payload)).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
            recordLog(level: "error", event: "empty_extracted_text", detail: [
                "kind": kindTag,
                "topKeys": meta.topKeys,
                "finishReason": meta.finishReason,
                "payloadPreview": previewSnippet(payloadStr)
            ])
            throw AIClientError.emptyResponse
        }
        return (text, meta.finishReason)
    }
}
