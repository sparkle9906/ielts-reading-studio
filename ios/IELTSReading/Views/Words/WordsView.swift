import SwiftUI

enum WordsSubTab: String, CaseIterable {
    case review = "复习"
    case catalog = "词库"
}

enum WordsReviewMode: String, CaseIterable {
    case enToZh = "看英忆中"
    case zhToEn = "看中忆英"
    case spell = "拼写听写"
}

enum MasteryFilter: String, CaseIterable {
    case all = "全部"
    case starred = "仅收藏"
    case newOrWeak = "生疏"
    case learning = "学习中"
    case mastered = "已掌握"
}

struct WordsView: View {
    @Environment(DocStore.self) var store
    @Environment(AudioPlayerService.self) var audio
    @Environment(AppRouter.self) var router

    @State var subTab: WordsSubTab = .review
    @State var scope: VocabScope = .all
    @State var mode: WordsReviewMode = .enToZh

    @State var deck: [PoolVocab] = []
    @State var cardIndex = 0
    @State var revealed = false
    @State var typedWord = ""
    @State var spellChecked = false
    @State var spellCorrect = false
    @State var sessionDone = false
    @State var sessionAgainCount = 0
    @State var sessionGoodCount = 0

    @State var catalogSearch = ""
    @State var masteryFilter: MasteryFilter = .all
    @State var detailVocab: Vocab? = nil
    @State var starHapticCount = 0
    @State var rateHapticCount = 0
    @FocusState var spellFocused: Bool

    static let sessionSizes = [10, 15, 20]

    var effectiveSessionSize: Int {
        Self.sessionSizes.contains(store.doc.sessionSize) ? store.doc.sessionSize : 10
    }

    var completedPassages: [Passage] {
        store.allPassages.filter { !(store.progress(for: $0.id).attempts.isEmpty) }
    }

    var fullPool: [PoolVocab] {
        SRS.poolOf(passages: store.allPassages, progress: store.doc.progress, srsMap: store.doc.vocabSrs)
    }

    var scopedPool: [PoolVocab] {
        switch scope {
        case .all: return fullPool
        case .starred: return fullPool.filter { store.doc.vocabSrs[$0.id]?.starred == true }
        case .passage(let passageId): return fullPool.filter { $0.sourceIds.contains(passageId) }
        }
    }

    var scopeTitle: String {
        switch scope {
        case .all: return "全部词库 (\(fullPool.count))"
        case .starred: return "仅收藏词 (\(scopedPool.count))"
        case .passage(let id):
            let title = store.passage(for: id)?.titleEn ?? id
            return "\(title) (\(scopedPool.count))"
        }
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                Picker("", selection: $subTab) {
                    ForEach(WordsSubTab.allCases, id: \.self) { t in
                        Text(t.rawValue).tag(t)
                    }
                }
                .pickerStyle(.segmented)
                .padding(.horizontal, 16)
                .padding(.vertical, 10)
                .background(Theme.card)

                Divider()

                if subTab == .review {
                    reviewScrollView
                } else {
                    WordsCatalogView(
                        fullPool: fullPool,
                        catalogSearch: $catalogSearch,
                        masteryFilter: $masteryFilter,
                        onOpenDetail: { detailVocab = $0 },
                        onToggleStar: { word in
                            starHapticCount += 1
                            store.toggleStar(word: word)
                        },
                        onStudyBatch: { startCustomSession(with: $0) }
                    )
                }
            }
            .background(Theme.canvas)
            .navigationTitle("核心词汇")
            .navigationBarTitleDisplayMode(.large)
            .toolbar { TopUtilityToolbar() }
            .onAppear {
                applyRequestedScopeIfNeeded()
                if deck.isEmpty && !scopedPool.isEmpty { startSession() }
            }
            .onChange(of: router.requestedVocabSessionTrigger) { _, _ in
                applyRequestedScopeIfNeeded()
            }
            .sheet(item: $detailVocab) { vocab in
                VocabDetailSheet(vocab: vocab)
            }
            .sensoryFeedback(.selection, trigger: starHapticCount)
            .sensoryFeedback(.impact(flexibility: .soft), trigger: rateHapticCount)
        }
    }

    private func applyRequestedScopeIfNeeded() {
        guard let req = router.requestedVocabScope else { return }
        scope = req
        subTab = .review
        router.requestedVocabScope = nil
        startSession()
    }

    private var reviewScrollView: some View {
        ScrollView {
            VStack(spacing: 14) {
                reviewControlsCard

                if scopedPool.isEmpty {
                    VStack(spacing: 8) {
                        Image(systemName: "tray")
                            .font(.title2)
                            .foregroundStyle(Theme.inkMuted)
                        Text(scope == .starred ? "暂无收藏词汇" : "当前范围暂无词卡")
                            .font(.subheadline)
                            .foregroundStyle(Theme.inkMuted)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 40)
                    .cardStyle()
                } else if sessionDone {
                    sessionSummaryCard
                } else if cardIndex < deck.count {
                    let currentItem = deck[cardIndex]
                    WordsFlashCardView(
                        item: currentItem,
                        srsState: store.doc.vocabSrs[currentItem.id] ?? .empty(),
                        cardIndex: cardIndex,
                        totalCount: deck.count,
                        mode: mode,
                        revealed: revealed,
                        typedWord: $typedWord,
                        spellChecked: spellChecked,
                        spellCorrect: spellCorrect,
                        spellFocused: $spellFocused,
                        onToggleStar: {
                            starHapticCount += 1
                            store.toggleStar(word: currentItem.vocab.word)
                        },
                        onCheckSpelling: { checkSpelling(for: currentItem.vocab) },
                        onReveal: {
                            revealed = true
                            audio.speak(currentItem.vocab.word, accent: store.doc.settings.accent)
                        },
                        onOpenDetail: { detailVocab = currentItem.vocab },
                        onRate: { rateCurrent($0) }
                    )
                } else {
                    Button { startSession() } label: {
                        Text("开始抽卡复习")
                            .font(.headline)
                            .foregroundStyle(.white)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 12)
                            .background(Theme.primary)
                            .clipShape(RoundedRectangle(cornerRadius: 12))
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(16)
        }
        .scrollDismissesKeyboard(.interactively)
    }

    private var reviewControlsCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                Menu {
                    Button("全部词库 (\(fullPool.count))") {
                        scope = .all
                        startSession()
                    }
                    Button("仅收藏词") {
                        scope = .starred
                        startSession()
                    }
                    if !completedPassages.isEmpty {
                        Section("按文章定向复习") {
                            ForEach(completedPassages) { p in
                                Button(p.titleEn) {
                                    scope = .passage(p.id)
                                    startSession()
                                }
                            }
                        }
                    }
                } label: {
                    HStack(spacing: 6) {
                        Text(scopeTitle).lineLimit(1)
                        Image(systemName: "chevron.down").font(.caption2)
                    }
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(Theme.ink)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 7)
                    .background(Theme.surfaceMuted)
                    .clipShape(Capsule())
                    .overlay(Capsule().stroke(Theme.border, lineWidth: 1))
                }

                Spacer()

                Menu {
                    ForEach(Self.sessionSizes, id: \.self) { size in
                        Button("\(size) 词 / 组") {
                            store.doc.sessionSize = size
                            startSession()
                        }
                    }
                } label: {
                    HStack(spacing: 4) {
                        Text("\(effectiveSessionSize) 词")
                        Image(systemName: "chevron.down").font(.caption2)
                    }
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(Theme.primary)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 7)
                    .background(Theme.primarySoft)
                    .clipShape(Capsule())
                    .fixedSize(horizontal: true, vertical: false)
                }
            }

            Picker("", selection: $mode) {
                ForEach(WordsReviewMode.allCases, id: \.self) { m in
                    Text(m.rawValue).tag(m)
                }
            }
            .pickerStyle(.segmented)
        }
        .cardStyle(padding: 12)
    }

    private var sessionSummaryCard: some View {
        VStack(spacing: 14) {
            Image(systemName: "checkmark.seal.fill")
                .font(.system(size: 40))
                .foregroundStyle(Theme.success)
            Text("本组复习完成")
                .font(.title3.bold())
                .foregroundStyle(Theme.ink)
            HStack(spacing: 20) {
                VStack {
                    Text("\(deck.count)").font(.title2.bold().monospacedDigit())
                    Text("本组词数").font(.caption).foregroundStyle(Theme.inkMuted)
                }
                VStack {
                    Text("\(sessionGoodCount)").font(.title2.bold().monospacedDigit()).foregroundStyle(Theme.success)
                    Text("模糊/掌握").font(.caption).foregroundStyle(Theme.inkMuted)
                }
                VStack {
                    Text("\(sessionAgainCount)").font(.title2.bold().monospacedDigit()).foregroundStyle(Theme.danger)
                    Text("待巩固").font(.caption).foregroundStyle(Theme.inkMuted)
                }
            }
            Button { startSession() } label: {
                Text("再来一组")
                    .font(.headline)
                    .foregroundStyle(.white)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 12)
                    .background(Theme.primary)
                    .clipShape(RoundedRectangle(cornerRadius: 12))
            }
            .buttonStyle(.plain)
        }
        .frame(maxWidth: .infinity)
        .cardStyle(padding: 24)
    }

    // MARK: - Actions

    private func resetCardState() {
        revealed = false
        typedWord = ""
        spellChecked = false
        spellCorrect = false
    }

    private func resetSessionFlags() {
        cardIndex = 0
        resetCardState()
        sessionDone = false
        sessionAgainCount = 0
        sessionGoodCount = 0
    }

    private func startSession() {
        deck = SRS.drawSession(pool: scopedPool, srsMap: store.doc.vocabSrs, size: effectiveSessionSize)
        resetSessionFlags()
    }

    private func startCustomSession(with items: [PoolVocab]) {
        deck = SRS.drawSession(pool: items, srsMap: store.doc.vocabSrs, size: min(items.count, effectiveSessionSize))
        subTab = .review
        resetSessionFlags()
    }

    private func checkSpelling(for vocab: Vocab) {
        spellCorrect = SRS.matchWord(typedWord, target: vocab.word)
        spellChecked = true
        revealed = true
        audio.speak(vocab.word, accent: store.doc.settings.accent)
    }

    private func rateCurrent(_ rating: VocabRating) {
        guard cardIndex < deck.count else { return }
        rateHapticCount += 1
        store.rateVocab(word: deck[cardIndex].vocab.word, rating: rating)
        if rating == .again { sessionAgainCount += 1 }
        else { sessionGoodCount += 1 }

        if cardIndex + 1 < deck.count {
            cardIndex += 1
            resetCardState()
        } else {
            sessionDone = true
        }
    }
}
