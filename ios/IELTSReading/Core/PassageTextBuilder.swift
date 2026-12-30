import SwiftUI
import UIKit

enum PassageTextBuilder {
    private static func serifFont(size: CGFloat) -> UIFont {
        let baseDescriptor = UIFont.systemFont(ofSize: size, weight: .regular).fontDescriptor
        if let desc = baseDescriptor.withDesign(.serif) {
            return UIFont(descriptor: desc, size: size)
        }
        return UIFont(name: "Georgia", size: size) ?? UIFont.systemFont(ofSize: size)
    }

    private static func clampedUtf16Range(_ highlight: PassageHighlight, utf16Count: Int) -> NSRange? {
        let safeStart = max(0, min(highlight.start, utf16Count))
        let safeEnd = max(safeStart, min(highlight.end, utf16Count))
        guard safeEnd > safeStart else { return nil }
        return NSRange(location: safeStart, length: safeEnd - safeStart)
    }

    private static func vocabMatches(in text: String, vocabList: [Vocab]) -> [(url: URL, range: NSRange)] {
        guard !vocabList.isEmpty else { return [] }
        let sortedVocab = vocabList.sorted { $0.word.count > $1.word.count }
        let fullRange = NSRange(text.startIndex..., in: text)
        var results: [(URL, NSRange)] = []
        for item in sortedVocab {
            let raw = item.word.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !raw.isEmpty else { continue }
            let escaped = NSRegularExpression.escapedPattern(for: raw)
            let pattern = #"\b"# + escaped + #"(?:s|es|ed|ing|d)?\b"#
            guard let regex = try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive]) else { continue }
            let encoded = item.word.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? item.word
            guard let url = URL(string: "ielts-vocab://\(encoded)") else { continue }
            for match in regex.matches(in: text, range: fullRange) {
                results.append((url, match.range))
            }
        }
        return results
    }

    /// Builds an AttributedString combining user highlights (UTF-16 offsets matching Web),
    /// evidence quote highlights, and clickable vocabulary links (`ielts-vocab://<word>`).
    static func buildAttributedParagraph(
        text: String,
        highlights: [PassageHighlight],
        evidenceRanges: [Range<String.Index>],
        vocabList: [Vocab],
        showVocabMarks: Bool,
        fontSize: CGFloat
    ) -> AttributedString {
        var attributed = AttributedString(text)
        attributed.font = .system(size: fontSize, weight: .regular, design: .serif)
        attributed.foregroundColor = Color(red: 17/255, green: 24/255, blue: 39/255)

        let utf16Count = text.utf16.count
        for h in highlights {
            guard let nsRange = clampedUtf16Range(h, utf16Count: utf16Count),
                  let swiftRange = Range(nsRange, in: text),
                  let lower = AttributedString.Index(swiftRange.lowerBound, within: attributed),
                  let upper = AttributedString.Index(swiftRange.upperBound, within: attributed) else {
                continue
            }
            attributed[lower..<upper].backgroundColor = h.color == .yellow
                ? Color(red: 254/255, green: 240/255, blue: 138/255).opacity(0.65)
                : Color(red: 165/255, green: 243/255, blue: 252/255).opacity(0.65)
        }

        for range in evidenceRanges {
            guard let lower = AttributedString.Index(range.lowerBound, within: attributed),
                  let upper = AttributedString.Index(range.upperBound, within: attributed) else {
                continue
            }
            attributed[lower..<upper].backgroundColor = Color(red: 253/255, green: 230/255, blue: 138/255).opacity(0.85)
            attributed[lower..<upper].underlineStyle = Text.LineStyle(pattern: .solid, color: Color(red: 180/255, green: 83/255, blue: 9/255))
        }

        if showVocabMarks {
            for (url, nsRange) in vocabMatches(in: text, vocabList: vocabList) {
                guard let swiftRange = Range(nsRange, in: text),
                      let lower = AttributedString.Index(swiftRange.lowerBound, within: attributed),
                      let upper = AttributedString.Index(swiftRange.upperBound, within: attributed),
                      attributed[lower..<upper].link == nil else {
                    continue
                }
                attributed[lower..<upper].link = url
                attributed[lower..<upper].foregroundColor = Color(red: 29/255, green: 78/255, blue: 216/255)
                attributed[lower..<upper].underlineStyle = Text.LineStyle(pattern: .dot, color: Color(red: 29/255, green: 78/255, blue: 216/255).opacity(0.6))
            }
        }

        return attributed
    }

    static func buildNSAttributedParagraph(
        text: String,
        highlights: [PassageHighlight],
        evidenceRanges: [Range<String.Index>],
        vocabList: [Vocab],
        showVocabMarks: Bool,
        fontSize: CGFloat
    ) -> NSAttributedString {
        let paraStyle = NSMutableParagraphStyle()
        paraStyle.lineSpacing = 7
        let result = NSMutableAttributedString(
            string: text,
            attributes: [
                .font: serifFont(size: fontSize),
                .foregroundColor: UIColor(red: 17/255, green: 24/255, blue: 39/255, alpha: 1),
                .paragraphStyle: paraStyle
            ]
        )

        let utf16Count = text.utf16.count
        for h in highlights {
            guard let nsRange = clampedUtf16Range(h, utf16Count: utf16Count) else { continue }
            let bgColor = h.color == .yellow
                ? UIColor(red: 254/255, green: 240/255, blue: 138/255, alpha: 0.65)
                : UIColor(red: 165/255, green: 243/255, blue: 252/255, alpha: 0.65)
            result.addAttribute(.backgroundColor, value: bgColor, range: nsRange)
        }

        for range in evidenceRanges {
            let nsRange = NSRange(range, in: text)
            guard nsRange.location != NSNotFound, nsRange.length > 0 else { continue }
            result.addAttributes([
                .backgroundColor: UIColor(red: 253/255, green: 230/255, blue: 138/255, alpha: 0.85),
                .underlineStyle: NSUnderlineStyle.single.rawValue,
                .underlineColor: UIColor(red: 180/255, green: 83/255, blue: 9/255, alpha: 1)
            ], range: nsRange)
        }

        if showVocabMarks {
            for (url, nsRange) in vocabMatches(in: text, vocabList: vocabList) {
                var alreadyLinked = false
                result.enumerateAttribute(.link, in: nsRange, options: []) { val, _, stop in
                    if val != nil {
                        alreadyLinked = true
                        stop.pointee = true
                    }
                }
                if alreadyLinked { continue }
                result.addAttributes([
                    .link: url,
                    .foregroundColor: UIColor(red: 29/255, green: 78/255, blue: 216/255, alpha: 1),
                    .underlineStyle: NSUnderlineStyle.patternDot.rawValue | NSUnderlineStyle.single.rawValue,
                    .underlineColor: UIColor(red: 29/255, green: 78/255, blue: 216/255, alpha: 0.6)
                ], range: nsRange)
            }
        }

        return result
    }

    static func plainSerifNSAttributedString(
        _ text: String,
        fontSize: CGFloat,
        lineSpacing: CGFloat = 4
    ) -> NSAttributedString {
        let style = NSMutableParagraphStyle()
        style.lineSpacing = lineSpacing
        return NSAttributedString(
            string: text,
            attributes: [
                .font: serifFont(size: fontSize),
                .foregroundColor: UIColor(red: 17/255, green: 24/255, blue: 39/255, alpha: 1),
                .paragraphStyle: style
            ]
        )
    }

    static func sentenceRanges(in text: String) -> [(text: String, startUtf16: Int, endUtf16: Int)] {
        guard !text.isEmpty else { return [] }
        var result: [(String, Int, Int)] = []
        let nsText = text as NSString
        nsText.enumerateSubstrings(in: NSRange(location: 0, length: nsText.length), options: [.bySentences]) { substring, substringRange, _, _ in
            guard let sub = substring?.trimmingCharacters(in: .whitespacesAndNewlines), !sub.isEmpty else { return }
            result.append((sub, substringRange.location, substringRange.location + substringRange.length))
        }
        if result.isEmpty {
            result.append((text, 0, nsText.length))
        }
        return result
    }
}
