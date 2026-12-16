import SwiftUI
import UIKit

struct ReviewView: View {
    @Environment(DocStore.self) private var store
    @Environment(AppRouter.self) private var router

    let passage: Passage
    @State private var selectedTab: ReviewSubTab
    @State private var selectedAttemptIndex: Int = 0
    @State private var onlyWrongQuestions = false
    @State private var showTranslation = false
    @State private var showVocabMarks = true

    @State private var evidenceParagraphLabel: String? = nil
    @State private var evidenceQuote: String? = nil
    @State private var scrollTargetParagraph: String? = nil
    @State private var scrollTargetQuestion: Int? = nil

    @State private var activeVocabSheet: Vocab? = nil

    init(passage: Passage, initialTab: ReviewSubTab = .explanation, focusQuestion: Int? = nil) {
        self.passage = passage
        _selectedTab = State(initialValue: initialTab)
        _scrollTargetQuestion = State(initialValue: focusQuestion)
    }

    private var attempts: [AttemptRecord] {
        store.progress(for: passage.id).attempts
    }

    private var currentAttempt: AttemptRecord? {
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
                Button("重刷") {
                    router.openExam(passageId: passage.id)
                }
                .fontWeight(.semibold)
            }
        }
        .onAppear {
            if !attempts.isEmpty {
                selectedAttemptIndex = attempts.count - 1
            }
        }
        .sheet(item: $activeVocabSheet) { vocab in
            VocabDetailSheet(vocab: vocab)
        }
    }

    // MARK: - Top Summary Strip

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

    // MARK: - Passage Pane

    private var passagePane: some View {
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

    // MARK: - Explanation Pane

    private var explanationPane: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 14) {
                    HStack {
                        Picker("", selection: $onlyWrongQuestions) {
                            Text("全部题目").tag(false)
                            Text("只看错题").tag(true)
                        }
                        .pickerStyle(.segmented)
                        .frame(width: 200)
                        Spacer()
                    }

                    ForEach(passage.groups) { group in
                        let visibleQuestions = group.questions.filter { q in
                            guard onlyWrongQuestions, let att = currentAttempt else { return true }
                            return !Grader.isAnswerCorrect(question: q, group: group, given: att.answers[q.number])
                        }
                        if !visibleQuestions.isEmpty {
                            reviewGroupCard(group: group, questions: visibleQuestions)
                        }
                    }
                }
                .padding(16)
            }
            .onAppear {
                if let qNum = scrollTargetQuestion {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) {
                        withAnimation { proxy.scrollTo("rev-q-\(qNum)", anchor: .top) }
                        scrollTargetQuestion = nil
                    }
                }
            }
        }
    }

    private func reviewGroupCard(group: QuestionGroup, questions: [Question]) -> some View {
        let inst = Instructions.groupInstruction(for: group)
        let meaningfulOptions = Instructions.meaningfulGroupOptions(for: group)

        return VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text(inst.title)
                    .font(.headline)
                    .foregroundStyle(Theme.ink)
                Spacer()
                PillBadge(text: Instructions.kindLabel(group.kind).zh)
            }

            if !meaningfulOptions.isEmpty {
                VStack(alignment: .leading, spacing: 8) {
                    ForEach(meaningfulOptions) { opt in
                        let zhText = opt.zh.trimmingCharacters(in: .whitespacesAndNewlines)
                        HStack(alignment: .top, spacing: 8) {
                            Text(opt.id)
                                .font(.caption.bold().monospaced())
                                .foregroundStyle(Theme.primary)
                                .frame(minWidth: 26, alignment: .leading)
                                .fixedSize(horizontal: true, vertical: false)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(opt.en)
                                    .font(.system(size: 14, design: .serif))
                                    .foregroundStyle(Theme.ink)
                                    .fixedSize(horizontal: false, vertical: true)
                                if !zhText.isEmpty {
                                    Text(zhText)
                                        .font(.caption)
                                        .foregroundStyle(Theme.inkMuted)
                                        .fixedSize(horizontal: false, vertical: true)
                                }
                            }
                        }
                    }
                }
                .padding(10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Theme.surfaceMuted)
                .clipShape(RoundedRectangle(cornerRadius: 8))
            }

            ForEach(questions) { q in
                reviewQuestionItem(q, group: group)
                    .id("rev-q-\(q.number)")
                if q.number != questions.last?.number {
                    Divider()
                }
            }
        }
        .cardStyle(padding: 14)
    }

    private func reviewQuestionItem(_ question: Question, group: QuestionGroup) -> some View {
        let given = currentAttempt?.answers[question.number] ?? ""
        let isCorrect = currentAttempt != nil && Grader.isAnswerCorrect(question: question, group: group, given: given)
        let alts = Grader.acceptableAnswers(for: question)
        let currentTag = currentAttempt?.errorTags[question.number]

        return VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .top, spacing: 8) {
                Text("\(question.number)")
                    .font(.caption.bold().monospacedDigit())
                    .foregroundStyle(.white)
                    .frame(width: 24, height: 24)
                    .background(isCorrect ? Theme.success : Theme.danger)
                    .clipShape(RoundedRectangle(cornerRadius: 6))

                VStack(alignment: .leading, spacing: 3) {
                    SelectablePassageTextView(
                        attributedText: PassageTextBuilder.plainSerifNSAttributedString(
                            question.stemEn,
                            fontSize: 15.5,
                            lineSpacing: 3
                        ),
                        onSelectVocab: nil
                    )
                    .frame(maxWidth: .infinity, alignment: .leading)
                    if !question.stemZh.isEmpty {
                        Text(question.stemZh)
                            .font(.caption)
                            .foregroundStyle(Theme.inkSecondary)
                    }
                }
            }

            if let qOpts = question.options, !qOpts.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(qOpts) { opt in
                        let isRightOpt = alts.contains { $0.caseInsensitiveCompare(opt.id) == .orderedSame }
                        let isWrongPicked = !given.isEmpty && given.caseInsensitiveCompare(opt.id) == .orderedSame && !isRightOpt
                        let badgeBg: Color = isRightOpt ? Theme.success : (isWrongPicked ? Theme.danger : Theme.surfaceMuted)
                        let badgeFg: Color = (isRightOpt || isWrongPicked) ? .white : Theme.inkSecondary
                        let cardBg: Color = isRightOpt
                            ? Theme.successSoft.opacity(0.65)
                            : (isWrongPicked ? Theme.dangerSoft.opacity(0.65) : Theme.surfaceMuted)
                        let cardBorder: Color = isRightOpt
                            ? Theme.success.opacity(0.4)
                            : (isWrongPicked ? Theme.danger.opacity(0.4) : Theme.border)
                        let zhText = opt.zh.trimmingCharacters(in: .whitespacesAndNewlines)

                        HStack(alignment: .top, spacing: 8) {
                            Text(opt.id)
                                .font(.caption.bold())
                                .foregroundStyle(badgeFg)
                                .frame(width: 20, height: 20)
                                .background(badgeBg)
                                .clipShape(Circle())
                            VStack(alignment: .leading, spacing: 2) {
                                Text(opt.en)
                                    .font(.system(size: 14.5, design: .serif))
                                    .foregroundStyle(Theme.ink)
                                    .fixedSize(horizontal: false, vertical: true)
                                if !zhText.isEmpty {
                                    Text(zhText)
                                        .font(.caption)
                                        .foregroundStyle(Theme.inkSecondary)
                                        .fixedSize(horizontal: false, vertical: true)
                                }
                            }
                            Spacer(minLength: 0)
                        }
                        .padding(.horizontal, 10)
                        .padding(.vertical, 8)
                        .background(cardBg)
                        .clipShape(RoundedRectangle(cornerRadius: 8))
                        .overlay(
                            RoundedRectangle(cornerRadius: 8)
                                .stroke(cardBorder, lineWidth: 1)
                        )
                    }
                }
            }

            HStack(alignment: .center, spacing: 10) {
                VStack(alignment: .leading, spacing: 3) {
                    Text("你的答案：\(given.isEmpty ? "未作答" : given)")
                        .font(.caption.weight(.medium))
                        .foregroundStyle(isCorrect ? Theme.success : Theme.danger)
                        .fixedSize(horizontal: false, vertical: true)
                    Text("标准答案：\(alts.joined(separator: " / "))")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(Theme.ink)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 6)
                if let para = question.locateParagraph, !para.isEmpty {
                    Button {
                        evidenceParagraphLabel = para
                        evidenceQuote = question.locateQuote
                        scrollTargetParagraph = para
                        selectedTab = .passage
                    } label: {
                        Label("定位 \(para) 段", systemImage: "scope")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(Theme.primary)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 6)
                            .background(Theme.primarySoft)
                            .clipShape(Capsule())
                            .fixedSize(horizontal: true, vertical: false)
                    }
                    .buttonStyle(.plain)
                }
            }

            if !question.explanation.isEmpty {
                Text(question.explanation)
                    .font(.subheadline)
                    .foregroundStyle(Theme.inkSecondary)
                    .lineSpacing(4)
                    .padding(10)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Theme.surfaceMuted)
                    .clipShape(RoundedRectangle(cornerRadius: 8))
            }

            if !isCorrect, let att = currentAttempt {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        Text("错因:")
                            .font(.caption)
                            .foregroundStyle(Theme.inkMuted)
                        ForEach(ErrorTag.allCases, id: \.self) { tag in
                            let selected = currentTag == tag
                            Button {
                                store.setErrorTag(
                                    passageId: passage.id,
                                    attemptId: att.id,
                                    questionNumber: question.number,
                                    tag: selected ? nil : tag
                                )
                            } label: {
                                Text(Instructions.errorTagMeta(tag).label)
                                    .font(.caption.weight(.medium))
                                    .foregroundStyle(selected ? .white : Theme.inkSecondary)
                                    .padding(.horizontal, 9)
                                    .padding(.vertical, 4)
                                    .background(selected ? Theme.danger : Theme.surfaceMuted)
                                    .clipShape(Capsule())
                                    .overlay(
                                        Capsule().stroke(selected ? Theme.danger : Theme.border, lineWidth: 1)
                                    )
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
        }
    }

    // MARK: - Vocab Pane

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
                    Button {
                        activeVocabSheet = item
                    } label: {
                        VStack(alignment: .leading, spacing: 8) {
                            HStack(alignment: .center) {
                                Text(item.word)
                                    .font(.system(size: 18, weight: .bold, design: .serif))
                                    .foregroundStyle(Theme.ink)
                                if !item.ipa.isEmpty {
                                    Text(item.ipa)
                                        .font(.caption)
                                        .foregroundStyle(Theme.inkMuted)
                                }
                                if !item.pos.isEmpty {
                                    PillBadge(text: item.pos)
                                }
                                Spacer()
                                Button {
                                    store.toggleStar(word: item.word)
                                } label: {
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

    // MARK: - Patterns Pane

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
                            .frame(maxWidth: .infinity, alignment: .leading)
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

struct SelectablePassageTextView: UIViewRepresentable {
    let attributedText: NSAttributedString
    let onSelectVocab: ((String) -> Void)?

    func makeCoordinator() -> Coordinator {
        Coordinator(onSelectVocab: onSelectVocab)
    }

    func makeUIView(context: Context) -> UITextView {
        let tv = UITextView(usingTextLayoutManager: false)
        tv.isEditable = false
        tv.isSelectable = true
        tv.isScrollEnabled = false
        tv.backgroundColor = .clear
        tv.textContainerInset = .zero
        tv.textContainer.lineFragmentPadding = 0
        tv.textContainer.widthTracksTextView = true
        tv.textContainer.lineBreakMode = .byWordWrapping
        tv.textContainer.maximumNumberOfLines = 0
        tv.dataDetectorTypes = []
        tv.linkTextAttributes = [:]
        tv.delegate = context.coordinator
        tv.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        tv.setContentHuggingPriority(.required, for: .vertical)
        tv.attributedText = attributedText
        return tv
    }

    func updateUIView(_ uiView: UITextView, context: Context) {
        context.coordinator.onSelectVocab = onSelectVocab
        if !uiView.attributedText.isEqual(to: attributedText) {
            uiView.attributedText = attributedText
            uiView.invalidateIntrinsicContentSize()
        }
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView: UITextView, context: Context) -> CGSize? {
        if !uiView.attributedText.isEqual(to: attributedText) {
            uiView.attributedText = attributedText
        }
        let width = (proposal.width.flatMap { $0 > 0 && $0.isFinite ? $0 : nil })
            ?? (uiView.bounds.width > 0 ? uiView.bounds.width : 330)
        uiView.textContainer.size = CGSize(width: width, height: .greatestFiniteMagnitude)
        uiView.layoutManager.ensureLayout(for: uiView.textContainer)
        let usedRect = uiView.layoutManager.usedRect(for: uiView.textContainer)
        let fitted = uiView.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude))
        let bounding = attributedText.boundingRect(
            with: CGSize(width: width, height: .greatestFiniteMagnitude),
            options: [.usesLineFragmentOrigin, .usesFontLeading],
            context: nil
        )
        let height = ceil(max(usedRect.height, fitted.height, bounding.height)) + 4
        return CGSize(width: width, height: height)
    }

    final class Coordinator: NSObject, UITextViewDelegate {
        var onSelectVocab: ((String) -> Void)?

        init(onSelectVocab: ((String) -> Void)?) {
            self.onSelectVocab = onSelectVocab
        }

        func textView(
            _ textView: UITextView,
            primaryActionFor textItem: UITextItem,
            defaultAction: UIAction
        ) -> UIAction? {
            if case .link(let url) = textItem.content,
               url.scheme == "ielts-vocab",
               let onSelectVocab {
                let rawWord = url.host?.removingPercentEncoding
                    ?? url.absoluteString.replacingOccurrences(of: "ielts-vocab://", with: "").removingPercentEncoding
                    ?? ""
                if !rawWord.isEmpty {
                    return UIAction { _ in
                        onSelectVocab(rawWord)
                    }
                }
            }
            return defaultAction
        }
    }
}
