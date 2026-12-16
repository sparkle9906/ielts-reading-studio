import Foundation

enum QuoteMatcher {
    private static func buildFuzzyPattern(for fragment: String) -> NSRegularExpression? {
        let trimmed = fragment.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.count >= 3 else { return nil }
        let tokens = trimmed.components(separatedBy: .whitespacesAndNewlines).filter { !$0.isEmpty }
        guard !tokens.isEmpty else { return nil }

        let patternTokens = tokens.map { token -> String in
            let escaped = NSRegularExpression.escapedPattern(for: token)
            var out = ""
            out.reserveCapacity(escaped.count * 2)
            for ch in escaped {
                switch ch {
                case "'", "’", "‘": out += "['’‘]"
                case "\"", "“", "”": out += "[\"“”]"
                case "-", "–", "—": out += "[-–—]"
                default: out.append(ch)
                }
            }
            return out
        }
        let pattern = patternTokens.joined(separator: #"\s+"#)
        return try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive])
    }

    /// Returns character offset ranges (UTF-16 / Swift String Character indices converted to Int offsets matching JS string `.length` / UTF-16 or Character indices).
    static func findQuoteRanges(paragraphEn: String, quote: String?) -> [Range<String.Index>] {
        guard let quote, !paragraphEn.isEmpty else { return [] }
        let cleaned = quote.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleaned.isEmpty else { return [] }

        let splitRegex = try? NSRegularExpression(pattern: #"\s*(?:\.{3}|…)\s*"#)
        let fullRange = NSRange(cleaned.startIndex..., in: cleaned)
        var fragments: [String] = []
        if let splitRegex {
            var last = cleaned.startIndex
            splitRegex.enumerateMatches(in: cleaned, range: fullRange) { match, _, _ in
                guard let match, let r = Range(match.range, in: cleaned) else { return }
                let part = String(cleaned[last..<r.lowerBound]).trimmingCharacters(in: .whitespacesAndNewlines)
                if part.count >= 4 { fragments.append(part) }
                last = r.upperBound
            }
            let tail = String(cleaned[last...]).trimmingCharacters(in: .whitespacesAndNewlines)
            if tail.count >= 4 { fragments.append(tail) }
        }

        let targets = fragments.isEmpty ? [cleaned] : fragments
        var rawRanges: [Range<String.Index>] = []
        let paraNSRange = NSRange(paragraphEn.startIndex..., in: paragraphEn)

        for part in targets {
            guard let regex = buildFuzzyPattern(for: part),
                  let match = regex.firstMatch(in: paragraphEn, range: paraNSRange),
                  match.range.length > 0,
                  let swiftRange = Range(match.range, in: paragraphEn) else {
                continue
            }
            rawRanges.append(swiftRange)
        }

        guard !rawRanges.isEmpty else { return [] }
        rawRanges.sort {
            if $0.lowerBound != $1.lowerBound { return $0.lowerBound < $1.lowerBound }
            return $0.upperBound < $1.upperBound
        }

        var merged: [Range<String.Index>] = [rawRanges[0]]
        for curr in rawRanges.dropFirst() {
            if curr.lowerBound <= merged[merged.count - 1].upperBound {
                let prev = merged[merged.count - 1]
                merged[merged.count - 1] = prev.lowerBound..<max(prev.upperBound, curr.upperBound)
            } else {
                merged.append(curr)
            }
        }
        return merged
    }
}
