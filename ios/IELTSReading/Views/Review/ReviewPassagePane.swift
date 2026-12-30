import SwiftUI

extension ReviewView {
    var passagePane: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    HStack(spacing: 12) {
                        Toggle("译文", isOn: $showTranslation)
                            .toggleStyle(.button)
                            .font(.caption.weight(.medium))
                        Toggle("词标", isOn: $showVocabMarks)
                            .toggleStyle(.button)
                            .font(.caption.weight(.medium))
                        Spacer()
                        if evidenceParagraphLabel != nil {
                            Button("清除定位") {
                                evidenceParagraphLabel = nil
                                evidenceQuote = nil
                            }
                            .font(.caption)
                            .foregroundStyle(Theme.warning)
                        }
                    }

                    ForEach(passage.paragraphs) { para in
                        let pHighlights = store.highlights(for: passage.id, paragraphLabel: para.label)
                        let evidenceRanges: [Range<String.Index>] = (evidenceParagraphLabel == para.label)
                            ? QuoteMatcher.findQuoteRanges(paragraphEn: para.en, quote: evidenceQuote)
                            : []
                        let attr = PassageTextBuilder.buildNSAttributedParagraph(
                            text: para.en,
                            highlights: pHighlights,
                            evidenceRanges: evidenceRanges,
                            vocabList: passage.vocab,
                            showVocabMarks: showVocabMarks,
                            fontSize: store.doc.settings.fontSize.bodyPointSize
                        )

                        VStack(alignment: .leading, spacing: 10) {
                            HStack {
                                PillBadge(
                                    text: "Paragraph \(para.label)",
                                    foreground: evidenceParagraphLabel == para.label ? Theme.warning : Theme.ink,
                                    background: evidenceParagraphLabel == para.label ? Theme.warningSoft : Theme.surfaceMuted
                                )
                                Spacer()
                            }

                            SelectablePassageTextView(attributedText: attr) { word in
                                if let found = passage.vocab.first(where: { $0.word.caseInsensitiveCompare(word) == .orderedSame }) {
                                    activeVocabSheet = found
                                }
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)

                            if showTranslation && !para.zh.isEmpty {
                                Text(para.zh)
                                    .font(.subheadline)
                                    .foregroundStyle(Theme.inkSecondary)
                                    .lineSpacing(4)
                                    .padding(10)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    .background(Theme.surfaceMuted)
                                    .clipShape(RoundedRectangle(cornerRadius: 8))
                            }
                        }
                        .cardStyle(
                            padding: 14,
                            background: evidenceParagraphLabel == para.label ? Theme.warningSoft.opacity(0.35) : Theme.card
                        )
                        .id("para-\(para.label)")
                    }
                }
                .padding(16)
            }
            .onAppear {
                if let label = scrollTargetParagraph {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) {
                        withAnimation { proxy.scrollTo("para-\(label)", anchor: .top) }
                        scrollTargetParagraph = nil
                    }
                }
            }
            .onChange(of: scrollTargetParagraph) { _, newVal in
                if let label = newVal {
                    withAnimation { proxy.scrollTo("para-\(label)", anchor: .top) }
                    scrollTargetParagraph = nil
                }
            }
        }
    }
}
