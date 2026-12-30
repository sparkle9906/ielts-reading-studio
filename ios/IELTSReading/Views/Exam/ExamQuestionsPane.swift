import SwiftUI

struct ExamQuestionsPane: View {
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
                    withAnimation { proxy.scrollTo("q-\(qNum)", anchor: .top) }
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
            questionHeader
            answerControl
        }
    }

    private var questionHeader: some View {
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
    }

    @ViewBuilder
    private var answerControl: some View {
        if kind == .completion {
            completionInput
        } else if let perQuestionOptions = question.options, !perQuestionOptions.isEmpty {
            choiceOptionsList(perQuestionOptions)
        } else if !selectableOptions.isEmpty {
            chipOptionsGrid
        }
    }

    private func choiceOptionsList(_ options: [QuestionOption]) -> some View {
        VStack(spacing: 8) {
            ForEach(options) { opt in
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
    }

    private var chipOptionsGrid: some View {
        FlowChipLayout(spacing: 8) {
            ForEach(selectableOptions) { opt in
                let selected = currentAnswer.caseInsensitiveCompare(opt.id) == .orderedSame
                let owner = (!selected && trackUsedAnswers) ? usedAnswersInGroup[opt.id.lowercased()] : nil
                let usedByOther = (owner != nil && owner != question.number) ? owner : nil

                Button {
                    onTriggerHaptic()
                    onSelectAnswer(selected ? "" : opt.id)
                } label: {
                    HStack(spacing: 4) {
                        Text(opt.id).font(.subheadline.weight(.semibold))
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
