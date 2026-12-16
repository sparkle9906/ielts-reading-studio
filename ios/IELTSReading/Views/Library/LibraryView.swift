import SwiftUI

enum LibraryStatusFilter: String, CaseIterable {
    case all = "全部"
    case unread = "未做"
    case inProgress = "进行中"
    case completed = "已完成"
}

struct LibraryView: View {
    @Environment(DocStore.self) private var store
    @Environment(AppRouter.self) private var router

    @State private var searchText = ""
    @State private var statusFilter: LibraryStatusFilter = .all
    @State private var difficultyFilter: Difficulty? = nil
    @State private var kindFilter: QuestionKind? = nil

    private var analytics: AnalyticsSummary {
        BandAnalytics.computeAnalytics(passages: store.allPassages, progress: store.doc.progress)
    }

    private var dueVocabCount: Int {
        let pool = SRS.poolOf(passages: store.allPassages, progress: store.doc.progress, srsMap: store.doc.vocabSrs)
        return SRS.countDue(pool: pool, srsMap: store.doc.vocabSrs)
    }

    private var paraphraseCount: Int {
        ParaphraseExtractor.extractParaphrases(passages: store.allPassages, progress: store.doc.progress).count
    }

    private var filteredPassages: [Passage] {
        let q = searchText.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        return store.allPassages.filter { p in
            let entry = store.progress(for: p.id)
            let isCompleted = !entry.attempts.isEmpty
            let isInProgress = entry.active != nil

            switch statusFilter {
            case .all: break
            case .unread: if isCompleted || isInProgress { return false }
            case .inProgress: if !isInProgress { return false }
            case .completed: if !isCompleted { return false }
            }

            if let diff = difficultyFilter, p.difficulty != diff {
                return false
            }

            if let kind = kindFilter {
                // Only match if completed or matches question kinds
                if !p.groups.contains(where: { $0.kind == kind }) {
                    return false
                }
            }

            if !q.isEmpty {
                let hay = isCompleted
                    ? "\(p.titleEn) \(p.titleZh) \(p.date)".lowercased()
                    : "\(p.titleEn) \(p.date)".lowercased()
                if !hay.contains(q) { return false }
            }
            return true
        }
    }

    var body: some View {
        @Bindable var bindRouter = router
        NavigationStack(path: $bindRouter.libraryPath) {
            ScrollView {
                VStack(spacing: 16) {
                    kpiGrid
                    filterBar
                    passageList
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
            }
            .background(Theme.canvas)
            .navigationTitle("雅思阅读")
            .navigationBarTitleDisplayMode(.large)
            .searchable(text: $searchText, prompt: "搜索英文标题或日期")
            .toolbar {
                TopUtilityToolbar()
            }
            .navigationDestination(for: AppRoute.self) { route in
                switch route {
                case .exam(let passageId):
                    if let passage = store.passage(for: passageId) {
                        ExamView(passage: passage)
                    }
                case .review(let passageId, let initialTab, let focusQuestion):
                    if let passage = store.passage(for: passageId) {
                        ReviewView(passage: passage, initialTab: initialTab, focusQuestion: focusQuestion)
                    }
                }
            }
        }
    }

    private var kpiGrid: some View {
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
            kpiCard(title: "已完成", value: "\(analytics.completedPassages) / \(analytics.totalPassages)", accent: Theme.ink)
            kpiCard(title: "估算 Band", value: Instructions.formatBand(analytics.estimatedBand), accent: Theme.primary)
            kpiCard(title: "待复习词", value: "\(dueVocabCount)", accent: Theme.warning)
            kpiCard(title: "同义替换", value: "\(paraphraseCount)", accent: Theme.success)
        }
    }

    private func kpiCard(title: String, value: String, accent: Color) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title)
                .font(.caption)
                .foregroundStyle(Theme.inkMuted)
            Text(value)
                .font(.title3.bold().monospacedDigit())
                .foregroundStyle(accent)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .cardStyle(padding: 12)
    }

    private var filterBar: some View {
        VStack(alignment: .leading, spacing: 8) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(LibraryStatusFilter.allCases, id: \.self) { item in
                        filterPill(title: item.rawValue, selected: statusFilter == item) {
                            statusFilter = item
                        }
                    }

                    Divider().frame(height: 18)

                    filterPill(title: "全部难度", selected: difficultyFilter == nil) {
                        difficultyFilter = nil
                    }
                    ForEach(Difficulty.allCases, id: \.self) { diff in
                        filterPill(title: diff.shortLabel, selected: difficultyFilter == diff) {
                            difficultyFilter = (difficultyFilter == diff) ? nil : diff
                        }
                    }
                }
            }

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    filterPill(title: "全部题型", selected: kindFilter == nil) {
                        kindFilter = nil
                    }
                    ForEach(QuestionKind.allCases, id: \.self) { kind in
                        filterPill(title: Instructions.kindLabel(kind).zh, selected: kindFilter == kind) {
                            kindFilter = (kindFilter == kind) ? nil : kind
                        }
                    }
                }
            }
        }
    }

    private func filterPill(title: String, selected: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
                .font(.caption.weight(.medium))
                .foregroundStyle(selected ? .white : Theme.inkSecondary)
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
                .background(selected ? Theme.primary : Theme.card)
                .clipShape(Capsule())
                .overlay(
                    Capsule().stroke(selected ? Theme.primary : Theme.border, lineWidth: 1)
                )
        }
        .buttonStyle(.plain)
    }

    private var passageList: some View {
        LazyVStack(spacing: 12) {
            if store.allPassages.isEmpty {
                VStack(spacing: 14) {
                    Image(systemName: "tray")
                        .font(.system(size: 30))
                        .foregroundStyle(Theme.inkMuted)
                    Text("题库为空")
                        .font(.headline)
                        .foregroundStyle(Theme.ink)
                    HStack(spacing: 10) {
                        Button {
                            router.showSettingsSheet = true
                        } label: {
                            Label("导入数据", systemImage: "square.and.arrow.down")
                                .font(.subheadline.weight(.semibold))
                                .padding(.horizontal, 16)
                                .padding(.vertical, 10)
                                .background(Theme.primary)
                                .foregroundStyle(.white)
                                .clipShape(RoundedRectangle(cornerRadius: 10))
                        }
                        .buttonStyle(.plain)

                        Button {
                            router.openGenerator()
                        } label: {
                            Label("AI 出题", systemImage: "sparkles")
                                .font(.subheadline.weight(.semibold))
                                .padding(.horizontal, 16)
                                .padding(.vertical, 10)
                                .background(Theme.surfaceMuted)
                                .foregroundStyle(Theme.ink)
                                .clipShape(RoundedRectangle(cornerRadius: 10))
                                .overlay(RoundedRectangle(cornerRadius: 10).stroke(Theme.border, lineWidth: 1))
                        }
                        .buttonStyle(.plain)
                    }
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, 36)
                .cardStyle()
            } else if filteredPassages.isEmpty {
                VStack(spacing: 8) {
                    Image(systemName: "doc.text.magnifyingglass")
                        .font(.title2)
                        .foregroundStyle(Theme.inkMuted)
                    Text("没有符合筛选条件的文章")
                        .font(.subheadline)
                        .foregroundStyle(Theme.inkMuted)
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, 36)
                .cardStyle()
            } else {
                ForEach(filteredPassages) { passage in
                    passageCard(passage)
                }
            }
        }
    }

    private func passageCard(_ passage: Passage) -> some View {
        let entry = store.progress(for: passage.id)
        let attempts = entry.attempts
        let completed = !attempts.isEmpty
        let hasActive = entry.active != nil
        let isGen = store.isGenerated(passageId: passage.id)
        let latest = attempts.last
        let prev = attempts.count >= 2 ? attempts[attempts.count - 2] : nil

        return VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 6) {
                PillBadge(text: passage.difficulty.shortLabel, foreground: Theme.primary, background: Theme.primarySoft, border: Theme.primary.opacity(0.2))
                if isGen {
                    PillBadge(text: "AI", foreground: Theme.warning, background: Theme.warningSoft, border: Theme.warning.opacity(0.25))
                }
                Text(passage.date)
                    .font(.caption.monospacedDigit())
                    .foregroundStyle(Theme.inkMuted)
                Spacer()
                if hasActive {
                    PillBadge(text: "进行中", foreground: Theme.warning, background: Theme.warningSoft, border: Theme.warning.opacity(0.25))
                } else if let latest {
                    let pct = latest.total > 0 ? Int((Double(latest.correct) / Double(latest.total) * 100).rounded()) : 0
                    HStack(spacing: 4) {
                        if let prev {
                            let delta = latest.correct - prev.correct
                            if delta > 0 {
                                Text("+\(delta)")
                                    .font(.caption2.bold())
                                    .foregroundStyle(Theme.success)
                            }
                        }
                        PillBadge(
                            text: "\(latest.correct)/\(latest.total) · \(pct)%",
                            foreground: pct >= 70 ? Theme.success : Theme.warning,
                            background: pct >= 70 ? Theme.successSoft : Theme.warningSoft,
                            border: (pct >= 70 ? Theme.success : Theme.warning).opacity(0.25)
                        )
                    }
                }
            }

            VStack(alignment: .leading, spacing: 4) {
                Text(passage.titleEn)
                    .font(.system(size: 18, weight: .semibold, design: .serif))
                    .foregroundStyle(Theme.ink)
                    .fixedSize(horizontal: false, vertical: true)

                // 未完成 / 刚生成的 AI 文章绝不剧透中文名、题数与题型
                if completed {
                    Text(passage.titleZh)
                        .font(.subheadline)
                        .foregroundStyle(Theme.inkSecondary)
                }
            }

            HStack(spacing: 10) {
                if completed {
                    Button {
                        router.openReview(passageId: passage.id)
                    } label: {
                        Label("精讲", systemImage: "text.book.closed")
                            .font(.subheadline.weight(.semibold))
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 9)
                            .background(Theme.primary)
                            .foregroundStyle(.white)
                            .clipShape(RoundedRectangle(cornerRadius: 10))
                    }
                    .buttonStyle(.plain)

                    Button {
                        router.openExam(passageId: passage.id)
                    } label: {
                        Text(hasActive ? "继续重刷" : "重刷")
                            .font(.subheadline.weight(.semibold))
                            .padding(.horizontal, 16)
                            .padding(.vertical, 9)
                            .background(Theme.surfaceMuted)
                            .foregroundStyle(Theme.ink)
                            .clipShape(RoundedRectangle(cornerRadius: 10))
                            .overlay(RoundedRectangle(cornerRadius: 10).stroke(Theme.border, lineWidth: 1))
                    }
                    .buttonStyle(.plain)
                } else {
                    Button {
                        router.openExam(passageId: passage.id)
                    } label: {
                        Label(hasActive ? "继续做题" : "开始做题", systemImage: "play.fill")
                            .font(.subheadline.weight(.semibold))
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 9)
                            .background(Theme.primary)
                            .foregroundStyle(.white)
                            .clipShape(RoundedRectangle(cornerRadius: 10))
                    }
                    .buttonStyle(.plain)
                }

                Button(role: .destructive) {
                    store.deletePassage(id: passage.id)
                } label: {
                    Image(systemName: "trash")
                        .font(.subheadline)
                        .foregroundStyle(Theme.danger)
                        .padding(9)
                        .background(Theme.dangerSoft)
                        .clipShape(RoundedRectangle(cornerRadius: 10))
                }
                .buttonStyle(.plain)
            }
        }
        .cardStyle(padding: 14)
    }
}
