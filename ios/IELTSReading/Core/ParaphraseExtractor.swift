import Foundation

struct ParaphraseItem: Identifiable, Hashable {
    let id: String
    let stemExpr: String
    let passageExpr: String
    let note: String?
    let exampleEn: String?
    let exampleZh: String?
    let passageId: String
    let passageTitleEn: String
    let passageTitleZh: String
    let questionNumber: Int
    let kind: QuestionKind
}

enum ParaphraseExtractor {
    private static let trimChars = CharacterSet.whitespacesAndNewlines
        .union(CharacterSet(charactersIn: "'\"“”‘’()（）"))

    private static let enSplitRegex = try? NSRegularExpression(
        pattern: #"([.!?]["”’)]*)\s+(?=[A-Z“"'0-9])"#
    )
    private static let abbrevEndRegex = try? NSRegularExpression(
        pattern: #"(?:\b(?:Mr|Mrs|Ms|Dr|Prof|St|vs|etc|e\.g|i\.e|Fig|No|al)\.$)"#,
        options: [.caseInsensitive]
    )
    private static let zhSplitRegex = try? NSRegularExpression(
        pattern: #"([。！？]+[”’）)]*)"#
    )
    private static let headingStemRegex = try? NSRegularExpression(
        pattern: #"^Paragraph\s+[A-Z]$"#,
        options: [.caseInsensitive]
    )
    private static let prefixRegex = try? NSRegularExpression(
        pattern: #"^(?:同义替换|解析|说明)(?:\s*/\s*(?:同义替换|解析|说明))*\s*[：:]\s*"#
    )
    private static let noteRegex = try? NSRegularExpression(
        pattern: #"^(.*?)（([^）]*)）\s*$"#
    )

    private static func containsHan(_ text: String) -> Bool {
        for scalar in text.unicodeScalars {
            if (0x4E00...0x9FFF).contains(scalar.value)
                || (0x3400...0x4DBF).contains(scalar.value)
                || (0x20000...0x2A6DF).contains(scalar.value) {
                return true
            }
        }
        return false
    }

    private static func stripPrefix(_ line: String) -> String {
        let trimmed = line.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let regex = prefixRegex else { return trimmed }
        let range = NSRange(trimmed.startIndex..., in: trimmed)
        return regex.stringByReplacingMatches(in: trimmed, range: range, withTemplate: "")
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private static func splitNote(_ rawRight: String) -> (expr: String, note: String?) {
        let trimmed = rawRight.trimmingCharacters(in: .whitespacesAndNewlines)
        if let regex = noteRegex,
           let match = regex.firstMatch(in: trimmed, range: NSRange(trimmed.startIndex..., in: trimmed)),
           let r1 = Range(match.range(at: 1), in: trimmed),
           let r2 = Range(match.range(at: 2), in: trimmed) {
            let note = String(trimmed[r2]).trimmingCharacters(in: .whitespacesAndNewlines)
            if containsHan(note) {
                return (String(trimmed[r1]).trimmingCharacters(in: .whitespacesAndNewlines), note)
            }
        }
        return (trimmed, nil)
    }

    static func splitEnSentences(_ text: String) -> [String] {
        guard let regex = enSplitRegex else { return [text] }
        let nsText = text as NSString
        let matches = regex.matches(in: text, range: NSRange(location: 0, length: nsText.length))
        var out: [String] = []
        var start = 0
        for match in matches {
            let punctRange = match.range(at: 1)
            let end = punctRange.location + punctRange.length
            let candidate = nsText.substring(with: NSRange(location: start, length: end - start))
            let trimmedCand = candidate.trimmingCharacters(in: .whitespacesAndNewlines)
            if let abbrev = abbrevEndRegex,
               abbrev.firstMatch(in: trimmedCand, range: NSRange(trimmedCand.startIndex..., in: trimmedCand)) != nil {
                continue
            }
            if !trimmedCand.isEmpty { out.append(trimmedCand) }
            start = match.range.location + match.range.length
        }
        if start < nsText.length {
            let rest = nsText.substring(from: start).trimmingCharacters(in: .whitespacesAndNewlines)
            if !rest.isEmpty { out.append(rest) }
        }
        return out
    }

    static func splitZhSentences(_ text: String) -> [String] {
        guard let regex = zhSplitRegex else { return [text] }
        let nsText = text as NSString
        let matches = regex.matches(in: text, range: NSRange(location: 0, length: nsText.length))
        var out: [String] = []
        var start = 0
        for match in matches {
            let end = match.range.location + match.range.length
            let part = nsText.substring(with: NSRange(location: start, length: end - start))
                .trimmingCharacters(in: .whitespacesAndNewlines)
            if !part.isEmpty { out.append(part) }
            start = end
        }
        if start < nsText.length {
            let rest = nsText.substring(from: start).trimmingCharacters(in: .whitespacesAndNewlines)
            if !rest.isEmpty { out.append(rest) }
        }
        return out
    }

    private static func normalizeForMatch(_ text: String) -> String {
        text
            .replacingOccurrences(of: "\u{2013}", with: "-")
            .replacingOccurrences(of: "\u{2014}", with: "-")
            .replacingOccurrences(of: "\u{2212}", with: "-")
            .replacingOccurrences(of: "‘", with: "'")
            .replacingOccurrences(of: "’", with: "'")
            .replacingOccurrences(of: "“", with: "\"")
            .replacingOccurrences(of: "”", with: "\"")
            .replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()
    }

    private static func extractCandidates(_ passageExpr: String) -> [String] {
        passageExpr
            .components(separatedBy: "/")
            .map { $0.trimmingCharacters(in: trimChars) }
            .filter { !$0.isEmpty }
    }

    private static func alignZhSentence(enSents: [String], zhSents: [String], sentIdx: Int) -> String? {
        guard !zhSents.isEmpty else { return nil }
        if enSents.count == zhSents.count {
            return zhSents[sentIdx]
        }

        let totalEn = max(1, enSents.reduce(0) { $0 + $1.count })
        var enStart = 0
        for i in 0..<sentIdx {
            enStart += enSents[i].count
        }
        let startRatio = Double(enStart) / Double(totalEn)
        let endRatio = Double(enStart + enSents[sentIdx].count) / Double(totalEn)
        let targetMid = (startRatio + endRatio) / 2.0

        let totalZh = max(1, zhSents.reduce(0) { $0 + $1.count })
        var zhStart = 0
        var inRange: [String] = []
        var closest = zhSents[0]
        var closestDist = Double.infinity

        for zh in zhSents {
            let zhMid = (Double(zhStart) + Double(zh.count) / 2.0) / Double(totalZh)
            zhStart += zh.count
            if zhMid >= startRatio && zhMid <= endRatio {
                inRange.append(zh)
            }
            let dist = abs(zhMid - targetMid)
            if dist < closestDist {
                closestDist = dist
                closest = zh
            }
        }

        return inRange.isEmpty ? closest : inRange.joined()
    }

    private static func findSentenceIndexByQuote(_ normSents: [String], quote: String?) -> Int? {
        guard let quote, !quote.isEmpty else { return nil }
        let parts = quote
            .replacingOccurrences(of: "…", with: "...")
            .components(separatedBy: "...")
            .map(normalizeForMatch)
            .filter { !$0.isEmpty }
        guard !parts.isEmpty else { return nil }

        if let allHit = normSents.firstIndex(where: { s in parts.allSatisfy { s.contains($0) } }) {
            return allHit
        }
        guard let longest = parts.max(by: { $0.count < $1.count }) else { return nil }
        if let longestHit = normSents.firstIndex(where: { $0.contains(longest) }) {
            return longestHit
        }
        guard longest.count > 20 else { return nil }
        let prefix = String(longest.prefix(20))
        return normSents.firstIndex { $0.contains(prefix) }
    }

    private static func findSentence(
        in paragraph: Paragraph,
        candidates: [String],
        locateQuote: String? = nil
    ) -> (exampleEn: String?, exampleZh: String?)? {
        let enSents = splitEnSentences(paragraph.en)
        let zhSents = splitZhSentences(paragraph.zh)
        let normSents = enSents.map(normalizeForMatch)

        let sentIdx = normSents.firstIndex { s in candidates.contains { s.contains($0) } }
            ?? findSentenceIndexByQuote(normSents, quote: locateQuote)
        guard let idx = sentIdx else { return nil }
        return (enSents[idx], alignZhSentence(enSents: enSents, zhSents: zhSents, sentIdx: idx))
    }

    private static func fallbackExample(question: Question, targetPara: Paragraph?) -> (exampleEn: String?, exampleZh: String?) {
        let trimmedQuote = question.locateQuote?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let trimmedStemEn = question.stemEn.trimmingCharacters(in: .whitespacesAndNewlines)
        let isHeadingPlaceholder = headingStemRegex?.firstMatch(
            in: trimmedStemEn,
            range: NSRange(trimmedStemEn.startIndex..., in: trimmedStemEn)
        ) != nil
        let fallbackEn: String? = !trimmedQuote.isEmpty
            ? trimmedQuote
            : (!isHeadingPlaceholder && !trimmedStemEn.isEmpty ? trimmedStemEn : nil)

        let trimmedStemZh = question.stemZh.trimmingCharacters(in: .whitespacesAndNewlines)
        let trimmedParaZh = targetPara?.zh.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let fallbackZh: String? = !trimmedStemZh.isEmpty
            ? trimmedStemZh
            : (!trimmedParaZh.isEmpty ? trimmedParaZh : nil)

        return (fallbackEn, fallbackZh)
    }

    private static func findExample(
        passage: Passage,
        question: Question,
        passageExpr: String
    ) -> (exampleEn: String?, exampleZh: String?) {
        let candidates = extractCandidates(passageExpr)
            .map(normalizeForMatch)
            .filter { !$0.isEmpty }

        let targetPara = question.locateParagraph.flatMap { label in
            passage.paragraphs.first { $0.label == label }
        }

        if let para = targetPara, let match = findSentence(in: para, candidates: candidates, locateQuote: question.locateQuote) {
            return match
        }

        for other in passage.paragraphs where other.label != targetPara?.label {
            if let match = findSentence(in: other, candidates: candidates) {
                return match
            }
        }

        return fallbackExample(question: question, targetPara: targetPara)
    }

    private static func mergeRanges(_ ranges: [Range<String.Index>]) -> [Range<String.Index>] {
        let sorted = ranges.sorted {
            if $0.lowerBound != $1.lowerBound { return $0.lowerBound < $1.lowerBound }
            return $0.upperBound > $1.upperBound
        }
        var merged: [Range<String.Index>] = []
        for r in sorted {
            if let last = merged.last, r.lowerBound < last.upperBound {
                if r.upperBound > last.upperBound {
                    merged[merged.count - 1] = last.lowerBound..<r.upperBound
                }
            } else {
                merged.append(r)
            }
        }
        return merged
    }

    static func highlightRanges(in sentence: String, passageExpr: String) -> [Range<String.Index>] {
        guard !sentence.isEmpty else { return [] }
        let candidates = extractCandidates(passageExpr).sorted { $0.count > $1.count }
        guard !candidates.isEmpty else { return [] }

        var rawRanges: [Range<String.Index>] = []
        let fullNSRange = NSRange(sentence.startIndex..., in: sentence)

        for cand in candidates {
            let tokens = cand.components(separatedBy: .whitespacesAndNewlines).filter { !$0.isEmpty }
            guard !tokens.isEmpty else { continue }
            let escaped = tokens.map { NSRegularExpression.escapedPattern(for: $0) }.joined(separator: #"\s+"#)
            let startsWord = cand.first?.isLetter == true || cand.first?.isNumber == true
            let endsWord = cand.last?.isLetter == true || cand.last?.isNumber == true
            let boundaryPattern = "\(startsWord ? "(?<![A-Za-z0-9])" : "")\(escaped)\(endsWord ? "(?![A-Za-z0-9])" : "")"

            var matched = false
            if let regex = try? NSRegularExpression(pattern: boundaryPattern, options: [.caseInsensitive]) {
                for m in regex.matches(in: sentence, range: fullNSRange) {
                    if let r = Range(m.range, in: sentence), !r.isEmpty {
                        matched = true
                        rawRanges.append(r)
                    }
                }
            }
            if !matched, let fallbackRegex = try? NSRegularExpression(pattern: escaped, options: [.caseInsensitive]) {
                for m in fallbackRegex.matches(in: sentence, range: fullNSRange) {
                    if let r = Range(m.range, in: sentence), !r.isEmpty {
                        rawRanges.append(r)
                    }
                }
            }
        }

        return mergeRanges(rawRanges)
    }

    private static func parseExplanationPairs(_ explanation: String) -> [(stemExpr: String, passageExpr: String, note: String?)] {
        guard !explanation.isEmpty else { return [] }
        var pairs: [(String, String, String?)] = []
        for rawLine in explanation.components(separatedBy: "\n") where rawLine.contains("≈") {
            let line = stripPrefix(rawLine)
            for chunk in line.components(separatedBy: CharacterSet(charactersIn: "；;")) {
                guard let idx = chunk.firstIndex(of: "≈") else { continue }
                let stemExpr = stripPrefix(String(chunk[..<idx]))
                let parsedRight = splitNote(String(chunk[chunk.index(after: idx)...]))
                if stemExpr.isEmpty || parsedRight.expr.isEmpty { continue }
                if containsHan(stemExpr) || containsHan(parsedRight.expr) { continue }
                pairs.append((stemExpr, parsedRight.expr, parsedRight.note))
            }
        }
        return pairs
    }

    static func extractParaphrases(passages: [Passage], progress: [String: PassageProgress]) -> [ParaphraseItem] {
        var seen = Set<String>()
        var out: [ParaphraseItem] = []

        for passage in passages where !(progress[passage.id]?.attempts.isEmpty ?? true) {
            for group in passage.groups {
                for question in group.questions {
                    for pair in parseExplanationPairs(question.explanation) {
                        let dedupeKey = "\(pair.stemExpr.lowercased())||\(pair.passageExpr.lowercased())"
                        if seen.contains(dedupeKey) { continue }
                        seen.insert(dedupeKey)

                        let example = findExample(passage: passage, question: question, passageExpr: pair.passageExpr)
                        out.append(ParaphraseItem(
                            id: "\(passage.id)-q\(question.number)-\(out.count)",
                            stemExpr: pair.stemExpr,
                            passageExpr: pair.passageExpr,
                            note: pair.note,
                            exampleEn: example.exampleEn,
                            exampleZh: example.exampleZh,
                            passageId: passage.id,
                            passageTitleEn: passage.titleEn,
                            passageTitleZh: passage.titleZh,
                            questionNumber: question.number,
                            kind: group.kind
                        ))
                    }
                }
            }
        }

        return out
    }
}
