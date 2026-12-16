import Observation
import SwiftUI

enum ExamPane: String, CaseIterable {
    case passage = "原文"
    case questions = "题目"
}

@MainActor
@Observable
final class ExamTimerModel {
    var elapsedSec: Int = 0
    var isPaused: Bool = false
    var countdownMode: Bool = false
    var isVisible: Bool = true
}

struct ExamView: View {
    @Environment(DocStore.self) private var store
    @Environment(AppRouter.self) private var router
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var scenePhase

    let passage: Passage

    @State private var selectedPane: ExamPane = .passage
    @State private var timer = ExamTimerModel()
    @State private var activeHighlightColor: HighlightColor = .yellow
    @State private var highlightTargetParagraph: Paragraph? = nil

    @State private var showSubmitConfirm = false
    @State private var showAbandonConfirm = false
    @State private var scrollTargetQuestion: Int? = nil
    @State private var selectionHapticCount = 0
    @State private var submitHapticCount = 0
    @FocusState private var focusedQuestion: Int?

    private var active: ActiveAttempt? {
        store.progress(for: passage.id).active
    }

    private var allQuestions: [(question: Question, group: QuestionGroup)] {
        Grader.questionsIn(passage)
    }

    private var currentAnswers: [Int: String] {
        active?.answers ?? [:]
    }

    private var answeredNumbers: Set<Int> {
        Set(allQuestions.compactMap { item in
            let qNum = item.question.number
            let val = currentAnswers[qNum] ?? ""
            return val.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : qNum
        })
    }

    private var flagSet: Set<Int> {
        Set(active?.flags ?? [])
    }

    var body: some View {
        VStack(spacing: 0) {
            topExamHeader
            Divider()
            Picker("", selection: $selectedPane) {
                ForEach(ExamPane.allCases, id: \.self) { pane in
                    Text(pane.rawValue).tag(pane)
                }
            }
            .pickerStyle(.segmented)
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .background(Theme.card)

            Divider()

            ZStack {
                ExamPassagePane(
                    passage: passage,
                    highlights: store.highlights(for: passage.id),
                    fontSize: store.doc.settings.fontSize.bodyPointSize,
                    activeHighlightColor: $activeHighlightColor,
                    onOpenHighlight: { highlightTargetParagraph = $0 }
                )
                .opacity(selectedPane == .passage ? 1 : 0)
                .allowsHitTesting(selectedPane == .passage)

                ExamQuestionsPane(
                    passage: passage,
                    answers: currentAnswers,
                    flags: flagSet,
                    scrollTargetQuestion: $scrollTargetQuestion,
                    focusedQuestion: $focusedQuestion,
                    onSelectAnswer: { qNum, value in
                        store.setAnswer(
                            passageId: passage.id,
                            questionNumber: qNum,
                            value: value,
                            elapsedSec: timer.elapsedSec
                        )
                    },
                    onTriggerHaptic: {
                        selectionHapticCount += 1
                    },
                    onToggleFlag: { qNum in
                        selectionHapticCount += 1
                        store.toggleFlag(
                            passageId: passage.id,
                            questionNumber: qNum,
                            elapsedSec: timer.elapsedSec
                        )
                    }
                )
                .opacity(selectedPane == .questions ? 1 : 0)
                .allowsHitTesting(selectedPane == .questions)
            }

            if focusedQuestion == nil {
                Divider()

                ExamBottomBar(
                    questionNumbers: allQuestions.map { $0.question.number },
                    answeredNumbers: answeredNumbers,
                    flaggedNumbers: flagSet,
                    onJump: { qNum in
                        selectedPane = .questions
                        scrollTargetQuestion = qNum
                    }
                )
            }
        }
        .background(Theme.canvas)
        .navigationBarBackButtonHidden(true)
        .toolbar(.hidden, for: .tabBar)
        .toolbar(.hidden, for: .navigationBar)
        .toolbar {
            ToolbarItemGroup(placement: .keyboard) {
                Spacer()
                Button("收起键盘") {
                    focusedQuestion = nil
                }
                .fontWeight(.semibold)
            }
        }
        .sensoryFeedback(.selection, trigger: selectionHapticCount)
        .sensoryFeedback(.success, trigger: submitHapticCount)
        .onAppear {
            timer.isVisible = store.doc.settings.showTimer
            store.startOrResumeExam(passageId: passage.id)
            timer.elapsedSec = store.progress(for: passage.id).active?.elapsedSec ?? 0
        }
        .onDisappear {
            store.saveElapsed(passageId: passage.id, elapsedSec: timer.elapsedSec)
        }
        .onChange(of: selectedPane) { _, nextPane in
            if nextPane == .passage {
                focusedQuestion = nil
            }
        }
        .onChange(of: scenePhase) { _, newPhase in
            if newPhase == .background || newPhase == .inactive {
                store.saveElapsed(passageId: passage.id, elapsedSec: timer.elapsedSec)
            }
        }
        .sheet(item: $highlightTargetParagraph) { paragraph in
            ParagraphHighlightSheet(passageId: passage.id, paragraph: paragraph, activeColor: activeHighlightColor)
        }
        .alert("确认交卷？", isPresented: $showSubmitConfirm) {
            Button("取消", role: .cancel) {}
            Button("确认交卷") {
                submitAndOpenReview()
            }
        } message: {
            let total = allQuestions.count
            let answered = answeredNumbers.count
            let unanswered = total - answered
            let flagged = flagSet.count
            Text("已答 \(answered)/\(total) 题" + (unanswered > 0 ? "，尚有 \(unanswered) 题未作答" : "") + (flagged > 0 ? "，\(flagged) 题已标记存疑" : "") + "。")
        }
        .alert("放弃本轮作答？", isPresented: $showAbandonConfirm) {
            Button("继续做题", role: .cancel) {}
            Button("放弃并退出", role: .destructive) {
                store.abandonActiveAttempt(passageId: passage.id)
                dismiss()
            }
        } message: {
            Text("当前暂存的答案与计时将被清除，已完成的历史成绩不受影响。")
        }
    }

    private func submitAndOpenReview() {
        submitHapticCount += 1
        store.submitExam(passage: passage, elapsedSec: timer.elapsedSec)
        if !router.libraryPath.isEmpty {
            router.libraryPath.removeLast()
        }
        router.libraryPath.append(AppRoute.review(passageId: passage.id, initialTab: .explanation, focusQuestion: nil))
    }

    // MARK: - Top Header

    private var topExamHeader: some View {
        HStack(spacing: 10) {
            Button {
                store.saveElapsed(passageId: passage.id, elapsedSec: timer.elapsedSec)
                dismiss()
            } label: {
                HStack(spacing: 4) {
                    Image(systemName: "chevron.left")
                    Text("返回")
                }
                .font(.subheadline.weight(.medium))
                .foregroundStyle(Theme.ink)
                .padding(.vertical, 6)
                .padding(.trailing, 8)
                .contentShape(Rectangle())
            }

            Spacer()

            ExamTimerBadge(
                timer: timer,
                suggestedMinutes: passage.suggestedMinutes,
                onPauseChanged: { elapsed in
                    store.saveElapsed(passageId: passage.id, elapsedSec: elapsed)
                }
            )

            Menu {
                Button(role: .destructive) {
                    showAbandonConfirm = true
                } label: {
                    Label("放弃本轮作答", systemImage: "xmark.circle")
                }
            } label: {
                Image(systemName: "ellipsis.circle")
                    .font(.title3)
                    .foregroundStyle(Theme.inkSecondary)
            }

            Button {
                if answeredNumbers.count == allQuestions.count && flagSet.isEmpty {
                    submitAndOpenReview()
                } else {
                    showSubmitConfirm = true
                }
            } label: {
                Text("交卷")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(.white)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 7)
                    .background(Theme.primary)
                    .clipShape(Capsule())
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .background(Theme.card.ignoresSafeArea(edges: .top))
    }
}

// MARK: - Isolated Timer Badge (absorbs 1s ticks without redrawing ExamView)

private struct ExamTimerBadge: View {
    @Bindable var timer: ExamTimerModel
    let suggestedMinutes: Int
    let onPauseChanged: (Int) -> Void

    var body: some View {
        Group {
            if timer.isVisible {
                let suggested = suggestedMinutes * 60
                let displaySec = timer.countdownMode ? max(0, suggested - timer.elapsedSec) : timer.elapsedSec
                let overtime = timer.countdownMode && timer.elapsedSec > suggested

                HStack(spacing: 6) {
                    Button {
                        timer.countdownMode.toggle()
                    } label: {
                        Text(Instructions.formatDuration(displaySec))
                            .font(.subheadline.monospacedDigit().bold())
                            .foregroundStyle(overtime ? Theme.danger : Theme.ink)
                    }
                    .buttonStyle(.plain)

                    Button {
                        timer.isPaused.toggle()
                        onPauseChanged(timer.elapsedSec)
                    } label: {
                        Image(systemName: timer.isPaused ? "play.fill" : "pause.fill")
                            .font(.caption)
                            .foregroundStyle(Theme.inkSecondary)
                    }
                    .buttonStyle(.plain)

                    Button {
                        timer.isVisible = false
                    } label: {
                        Image(systemName: "eye.slash")
                            .font(.caption)
                            .foregroundStyle(Theme.inkMuted)
                    }
                    .buttonStyle(.plain)
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .background(Theme.surfaceMuted)
                .clipShape(Capsule())
                .overlay(Capsule().stroke(Theme.border, lineWidth: 1))
            } else {
                Button {
                    timer.isVisible = true
                } label: {
                    Image(systemName: "timer")
                        .font(.subheadline)
                        .foregroundStyle(Theme.inkSecondary)
                        .padding(6)
                        .background(Theme.surfaceMuted)
                        .clipShape(Circle())
                }
            }
        }
        .task(id: timer.isPaused) {
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(1))
                if Task.isCancelled { break }
                if !timer.isPaused {
                    timer.elapsedSec += 1
                }
            }
        }
    }
}

// MARK: - Passage Pane & Cached Paragraph Card

private struct ExamPassagePane: View {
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
                    let pHighlights = highlights.filter { $0.paragraphLabel == para.label }
                    ExamParagraphCard(
                        paragraph: para,
                        highlights: pHighlights,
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
        _attributed = State(initialValue: PassageTextBuilder.buildAttributedParagraph(
            text: paragraph.en,
            highlights: highlights,
            evidenceRanges: [],
            vocabList: [],
            showVocabMarks: false,
            fontSize: fontSize
        ))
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
            attributed = PassageTextBuilder.buildAttributedParagraph(
                text: paragraph.en,
                highlights: nextHighlights,
                evidenceRanges: [],
                vocabList: [],
                showVocabMarks: false,
                fontSize: fontSize
            )
        }
        .onChange(of: fontSize) { _, nextSize in
            attributed = PassageTextBuilder.buildAttributedParagraph(
                text: paragraph.en,
                highlights: highlights,
                evidenceRanges: [],
                vocabList: [],
                showVocabMarks: false,
                fontSize: nextSize
            )
        }
    }
}

// MARK: - Questions Pane, Group Card & Question Row

private struct ExamQuestionsPane: View {
    let passage: Passage
    let answers: [Int: String]
    let flags: Set<Int>
    @Binding var scrollTargetQuestion: Int?
    var focusedQuestion: FocusState<Int?>.Binding
    let onSelectAnswer: (Int, String) -> Void
    let onTriggerHaptic: () -> Void
    let onToggleFlag: (Int) -> Void

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    ForEach(passage.groups) { group in
                        ExamQuestionGroupCard(
                            passage: passage,
                            group: group,
                            answers: answers,
                            flags: flags,
                            focusedQuestion: focusedQuestion,
                            onSelectAnswer: onSelectAnswer,
                            onTriggerHaptic: onTriggerHaptic,
                            onToggleFlag: onToggleFlag
                        )
                    }
                }
                .padding(.horizontal, 16)
                .padding(.top, 16)
                .padding(.bottom, focusedQuestion.wrappedValue != nil ? 36 : 16)
            }
            .scrollDismissesKeyboard(.interactively)
            .onChange(of: scrollTargetQuestion) { _, newValue in
                if let qNum = newValue {
                    withAnimation {
                        proxy.scrollTo("q-\(qNum)", anchor: .top)
                    }
                    scrollTargetQuestion = nil
                }
            }
            .onChange(of: focusedQuestion.wrappedValue) { _, newValue in
                guard let qNum = newValue else { return }
                Task { @MainActor in
                    try? await Task.sleep(for: .milliseconds(150))
                    withAnimation(.easeOut(duration: 0.25)) {
                        proxy.scrollTo("q-\(qNum)", anchor: .center)
                    }
                }
            }
        }
    }
}

private struct ExamQuestionGroupCard: View {
    let passage: Passage
    let group: QuestionGroup
    let answers: [Int: String]
    let flags: Set<Int>
    var focusedQuestion: FocusState<Int?>.Binding
    let onSelectAnswer: (Int, String) -> Void
    let onTriggerHaptic: () -> Void
    let onToggleFlag: (Int) -> Void

    private var selectableOptions: [QuestionOption] {
        Instructions.selectableOptions(for: group, passage: passage)
    }

    private var trackUsedAnswers: Bool {
        !group.reuse && (group.kind == .headings || group.kind == .information || group.kind == .features)
    }

    private var usedAnswersInGroup: [String: Int] {
        guard trackUsedAnswers else { return [:] }
        var map: [String: Int] = [:]
        for q in group.questions {
            if let ans = answers[q.number], !ans.isEmpty {
                map[ans.lowercased()] = q.number
            }
        }
        return map
    }

    var body: some View {
        let inst = Instructions.groupInstruction(for: group)
        let meaningfulOptions = Instructions.meaningfulGroupOptions(for: group)
        let usedMap = usedAnswersInGroup

        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                Text(inst.title)
                    .font(.headline)
                    .foregroundStyle(Theme.ink)
                Text(inst.subtitle)
                    .font(.subheadline)
                    .foregroundStyle(Theme.inkSecondary)
                    .fixedSize(horizontal: false, vertical: true)
                if let note = inst.note {
                    Text(note)
                        .font(.caption.italic().weight(.medium))
                        .foregroundStyle(Theme.primary)
                }
            }

            if !meaningfulOptions.isEmpty {
                VStack(alignment: .leading, spacing: 8) {
                    ForEach(meaningfulOptions) { opt in
                        HStack(alignment: .top, spacing: 10) {
                            Text(opt.id)
                                .font(.subheadline.bold().monospaced())
                                .foregroundStyle(Theme.primary)
                                .frame(minWidth: 28, alignment: .leading)
                                .fixedSize(horizontal: true, vertical: false)
                            Text(opt.en)
                                .font(.system(size: 15, design: .serif))
                                .foregroundStyle(Theme.ink)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Theme.surfaceMuted)
                .clipShape(RoundedRectangle(cornerRadius: 10))
                .overlay(RoundedRectangle(cornerRadius: 10).stroke(Theme.border, lineWidth: 1))
            }

            Divider()

            ForEach(group.questions) { q in
                ExamQuestionRow(
                    question: q,
                    kind: group.kind,
                    wordLimit: group.wordLimit,
                    trackUsedAnswers: trackUsedAnswers,
                    selectableOptions: selectableOptions,
                    currentAnswer: answers[q.number] ?? "",
                    isFlagged: flags.contains(q.number),
                    usedAnswersInGroup: usedMap,
                    focusedQuestion: focusedQuestion,
                    onSelectAnswer: { val in onSelectAnswer(q.number, val) },
                    onTriggerHaptic: onTriggerHaptic,
                    onToggleFlag: { onToggleFlag(q.number) }
                )
                .id("q-\(q.number)")

                if q.number != group.questions.last?.number {
                    Divider()
                }
            }
        }
        .cardStyle(padding: 16)
    }
}

private struct ExamQuestionRow: View {
    let question: Question
    let kind: QuestionKind
    let wordLimit: Int?
    let trackUsedAnswers: Bool
    let selectableOptions: [QuestionOption]
    let currentAnswer: String
    let isFlagged: Bool
    let usedAnswersInGroup: [String: Int]
    var focusedQuestion: FocusState<Int?>.Binding
    let onSelectAnswer: (String) -> Void
    let onTriggerHaptic: () -> Void
    let onToggleFlag: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top, spacing: 8) {
                Text("\(question.number)")
                    .font(.caption.bold().monospacedDigit())
                    .foregroundStyle(Theme.ink)
                    .frame(width: 24, height: 24)
                    .background(Theme.surfaceMuted)
                    .clipShape(RoundedRectangle(cornerRadius: 6))
                    .overlay(RoundedRectangle(cornerRadius: 6).stroke(Theme.border, lineWidth: 1))

                Text(question.stemEn)
                    .font(.system(size: 16, design: .serif))
                    .foregroundStyle(Theme.ink)
                    .fixedSize(horizontal: false, vertical: true)

                Spacer(minLength: 4)

                Button(action: onToggleFlag) {
                    Image(systemName: isFlagged ? "flag.fill" : "flag")
                        .font(.subheadline)
                        .foregroundStyle(isFlagged ? Theme.warning : Theme.inkMuted)
                        .padding(8)
                        .background(isFlagged ? Theme.warningSoft : .clear)
                        .clipShape(Circle())
                        .contentShape(Circle())
                }
                .buttonStyle(.plain)
            }

            if kind == .completion {
                completionInput
            } else if let perQuestionOptions = question.options, !perQuestionOptions.isEmpty {
                VStack(spacing: 8) {
                    ForEach(perQuestionOptions) { opt in
                        let selected = currentAnswer.caseInsensitiveCompare(opt.id) == .orderedSame
                        Button {
                            onTriggerHaptic()
                            onSelectAnswer(selected ? "" : opt.id)
                        } label: {
                            HStack(alignment: .top, spacing: 10) {
                                Text(opt.id)
                                    .font(.subheadline.bold())
                                    .foregroundStyle(selected ? .white : Theme.primary)
                                    .frame(width: 24, height: 24)
                                    .background(selected ? Theme.primary : Theme.primarySoft)
                                    .clipShape(Circle())
                                Text(opt.en)
                                    .font(.system(size: 15, design: .serif))
                                    .foregroundStyle(Theme.ink)
                                    .multilineTextAlignment(.leading)
                                    .fixedSize(horizontal: false, vertical: true)
                                Spacer()
                            }
                            .padding(10)
                            .background(selected ? Theme.primarySoft.opacity(0.7) : Theme.surfaceMuted)
                            .clipShape(RoundedRectangle(cornerRadius: 10))
                            .overlay(
                                RoundedRectangle(cornerRadius: 10)
                                    .stroke(selected ? Theme.primary : Theme.border, lineWidth: selected ? 1.5 : 1)
                            )
                            .contentShape(RoundedRectangle(cornerRadius: 10))
                        }
                        .buttonStyle(.plain)
                    }
                }
            } else if !selectableOptions.isEmpty {
                FlowChipLayout(spacing: 8) {
                    ForEach(selectableOptions) { opt in
                        let selected = currentAnswer.caseInsensitiveCompare(opt.id) == .orderedSame
                        let usedByOther: Int? = {
                            guard trackUsedAnswers, !selected else { return nil }
                            if let owner = usedAnswersInGroup[opt.id.lowercased()], owner != question.number {
                                return owner
                            }
                            return nil
                        }()

                        Button {
                            onTriggerHaptic()
                            onSelectAnswer(selected ? "" : opt.id)
                        } label: {
                            HStack(spacing: 4) {
                                Text(opt.id)
                                    .font(.subheadline.weight(.semibold))
                                if let usedByOther {
                                    Text("Q\(usedByOther)")
                                        .font(.caption2)
                                        .foregroundStyle(Theme.inkMuted)
                                }
                            }
                            .foregroundStyle(selected ? .white : (usedByOther != nil ? Theme.inkMuted : Theme.ink))
                            .padding(.horizontal, 12)
                            .padding(.vertical, 8)
                            .background(selected ? Theme.primary : (usedByOther != nil ? Theme.surfaceMuted : Theme.card))
                            .clipShape(RoundedRectangle(cornerRadius: 8))
                            .overlay(
                                RoundedRectangle(cornerRadius: 8)
                                    .stroke(selected ? Theme.primary : Theme.border, lineWidth: 1)
                            )
                            .contentShape(RoundedRectangle(cornerRadius: 8))
                            .opacity(usedByOther != nil ? 0.6 : 1)
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
        }
    }

    private var completionInput: some View {
        let binding = Binding<String>(
            get: { currentAnswer },
            set: { onSelectAnswer($0) }
        )
        let wc = Grader.wordCount(currentAnswer)
        let overLimit = wordLimit.map { wc > $0 } ?? false

        return VStack(alignment: .leading, spacing: 4) {
            TextField("输入英文答案", text: binding)
                .focused(focusedQuestion, equals: question.number)
                .submitLabel(.done)
                .onSubmit { focusedQuestion.wrappedValue = nil }
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .font(.system(size: 16, design: .serif))
                .padding(.horizontal, 12)
                .padding(.vertical, 10)
                .background(Theme.surfaceMuted)
                .clipShape(RoundedRectangle(cornerRadius: 10))
                .overlay(
                    RoundedRectangle(cornerRadius: 10)
                        .stroke(overLimit ? Theme.danger : Theme.borderStrong, lineWidth: 1)
                )
            if let limit = wordLimit, wc > 0 {
                Text("已输入 \(wc) 词（上限 \(limit) 词）")
                    .font(.caption)
                    .foregroundStyle(overLimit ? Theme.danger : Theme.inkMuted)
            }
        }
    }
}

// MARK: - Bottom Answer Sheet

private struct ExamBottomBar: View {
    let questionNumbers: [Int]
    let answeredNumbers: Set<Int>
    let flaggedNumbers: Set<Int>
    let onJump: (Int) -> Void

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(questionNumbers, id: \.self) { qNum in
                    let answered = answeredNumbers.contains(qNum)
                    let flagged = flaggedNumbers.contains(qNum)

                    Button {
                        onJump(qNum)
                    } label: {
                        ZStack(alignment: .topTrailing) {
                            Text("\(qNum)")
                                .font(.caption.bold().monospacedDigit())
                                .foregroundStyle(answered ? .white : Theme.ink)
                                .frame(width: 36, height: 36)
                                .background(answered ? Theme.primary : Theme.surfaceMuted)
                                .clipShape(RoundedRectangle(cornerRadius: 8))
                                .overlay(
                                    RoundedRectangle(cornerRadius: 8)
                                        .stroke(answered ? Theme.primary : Theme.border, lineWidth: 1)
                                )
                            if flagged {
                                Circle()
                                    .fill(Theme.warning)
                                    .frame(width: 8, height: 8)
                                    .offset(x: 2, y: -2)
                            }
                        }
                        .contentShape(RoundedRectangle(cornerRadius: 8))
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
        }
        .background(Theme.card.ignoresSafeArea(edges: .bottom))
    }
}

// MARK: - Paragraph Highlight Sheet (Sentence-level quick highlighter compatible with Web offsets)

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
