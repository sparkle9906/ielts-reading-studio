import SwiftUI

struct ExamPassagePane: View {
    let passage: Passage
    let highlights: [PassageHighlight]
    let fontSize: CGFloat
    @Binding var activeHighlightColor: HighlightColor
    let onOpenHighlight: (Paragraph) -> Void

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                HStack(spacing: 8) {
                    PillBadge(
                        text: passage.difficulty.displayLabel,
                        foreground: Theme.primary,
                        background: Theme.primarySoft,
                        border: Theme.primary.opacity(0.2)
                    )
                    Spacer()
                    Picker("", selection: $activeHighlightColor) {
                        Text("黄标").tag(HighlightColor.yellow)
                        Text("青标").tag(HighlightColor.cyan)
                    }
                    .pickerStyle(.segmented)
                    .frame(width: 116)
                }

                Text(passage.titleEn)
                    .font(.system(size: 23, weight: .bold, design: .serif))
                    .foregroundStyle(Theme.ink)
                    .fixedSize(horizontal: false, vertical: true)

                ForEach(passage.paragraphs) { para in
                    ExamParagraphCard(
                        paragraph: para,
                        highlights: highlights.filter { $0.paragraphLabel == para.label },
                        fontSize: fontSize,
                        onOpenHighlight: { onOpenHighlight(para) }
                    )
                }
            }
            .padding(16)
        }
        .scrollDismissesKeyboard(.interactively)
    }
}

private struct ExamParagraphCard: View {
    let paragraph: Paragraph
    let highlights: [PassageHighlight]
    let fontSize: CGFloat
    let onOpenHighlight: () -> Void

    @State private var attributed: AttributedString

    private static func makeAttributed(text: String, highlights: [PassageHighlight], fontSize: CGFloat) -> AttributedString {
        PassageTextBuilder.buildAttributedParagraph(
            text: text,
            highlights: highlights,
            evidenceRanges: [],
            vocabList: [],
            showVocabMarks: false,
            fontSize: fontSize
        )
    }

    init(
        paragraph: Paragraph,
        highlights: [PassageHighlight],
        fontSize: CGFloat,
        onOpenHighlight: @escaping () -> Void
    ) {
        self.paragraph = paragraph
        self.highlights = highlights
        self.fontSize = fontSize
        self.onOpenHighlight = onOpenHighlight
        _attributed = State(initialValue: Self.makeAttributed(text: paragraph.en, highlights: highlights, fontSize: fontSize))
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                PillBadge(text: "Paragraph \(paragraph.label)", foreground: Theme.ink, background: Theme.surfaceMuted)
                Spacer()
                Button(action: onOpenHighlight) {
                    Label(highlights.isEmpty ? "荧光笔" : "荧光笔 (\(highlights.count))", systemImage: "highlighter")
                        .font(.caption.weight(.medium))
                        .foregroundStyle(highlights.isEmpty ? Theme.inkMuted : Theme.warning)
                }
                .buttonStyle(.plain)
            }

            Text(attributed)
                .lineSpacing(7)
                .textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)
        }
        .cardStyle(padding: 14)
        .onChange(of: highlights) { _, nextHighlights in
            attributed = Self.makeAttributed(text: paragraph.en, highlights: nextHighlights, fontSize: fontSize)
        }
        .onChange(of: fontSize) { _, nextSize in
            attributed = Self.makeAttributed(text: paragraph.en, highlights: highlights, fontSize: nextSize)
        }
    }
}

struct ParagraphHighlightSheet: View {
    @Environment(DocStore.self) private var store
    @Environment(\.dismiss) private var dismiss

    let passageId: String
    let paragraph: Paragraph
    let activeColor: HighlightColor

    private var sentences: [(text: String, startUtf16: Int, endUtf16: Int)] {
        PassageTextBuilder.sentenceRanges(in: paragraph.en)
    }

    var body: some View {
        NavigationStack {
            List {
                let current = store.highlights(for: passageId, paragraphLabel: paragraph.label)
                Section("点击句子添加或取消荧光标注") {
                    ForEach(Array(sentences.enumerated()), id: \.offset) { _, sentence in
                        let existing = current.first {
                            $0.start == sentence.startUtf16 && $0.end == sentence.endUtf16
                        }
                        Button {
                            if let existing {
                                store.removeHighlight(passageId: passageId, highlightId: existing.id)
                            } else {
                                store.addHighlight(
                                    passageId: passageId,
                                    paragraphLabel: paragraph.label,
                                    start: sentence.startUtf16,
                                    end: sentence.endUtf16,
                                    color: activeColor
                                )
                            }
                        } label: {
                            HStack(alignment: .top, spacing: 10) {
                                Image(systemName: existing != nil ? "checkmark.circle.fill" : "circle")
                                    .foregroundStyle(existing != nil ? Theme.warning : Theme.inkMuted)
                                    .padding(.top, 2)
                                Text(sentence.text)
                                    .font(.system(size: 15, design: .serif))
                                    .foregroundStyle(Theme.ink)
                                    .padding(6)
                                    .background(
                                        existing == nil ? Color.clear :
                                            (existing!.color == .yellow ? Color.yellow.opacity(0.28) : Color.cyan.opacity(0.25))
                                    )
                                    .clipShape(RoundedRectangle(cornerRadius: 6))
                            }
                        }
                        .buttonStyle(.plain)
                    }
                }

                if !current.isEmpty {
                    Section {
                        Button("清除本段全部标注", role: .destructive) {
                            store.clearParagraphHighlights(passageId: passageId, paragraphLabel: paragraph.label)
                        }
                    }
                }
            }
            .navigationTitle("Paragraph \(paragraph.label) 荧光笔")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("完成") { dismiss() }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }
}
