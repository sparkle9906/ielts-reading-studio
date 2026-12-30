import SwiftUI

struct ReviewView: View {
    @Environment(DocStore.self) var store
    @Environment(AppRouter.self) var router

    let passage: Passage
    @State var selectedTab: ReviewSubTab
    @State var selectedAttemptIndex: Int = 0
    @State var onlyWrongQuestions = false
    @State var showTranslation = false
    @State var showVocabMarks = true

    @State var evidenceParagraphLabel: String? = nil
    @State var evidenceQuote: String? = nil
    @State var scrollTargetParagraph: String? = nil
    @State var scrollTargetQuestion: Int? = nil

    @State var activeVocabSheet: Vocab? = nil

    init(passage: Passage, initialTab: ReviewSubTab = .explanation, focusQuestion: Int? = nil) {
        self.passage = passage
        _selectedTab = State(initialValue: initialTab)
        _scrollTargetQuestion = State(initialValue: focusQuestion)
    }

    var attempts: [AttemptRecord] {
        store.progress(for: passage.id).attempts
    }

    var currentAttempt: AttemptRecord? {
        guard !attempts.isEmpty else { return nil }
        let idx = min(max(0, selectedAttemptIndex), attempts.count - 1)
        return attempts[idx]
    }

    var body: some View {
        VStack(spacing: 0) {
            summaryHeader
            Divider()
            Picker("", selection: $selectedTab) {
                ForEach(ReviewSubTab.allCases, id: \.self) { tab in
                    Text(tab.rawValue).tag(tab)
                }
            }
            .pickerStyle(.segmented)
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .background(Theme.card)

            Divider()

            switch selectedTab {
            case .passage:
                passagePane
            case .explanation:
                explanationPane
            case .vocab:
                vocabPane
            case .patterns:
                patternsPane
            }
        }
        .background(Theme.canvas)
        .navigationTitle(passage.titleZh)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.hidden, for: .tabBar)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button("重刷") { router.openExam(passageId: passage.id) }
                    .fontWeight(.semibold)
            }
        }
        .onAppear {
            if !attempts.isEmpty { selectedAttemptIndex = attempts.count - 1 }
        }
        .sheet(item: $activeVocabSheet) { vocab in
            VocabDetailSheet(vocab: vocab)
        }
    }

    private var summaryHeader: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text(passage.titleEn)
                        .font(.system(size: 16, weight: .semibold, design: .serif))
                        .foregroundStyle(Theme.ink)
                        .lineLimit(1)
                    if let att = currentAttempt {
                        let ratio = att.total > 0 ? Double(att.correct) / Double(att.total) : 0
                        let pct = Int((ratio * 100).rounded())
                        let band = Instructions.formatBand(BandAnalytics.estimateBand(ratio: ratio))
                        HStack(spacing: 8) {
                            PillBadge(
                                text: "\(att.correct)/\(att.total) · \(pct)%",
                                foreground: pct >= 70 ? Theme.success : Theme.warning,
                                background: pct >= 70 ? Theme.successSoft : Theme.warningSoft
                            )
                            PillBadge(text: "Band \(band)", foreground: Theme.primary, background: Theme.primarySoft)
                            if let sec = att.elapsedSec {
                                Text(Instructions.formatDuration(sec))
                                    .font(.caption.monospacedDigit())
                                    .foregroundStyle(Theme.inkMuted)
                            }
                        }
                    }
                }
                Spacer()
                if attempts.count > 1 {
                    Menu {
                        ForEach(Array(attempts.enumerated()), id: \.element.id) { idx, att in
                            Button("第 \(idx + 1) 次 · \(att.correct)/\(att.total)") {
                                selectedAttemptIndex = idx
                            }
                        }
                    } label: {
                        HStack(spacing: 4) {
                            Text("第 \(min(selectedAttemptIndex + 1, attempts.count)) 次")
                            Image(systemName: "chevron.down")
                        }
                        .font(.caption.weight(.medium))
                        .foregroundStyle(Theme.primary)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6)
                        .background(Theme.primarySoft)
                        .clipShape(Capsule())
                    }
                }
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .background(Theme.card)
    }

    private var vocabPane: some View {
        ScrollView {
            LazyVStack(spacing: 12) {
                if !passage.vocab.isEmpty {
                    Button {
                        router.jumpToVocabQuiz(passageId: passage.id)
                    } label: {
                        HStack {
                            Label("测一测本篇核心词汇 (\(passage.vocab.count))", systemImage: "rectangle.stack.badge.play")
                                .font(.subheadline.weight(.semibold))
                            Spacer()
                            Image(systemName: "arrow.right")
                        }
                        .foregroundStyle(.white)
                        .padding(.horizontal, 16)
                        .padding(.vertical, 12)
                        .background(Theme.primary)
                        .clipShape(RoundedRectangle(cornerRadius: 12))
                    }
                    .buttonStyle(.plain)
                }

                ForEach(passage.vocab) { item in
                    Button { activeVocabSheet = item } label: {
                        VStack(alignment: .leading, spacing: 8) {
                            HStack(alignment: .center) {
                                Text(item.word)
                                    .font(.system(size: 18, weight: .bold, design: .serif))
                                    .foregroundStyle(Theme.ink)
                                if !item.ipa.isEmpty {
                                    Text(item.ipa).font(.caption).foregroundStyle(Theme.inkMuted)
                                }
                                if !item.pos.isEmpty { PillBadge(text: item.pos) }
                                Spacer()
                                Button { store.toggleStar(word: item.word) } label: {
                                    Image(systemName: store.isStarred(word: item.word) ? "star.fill" : "star")
                                        .foregroundStyle(store.isStarred(word: item.word) ? Theme.warning : Theme.inkMuted)
                                }
                                .buttonStyle(.plain)
                            }

                            HStack {
                                Text(item.glossZh)
                                    .font(.subheadline.weight(.medium))
                                    .foregroundStyle(Theme.inkSecondary)
                                Spacer()
                                AccentPlayButtons(word: item.word, compact: true)
                            }
                        }
                        .cardStyle(padding: 14)
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(16)
        }
    }

    private var patternsPane: some View {
        ScrollView {
            LazyVStack(spacing: 12) {
                ForEach(passage.patterns) { pat in
                    VStack(alignment: .leading, spacing: 8) {
                        Text(pat.structure)
                            .font(.subheadline.bold())
                            .foregroundStyle(Theme.primary)
                        if !pat.usage.isEmpty {
                            Text(pat.usage)
                                .font(.subheadline)
                                .foregroundStyle(Theme.inkSecondary)
                        }
                        if !pat.quote.isEmpty {
                            SelectablePassageTextView(
                                attributedText: PassageTextBuilder.plainSerifNSAttributedString(
                                    pat.quote,
                                    fontSize: 15,
                                    lineSpacing: 4
                                ),
                                onSelectVocab: nil
                            )
                            .padding(10)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(Theme.surfaceMuted)
                            .clipShape(RoundedRectangle(cornerRadius: 8))
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .cardStyle(padding: 14)
                }
            }
            .padding(16)
        }
    }
}
