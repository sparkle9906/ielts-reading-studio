import Foundation

extension AIClient {
    static func extractResponseMeta(_ payload: [String: Any]) -> (topKeys: [String], finishReason: String) {
        let topKeys = Array(payload.keys.sorted().prefix(12))
        if let choices = payload["choices"] as? [[String: Any]],
           let reason = choices.first?["finish_reason"] as? String, !reason.isEmpty {
            return (topKeys, reason)
        }
        if let candidates = payload["candidates"] as? [[String: Any]],
           let reason = candidates.first?["finishReason"] as? String, !reason.isEmpty {
            return (topKeys, reason)
        }
        if let stopReason = payload["stop_reason"] as? String, !stopReason.isEmpty {
            return (topKeys, stopReason)
        }
        if let inc = payload["incomplete_details"] as? [String: Any],
           let reason = inc["reason"] as? String, !reason.isEmpty {
            return (topKeys, "incomplete:\(reason)")
        }
        if let status = payload["status"] as? String, status != "completed", !status.isEmpty {
            return (topKeys, status)
        }
        return (topKeys, "")
    }

    static func parseApiResponseBody(data: Data, kind: String) throws -> [String: Any]? {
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

    private static func extractSseEvent(_ event: [String: Any]) -> (delta: String?, fallback: String?) {
        if let eventType = event["type"] as? String, !eventType.isEmpty {
            switch eventType {
            case "response.output_text.delta":
                return (event["delta"] as? String, nil)
            case "response.output_text.done":
                return (nil, event["text"] as? String)
            case "response.completed":
                if let resp = event["response"] as? [String: Any] {
                    return (nil, extractResponsesText(resp))
                }
                return (nil, nil)
            case "content_block_delta":
                if let d = event["delta"] as? [String: Any], (d["type"] as? String) == "text_delta" {
                    return (d["text"] as? String, nil)
                }
                return (nil, nil)
            default:
                return (nil, nil)
            }
        }

        if let d = event["delta"] as? String { return (d, nil) }
        if let d = event["delta"] as? [String: Any] {
            if let t = d["text"] as? String { return (t, nil) }
            if let c = d["content"] as? String { return (c, nil) }
        }
        let chatText = extractChatText(event)
        return (chatText.isEmpty ? nil : chatText, nil)
    }

    static func assembleSseText(_ rawSse: String) -> String {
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
            let (delta, fallback) = extractSseEvent(event)
            if let delta { deltaChunks.append(delta) }
            if let fallback, fallback.count > completedFallback.count {
                completedFallback = fallback
            }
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

    static func extractAnthropicText(_ payload: [String: Any]) -> String {
        let contentParts = payload["content"] as? [[String: Any]] ?? []
        return contentParts
            .filter { ($0["type"] as? String) == "text" }
            .compactMap { $0["text"] as? String }
            .joined()
    }

    static func extractResponsesText(_ payload: [String: Any]) -> String {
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

    static func extractChatText(_ payload: [String: Any]) -> String {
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
}
