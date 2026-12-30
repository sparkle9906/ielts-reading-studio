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
                    onTriggerHaptic: { selectionHapticCount += 1 },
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
                Button("收起键盘") { focusedQuestion = nil }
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
            if nextPane == .passage { focusedQuestion = nil }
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
            Button("确认交卷") { submitAndOpenReview() }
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
                    Button { timer.countdownMode.toggle() } label: {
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

                    Button { timer.isVisible = false } label: {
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
                Button { timer.isVisible = true } label: {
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
                if !timer.isPaused { timer.elapsedSec += 1 }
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

                    Button { onJump(qNum) } label: {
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
