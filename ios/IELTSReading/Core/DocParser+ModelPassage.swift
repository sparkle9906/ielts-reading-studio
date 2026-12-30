import Foundation

extension DocParser {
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

    private static func escapeControlCharsInStrings(_ input: String) -> String {
        var out = ""
        var inString = false
        var escaped = false
        for ch in input {
            if !inString {
                if ch == "\"" { inString = true }
                out.append(ch)
                continue
            }
            if escaped {
                out.append(ch)
                escaped = false
            } else if ch == "\\" {
                out.append(ch)
                escaped = true
            } else if ch == "\"" {
                out.append(ch)
                inString = false
            } else if ch == "\n" {
                out.append("\\n")
            } else if ch == "\r" {
                out.append("\\r")
            } else if ch == "\t" {
                out.append("\\t")
            } else {
                out.append(ch)
            }
        }
        return out
    }

    private static func stripTrailingCommas(_ input: String) -> String {
        var result = ""
        var inString = false
        var escaped = false
        let chars = Array(input)
        var i = 0
        while i < chars.count {
            let ch = chars[i]
            if inString {
                result.append(ch)
                if escaped { escaped = false }
                else if ch == "\\" { escaped = true }
                else if ch == "\"" { inString = false }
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
                while j < chars.count && chars[j].isWhitespace { j += 1 }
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

    private static func repairJsonText(_ input: String) -> String {
        stripTrailingCommas(escapeControlCharsInStrings(input))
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
                if escaped { escaped = false }
                else if ch == "\\" { escaped = true }
                else if ch == "\"" { inString = false }
            } else if ch == "\"" {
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

    private static func parseIntValue(_ raw: Any?) -> Int? {
        if let n = raw as? NSNumber { return n.intValue }
        if let s = raw as? String { return Int(s.trimmingCharacters(in: .whitespacesAndNewlines)) }
        return nil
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
                    return [
                        "label": firstNonEmptyString(obj, keys: ["label", "id", "letter", "paragraph", "name"]) ?? label,
                        "en": firstNonEmptyString(obj, keys: ["en", "text", "content", "body", "english", "enText"]) ?? "",
                        "zh": firstNonEmptyString(obj, keys: ["zh", "translation", "zhText", "chinese", "cn"]) ?? ""
                    ]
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
                out.append([
                    "label": extractParagraphLabel(rawLabel, fallbackIndex: idx),
                    "en": firstNonEmptyString(row, keys: ["en", "text", "content", "body", "english", "enText"]) ?? "",
                    "zh": firstNonEmptyString(row, keys: ["zh", "translation", "zhText", "chinese", "cn"]) ?? ""
                ])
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

    private static func extractAnswerAndExtras(_ rawAnswer: Any?) -> (answer: String, extraAlts: [String]) {
        if let s = rawAnswer as? String { return (s, []) }
        if let n = rawAnswer as? NSNumber { return (n.stringValue, []) }
        if let arrAns = rawAnswer as? [Any] {
            let strs = arrAns.compactMap { $0 as? String }
                .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                .filter { !$0.isEmpty }
            return (strs.first ?? "", Array(strs.dropFirst()))
        }
        return ("", [])
    }

    private static func normalizeModelQuestion(_ q: [String: Any], defaultNumber: Int) -> (value: [String: Any], nextNumber: Int) {
        let number = parseIntValue(q["number"]) ?? defaultNumber
        let (answer, extraAlts) = extractAnswerAndExtras(q["answer"])
        var alts: [String] = []
        if let arrAlt = q["alternates"] as? [Any] {
            alts = arrAlt.compactMap { $0 as? String }
                .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                .filter { !$0.isEmpty }
        } else if let strAlt = q["alternates"] as? String {
            let trimmed = strAlt.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty { alts = [trimmed] }
        }
        alts.append(contentsOf: extraAlts)

        var nextQ: [String: Any] = [
            "number": number,
            "stemEn": firstNonEmptyString(q, keys: ["stemEn", "stem", "question", "text", "prompt"]) ?? "Question \(number)",
            "stemZh": firstNonEmptyString(q, keys: ["stemZh", "translation", "zh", "stem_zh"]) ?? "",
            "answer": answer,
            "explanation": firstNonEmptyString(q, keys: ["explanation", "analysis", "reason"]) ?? ""
        ]
        if !alts.isEmpty { nextQ["alternates"] = alts }
        if let qOpts = normalizeModelOptions(q["options"]) { nextQ["options"] = qOpts }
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
        return (nextQ, number + 1)
    }

    private static func normalizeModelGroups(_ raw: Any?) -> [[String: Any]] {
        guard let arr = raw as? [Any] else { return [] }
        var seqNumber = 1
        var out: [[String: Any]] = []
        for gItem in arr {
            guard let g = gItem as? [String: Any] else { continue }
            var nextG: [String: Any] = ["kind": normalizeModelKind(g["kind"])]
            if let b = g["reuse"] as? Bool { nextG["reuse"] = b }
            else if let s = g["reuse"] as? String { nextG["reuse"] = (s.lowercased() == "true") }
            else { nextG["reuse"] = false }

            if let lim = parseIntValue(g["wordLimit"]) { nextG["wordLimit"] = lim }
            if let opts = normalizeModelOptions(g["options"]) { nextG["options"] = opts }

            let rawQs = g["questions"] as? [Any] ?? []
            var questions: [[String: Any]] = []
            for qItem in rawQs {
                guard let q = qItem as? [String: Any] else { continue }
                let normalized = normalizeModelQuestion(q, defaultNumber: seqNumber)
                seqNumber = normalized.nextNumber
                questions.append(normalized.value)
            }
            nextG["questions"] = questions
            out.append(nextG)
        }
        return out
    }

    private static func normalizeModelVocab(_ raw: Any?) -> [[String: Any]] {
        guard let arr = raw as? [Any] else { return [] }
        return arr.compactMap { item in
            guard let row = item as? [String: Any],
                  let word = firstNonEmptyString(row, keys: ["word", "term", "vocab"]) else { return nil }
            return [
                "word": word,
                "ipa": (row["ipa"] as? String) ?? "",
                "pos": (row["pos"] as? String) ?? "",
                "glossZh": firstNonEmptyString(row, keys: ["glossZh", "gloss", "meaning", "zh", "definition"]) ?? "",
                "otherSenses": (row["otherSenses"] as? String) ?? "",
                "collocations": (row["collocations"] as? String) ?? "",
                "usage": (row["usage"] as? String) ?? "",
                "exampleEn": (row["exampleEn"] as? String) ?? "",
                "exampleZh": (row["exampleZh"] as? String) ?? ""
            ]
        }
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
        let suggestedMinutes = parseIntValue(row["suggestedMinutes"]) ?? 20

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
        passage.groups = passage.groups.map(sanitizeModelGroup)
        return passage
    }

    private static func sanitizeModelGroup(_ group: QuestionGroup) -> QuestionGroup {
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
}
