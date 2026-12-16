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
    @Environment(DocStore.self) private var store
    @Environment(AudioPlayerService.self) private var audio
    @Environment(AppRouter.self) private var router

    @State private var subTab: WordsSubTab = .review
    @State private var scope: VocabScope = .all
    @State private var mode: WordsReviewMode = .enToZh

    // Session state
    @State private var deck: [PoolVocab] = []
    @State private var cardIndex = 0
    @State private var revealed = false
    @State private var typedWord = ""
    @State private var spellChecked = false
    @State private var spellCorrect = false
    @State private var sessionDone = false
    @State private var sessionAgainCount = 0
    @State private var sessionGoodCount = 0

    // Catalog filters
    @State private var catalogSearch = ""
    @State private var masteryFilter: MasteryFilter = .all
    @State private var sourceFilterId: String = ""
    @State private var detailVocab: Vocab? = nil
    @State private var starHapticCount = 0
    @State private var rateHapticCount = 0
    @FocusState private var spellFocused: Bool

    private static let sessionSizes = [10, 15, 20]

    private var effectiveSessionSize: Int {
        Self.sessionSizes.contains(store.doc.sessionSize) ? store.doc.sessionSize : 10
    }

    private var completedPassages: [Passage] {
        store.allPassages.filter { !(store.progress(for: $0.id).attempts.isEmpty) }
    }

    private var fullPool: [PoolVocab] {
        SRS.poolOf(passages: store.allPassages, progress: store.doc.progress, srsMap: store.doc.vocabSrs)
    }

    private var scopedPool: [PoolVocab] {
        switch scope {
        case .all:
            return fullPool
        case .starred:
            return fullPool.filter { store.doc.vocabSrs[$0.id]?.starred == true }
        case .passage(let passageId):
            return fullPool.filter { $0.sourceIds.contains(passageId) }
        }
    }

    private var scopeTitle: String {
        switch scope {
        case .all:
            return "全部词库 (\(fullPool.count))"
        case .starred:
            return "仅收藏词 (\(scopedPool.count))"
        case .passage(let id):
            let title = store.passage(for: id)?.titleEn ?? id
            return "\(title) (\(scopedPool.count))"
        }
    }

    private var filteredCatalog: [PoolVocab] {
        let q = catalogSearch.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        return fullPool.filter { item in
            let s = store.doc.vocabSrs[item.id] ?? .empty()
            switch masteryFilter {
            case .all: break
            case .starred: if !s.starred { return false }
            case .newOrWeak: if s.level > 0 { return false }
            case .learning: if s.level != 1 && s.level != 2 { return false }
            case .mastered: if s.level < 3 { return false }
            }
            if !sourceFilterId.isEmpty && !item.sourceIds.contains(sourceFilterId) {
                return false
            }
            if !q.isEmpty {
                let hay = "\(item.vocab.word) \(item.vocab.glossZh) \(item.vocab.otherSenses)".lowercased()
                if !hay.contains(q) { return false }
            }
            return true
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
                    catalogScrollView
                }
            }
            .background(Theme.canvas)
            .navigationTitle("核心词汇")
            .navigationBarTitleDisplayMode(.large)
            .toolbar {
                TopUtilityToolbar()
            }
            .onAppear {
                applyRequestedScopeIfNeeded()
                if deck.isEmpty && !scopedPool.isEmpty {
                    startSession()
                }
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
        if let req = router.requestedVocabScope {
            scope = req
            subTab = .review
            router.requestedVocabScope = nil
            startSession()
        }
    }

    // MARK: - Review View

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
                    flashCard(deck[cardIndex])
                } else {
                    Button {
                        startSession()
                    } label: {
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
                        Text(scopeTitle)
                            .lineLimit(1)
                        Image(systemName: "chevron.down")
                            .font(.caption2)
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
                        Image(systemName: "chevron.down")
                            .font(.caption2)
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

    private func flashCard(_ item: PoolVocab) -> some View {
        let vocab = item.vocab
        let srsState = store.doc.vocabSrs[item.id] ?? .empty()

        return VStack(alignment: .leading, spacing: 16) {
            HStack {
                Text("\(cardIndex + 1) / \(deck.count)")
                    .font(.caption.bold().monospacedDigit())
                    .foregroundStyle(Theme.inkMuted)
                ProgressView(value: Double(cardIndex + 1), total: Double(max(1, deck.count)))
                    .tint(Theme.primary)
                Button {
                    starHapticCount += 1
                    store.toggleStar(word: vocab.word)
                } label: {
                    Image(systemName: srsState.starred ? "star.fill" : "star")
                        .font(.title3)
                        .foregroundStyle(srsState.starred ? Theme.warning : Theme.inkMuted)
                }
                .buttonStyle(.plain)
            }

            if mode == .enToZh {
                VStack(alignment: .leading, spacing: 8) {
                    Text(vocab.word)
                        .font(.system(size: 32, weight: .bold, design: .serif))
                        .foregroundStyle(Theme.ink)
                    HStack(spacing: 8) {
                        if !vocab.ipa.isEmpty {
                            Text(vocab.ipa)
                                .font(.subheadline)
                                .foregroundStyle(Theme.inkMuted)
                        }
                        if !vocab.pos.isEmpty {
                            PillBadge(text: vocab.pos)
                        }
                    }
                    AccentPlayButtons(word: vocab.word)
                        .padding(.top, 4)
                }
            } else if mode == .zhToEn {
                VStack(alignment: .leading, spacing: 8) {
                    if !vocab.pos.isEmpty {
                        PillBadge(text: vocab.pos)
                    }
                    Text(vocab.glossZh)
                        .font(.title2.bold())
                        .foregroundStyle(Theme.ink)
                    if !vocab.otherSenses.isEmpty {
                        Text(vocab.otherSenses)
                            .font(.subheadline)
                            .foregroundStyle(Theme.inkSecondary)
                    }
                }
            } else {
                // Spell mode
                VStack(alignment: .leading, spacing: 10) {
                    Text(vocab.glossZh)
                        .font(.title3.bold())
                        .foregroundStyle(Theme.ink)
                    HStack {
                        AccentPlayButtons(word: vocab.word)
                        Spacer()
                    }
                    HStack(spacing: 8) {
                        TextField("拼写英文单词", text: $typedWord)
                            .focused($spellFocused)
                            .submitLabel(.done)
                            .onSubmit {
                                spellFocused = false
                                checkSpelling(for: vocab)
                            }
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .font(.system(size: 18, design: .serif))
                            .padding(.horizontal, 12)
                            .padding(.vertical, 10)
                            .background(Theme.surfaceMuted)
                            .clipShape(RoundedRectangle(cornerRadius: 10))
                            .overlay(
                                RoundedRectangle(cornerRadius: 10)
                                    .stroke(spellChecked ? (spellCorrect ? Theme.success : Theme.danger) : Theme.borderStrong, lineWidth: 1)
                            )
                        Button("检查") {
                            spellFocused = false
                            checkSpelling(for: vocab)
                        }
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 10)
                        .background(Theme.primary)
                        .clipShape(RoundedRectangle(cornerRadius: 10))
                    }
                    if spellChecked {
                        Text(spellCorrect ? "拼写正确" : "正确拼写：\(vocab.word)")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(spellCorrect ? Theme.success : Theme.danger)
                    }
                }
            }

            if revealed {
                Divider()
                VStack(alignment: .leading, spacing: 8) {
                    if mode != .enToZh {
                        HStack {
                            Text(vocab.word)
                                .font(.system(size: 22, weight: .bold, design: .serif))
                                .foregroundStyle(Theme.ink)
                            if !vocab.ipa.isEmpty {
                                Text(vocab.ipa)
                                    .font(.caption)
                                    .foregroundStyle(Theme.inkMuted)
                            }
                            Spacer()
                            AccentPlayButtons(word: vocab.word, compact: true)
                        }
                    }
                    if mode == .enToZh {
                        Text(vocab.glossZh)
                            .font(.title3.bold())
                            .foregroundStyle(Theme.primary)
                        if !vocab.otherSenses.isEmpty {
                            Text("他义：\(vocab.otherSenses)")
                                .font(.subheadline)
                                .foregroundStyle(Theme.inkSecondary)
                        }
                    }
                    if !vocab.collocations.isEmpty {
                        Text("搭配：\(vocab.collocations)")
                            .font(.subheadline)
                            .foregroundStyle(Theme.inkSecondary)
                    }
                    if !vocab.exampleEn.isEmpty {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(vocab.exampleEn)
                                .font(.system(size: 15, design: .serif))
                                .foregroundStyle(Theme.ink)
                            if !vocab.exampleZh.isEmpty {
                                Text(vocab.exampleZh)
                                    .font(.caption)
                                    .foregroundStyle(Theme.inkSecondary)
                            }
                        }
                        .padding(10)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Theme.surfaceMuted)
                        .clipShape(RoundedRectangle(cornerRadius: 8))
                    }
                    HStack {
                        Button("查看完整词卡") {
                            detailVocab = vocab
                        }
                        .font(.caption.weight(.medium))
                        Spacer()
                        if let url = SRS.dictionaryURL(for: vocab.word) {
                            Link("剑桥词典", destination: url)
                                .font(.caption.weight(.medium))
                        }
                    }
                    .foregroundStyle(Theme.primary)
                }

                HStack(spacing: 10) {
                    ratingButton(title: "生疏", subtitle: "重来", color: Theme.danger, bg: Theme.dangerSoft) {
                        rateCurrent(.again)
                    }
                    ratingButton(title: "模糊", subtitle: "1 天后", color: Theme.warning, bg: Theme.warningSoft) {
                        rateCurrent(.hard)
                    }
                    ratingButton(title: "掌握", subtitle: "拉长间隔", color: Theme.success, bg: Theme.successSoft) {
                        rateCurrent(.good)
                    }
                }
            } else {
                Button {
                    revealed = true
                    audio.speak(vocab.word, accent: store.doc.settings.accent)
                } label: {
                    Text("显示答案")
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
        .cardStyle(padding: 18)
    }

    private func ratingButton(title: String, subtitle: String, color: Color, bg: Color, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(spacing: 2) {
                Text(title)
                    .font(.subheadline.bold())
                Text(subtitle)
                    .font(.caption2)
            }
            .foregroundStyle(color)
            .frame(maxWidth: .infinity)
            .padding(.vertical, 10)
            .background(bg)
            .clipShape(RoundedRectangle(cornerRadius: 10))
            .overlay(RoundedRectangle(cornerRadius: 10).stroke(color.opacity(0.25), lineWidth: 1))
        }
        .buttonStyle(.plain)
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
                    Text("\(deck.count)")
                        .font(.title2.bold().monospacedDigit())
                    Text("本组词数").font(.caption).foregroundStyle(Theme.inkMuted)
                }
                VStack {
                    Text("\(sessionGoodCount)")
                        .font(.title2.bold().monospacedDigit())
                        .foregroundStyle(Theme.success)
                    Text("模糊/掌握").font(.caption).foregroundStyle(Theme.inkMuted)
                }
                VStack {
                    Text("\(sessionAgainCount)")
                        .font(.title2.bold().monospacedDigit())
                        .foregroundStyle(Theme.danger)
                    Text("待巩固").font(.caption).foregroundStyle(Theme.inkMuted)
                }
            }
            Button {
                startSession()
            } label: {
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

    // MARK: - Catalog View

    private var catalogScrollView: some View {
        ScrollView {
            VStack(spacing: 12) {
                VStack(spacing: 8) {
                    TextField("搜索单词或中文释义", text: $catalogSearch)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .padding(.horizontal, 12)
                        .padding(.vertical, 9)
                        .background(Theme.card)
                        .clipShape(RoundedRectangle(cornerRadius: 10))
                        .overlay(RoundedRectangle(cornerRadius: 10).stroke(Theme.border, lineWidth: 1))

                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            ForEach(MasteryFilter.allCases, id: \.self) { m in
                                let selected = masteryFilter == m
                                Button {
                                    masteryFilter = m
                                } label: {
                                    Text(m.rawValue)
                                        .font(.caption.weight(.medium))
                                        .foregroundStyle(selected ? .white : Theme.inkSecondary)
                                        .padding(.horizontal, 11)
                                        .padding(.vertical, 6)
                                        .background(selected ? Theme.primary : Theme.card)
                                        .clipShape(Capsule())
                                        .overlay(Capsule().stroke(selected ? Theme.primary : Theme.border, lineWidth: 1))
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }

                    HStack {
                        Text("共 \(filteredCatalog.count) 词")
                            .font(.caption)
                            .foregroundStyle(Theme.inkMuted)
                        Spacer()
                        if !filteredCatalog.isEmpty {
                            Button("复习筛选结果") {
                                startCustomSession(with: filteredCatalog)
                            }
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(Theme.primary)
                        }
                    }
                }

                LazyVStack(spacing: 10) {
                    ForEach(filteredCatalog) { item in
                        catalogRow(item)
                    }
                }
            }
            .padding(16)
        }
        .scrollDismissesKeyboard(.interactively)
    }

    private func catalogRow(_ item: PoolVocab) -> some View {
        let s = store.doc.vocabSrs[item.id] ?? .empty()
        let levelText = s.level == 0 ? "生疏" : (s.level < 3 ? "学习中" : "已掌握")
        let levelColor = s.level == 0 ? Theme.inkMuted : (s.level < 3 ? Theme.warning : Theme.success)

        return Button {
            detailVocab = item.vocab
        } label: {
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    Text(item.vocab.word)
                        .font(.system(size: 17, weight: .bold, design: .serif))
                        .foregroundStyle(Theme.ink)
                    if !item.vocab.ipa.isEmpty {
                        Text(item.vocab.ipa)
                            .font(.caption)
                            .foregroundStyle(Theme.inkMuted)
                    }
                    Spacer()
                    PillBadge(text: levelText, foreground: levelColor)
                    Button {
                        starHapticCount += 1
                        store.toggleStar(word: item.vocab.word)
                    } label: {
                        Image(systemName: s.starred ? "star.fill" : "star")
                            .foregroundStyle(s.starred ? Theme.warning : Theme.inkMuted)
                    }
                    .buttonStyle(.plain)
                }

                HStack {
                    Text(item.vocab.glossZh)
                        .font(.subheadline)
                        .foregroundStyle(Theme.inkSecondary)
                        .lineLimit(1)
                    Spacer()
                    AccentPlayButtons(word: item.vocab.word, compact: true)
                }
            }
            .cardStyle(padding: 12)
        }
        .buttonStyle(.plain)
    }

    // MARK: - Actions

    private func startSession() {
        let pool = scopedPool
        deck = SRS.drawSession(pool: pool, srsMap: store.doc.vocabSrs, size: effectiveSessionSize)
        resetSessionFlags()
    }

    private func startCustomSession(with items: [PoolVocab]) {
        deck = SRS.drawSession(pool: items, srsMap: store.doc.vocabSrs, size: min(items.count, effectiveSessionSize))
        subTab = .review
        resetSessionFlags()
    }

    private func resetSessionFlags() {
        cardIndex = 0
        revealed = false
        typedWord = ""
        spellChecked = false
        spellCorrect = false
        sessionDone = false
        sessionAgainCount = 0
        sessionGoodCount = 0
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
        let word = deck[cardIndex].vocab.word
        store.rateVocab(word: word, rating: rating)
        if rating == .again {
            sessionAgainCount += 1
        } else {
            sessionGoodCount += 1
        }
        if cardIndex + 1 < deck.count {
            cardIndex += 1
            revealed = false
            typedWord = ""
            spellChecked = false
            spellCorrect = false
        } else {
            sessionDone = true
        }
    }
}
