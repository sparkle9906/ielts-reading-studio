import Observation
import SwiftUI

enum AppTab: Hashable {
    case library
    case words
    case paraphrases
    case analytics
}

enum AppRoute: Hashable {
    case exam(passageId: String)
    case review(passageId: String, initialTab: ReviewSubTab = .explanation, focusQuestion: Int? = nil)
}

enum ReviewSubTab: String, CaseIterable, Hashable {
    case passage = "原文"
    case explanation = "精讲"
    case vocab = "词汇"
    case patterns = "句型"
}

@MainActor
@Observable
final class AppRouter {
    var selectedTab: AppTab = .library
    var libraryPath = NavigationPath()

    // Words tab directed scope (e.g., from ReviewView "测一测本篇词汇")
    var requestedVocabScope: VocabScope?
    var requestedVocabSessionTrigger = 0

    // AI generator preset (e.g., from Analytics weak kind)
    var showGeneratorSheet = false
    var presetFocusKind: QuestionKind?

    // Settings & Import sheets
    var showSettingsSheet = false
    var pendingImportData: Data?
    var pendingImportFilename: String?

    func openExam(passageId: String) {
        selectedTab = .library
        libraryPath.append(AppRoute.exam(passageId: passageId))
    }

    func openReview(passageId: String, tab: ReviewSubTab = .explanation, focusQuestion: Int? = nil) {
        selectedTab = .library
        libraryPath.append(AppRoute.review(passageId: passageId, initialTab: tab, focusQuestion: focusQuestion))
    }

    func jumpToVocabQuiz(passageId: String) {
        requestedVocabScope = .passage(passageId)
        requestedVocabSessionTrigger += 1
        libraryPath = NavigationPath()
        selectedTab = .words
    }

    func openGenerator(weakKind: QuestionKind? = nil) {
        presetFocusKind = weakKind
        showGeneratorSheet = true
    }
}

enum VocabScope: Hashable {
    case all
    case starred
    case passage(String)
}

// MARK: - Accent Audio Buttons (Only UK & US male neural voice buttons)

struct AccentPlayButtons: View {
    @Environment(AudioPlayerService.self) private var audio
    let word: String
    var compact: Bool = false

    var body: some View {
        HStack(spacing: 6) {
            accentButton(.uk)
            accentButton(.us)
        }
    }

    private func accentButton(_ accent: Accent) -> some View {
        let isPlaying = audio.playingWord?.caseInsensitiveCompare(word) == .orderedSame
            && audio.playingAccent == accent
        return Button {
            audio.speak(word, accent: accent)
        } label: {
            HStack(spacing: 3) {
                Image(systemName: isPlaying ? "speaker.wave.2.fill" : "speaker.wave.1")
                    .font(.system(size: compact ? 11 : 12, weight: .semibold))
                Text(accent.shortLabel)
                    .font(.system(size: compact ? 11 : 12, weight: .semibold))
            }
            .foregroundStyle(isPlaying ? .white : Theme.primary)
            .padding(.horizontal, compact ? 8 : 10)
            .padding(.vertical, compact ? 4 : 6)
            .background(isPlaying ? Theme.primary : Theme.primarySoft)
            .clipShape(Capsule())
            .overlay(
                Capsule().stroke(Theme.primary.opacity(0.25), lineWidth: 1)
            )
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(accent.fullLabel) \(word)")
    }
}

// MARK: - Vocab Card Detail Sheet

struct VocabDetailSheet: View {
    @Environment(DocStore.self) private var store
    @Environment(\.dismiss) private var dismiss

    let vocab: Vocab

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    // Header
                    HStack(alignment: .top) {
                        VStack(alignment: .leading, spacing: 6) {
                            Text(vocab.word)
                                .font(.system(size: 28, weight: .bold, design: .serif))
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
                        }
                        Spacer()
                        Button {
                            store.toggleStar(word: vocab.word)
                        } label: {
                            let starred = store.isStarred(word: vocab.word)
                            Image(systemName: starred ? "star.fill" : "star")
                                .font(.title3)
                                .foregroundStyle(starred ? Theme.warning : Theme.inkMuted)
                                .padding(8)
                                .background(starred ? Theme.warningSoft : Theme.surfaceMuted)
                                .clipShape(Circle())
                        }
                        .buttonStyle(.plain)
                    }

                    HStack(spacing: 12) {
                        AccentPlayButtons(word: vocab.word)
                        Spacer()
                        if let url = SRS.dictionaryURL(for: vocab.word) {
                            Link(destination: url) {
                                HStack(spacing: 4) {
                                    Text("剑桥词典")
                                    Image(systemName: "arrow.up.right")
                                }
                                .font(.caption.weight(.medium))
                                .foregroundStyle(Theme.primary)
                            }
                        }
                    }

                    Divider()

                    VStack(alignment: .leading, spacing: 12) {
                        detailRow(title: "本文释义", value: vocab.glossZh, prominent: true)
                        detailRow(title: "常见他义", value: vocab.otherSenses)
                        detailRow(title: "常用搭配", value: vocab.collocations)
                        detailRow(title: "用法说明", value: vocab.usage)
                    }

                    if !vocab.exampleEn.isEmpty {
                        VStack(alignment: .leading, spacing: 6) {
                            Text("原境例句")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(Theme.inkMuted)
                            Text(vocab.exampleEn)
                                .font(.system(size: 16, design: .serif))
                                .foregroundStyle(Theme.ink)
                                .lineSpacing(4)
                            if !vocab.exampleZh.isEmpty {
                                Text(vocab.exampleZh)
                                    .font(.subheadline)
                                    .foregroundStyle(Theme.inkSecondary)
                            }
                        }
                        .padding(12)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Theme.surfaceMuted)
                        .clipShape(RoundedRectangle(cornerRadius: 10))
                    }
                }
                .padding(20)
            }
            .background(Theme.canvas)
            .navigationTitle("词汇详情")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("关闭") { dismiss() }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }

    @ViewBuilder
    private func detailRow(title: String, value: String, prominent: Bool = false) -> some View {
        let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmed.isEmpty {
            VStack(alignment: .leading, spacing: 3) {
                Text(title)
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(Theme.inkMuted)
                Text(trimmed)
                    .font(prominent ? .headline : .subheadline)
                    .foregroundStyle(Theme.ink)
            }
        }
    }
}

// MARK: - Shared KPI Card & Error Tag Strip

struct MetricKPICard: View {
    let title: String
    let value: String
    let accent: Color

    var body: some View {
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
}

struct ErrorTagPickerStrip: View {
    let selectedTag: ErrorTag?
    var prefix: String? = nil
    var showBorder: Bool = false
    let onToggle: (ErrorTag) -> Void

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 6) {
                if let prefix {
                    Text(prefix)
                        .font(.caption)
                        .foregroundStyle(Theme.inkMuted)
                }
                ForEach(ErrorTag.allCases, id: \.self) { tag in
                    let selected = selectedTag == tag
                    Button {
                        onToggle(tag)
                    } label: {
                        Text(Instructions.errorTagMeta(tag).label)
                            .font((showBorder ? Font.caption : Font.caption2).weight(.medium))
                            .foregroundStyle(selected ? .white : Theme.inkSecondary)
                            .padding(.horizontal, showBorder ? 9 : 8)
                            .padding(.vertical, 4)
                            .background(selected ? Theme.danger : Theme.surfaceMuted)
                            .clipShape(Capsule())
                            .overlay(
                                Group {
                                    if showBorder {
                                        Capsule().stroke(selected ? Theme.danger : Theme.border, lineWidth: 1)
                                    }
                                }
                            )
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }
}

// MARK: - Flow Chip Layout (iOS 16+)

struct FlowChipLayout: Layout {
    var spacing: CGFloat = 8

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let maxWidth = proposal.width ?? 320
        var x: CGFloat = 0
        var y: CGFloat = 0
        var rowHeight: CGFloat = 0

        for subview in subviews {
            let size = subview.sizeThatFits(.unspecified)
            if x + size.width > maxWidth && x > 0 {
                x = 0
                y += rowHeight + spacing
                rowHeight = 0
            }
            x += size.width + spacing
            rowHeight = max(rowHeight, size.height)
        }
        return CGSize(width: maxWidth, height: y + rowHeight)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX
        var y = bounds.minY
        var rowHeight: CGFloat = 0

        for subview in subviews {
            let size = subview.sizeThatFits(.unspecified)
            if x + size.width > bounds.maxX && x > bounds.minX {
                x = bounds.minX
                y += rowHeight + spacing
                rowHeight = 0
            }
            subview.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(size))
            x += size.width + spacing
            rowHeight = max(rowHeight, size.height)
        }
    }
}
