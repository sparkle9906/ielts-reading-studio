import SwiftUI

extension ReviewView {
    var explanationPane: some View {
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
                if q.number != questions.last?.number { Divider() }
            }
        }
        .cardStyle(padding: 14)
    }

    private func reviewChoiceOptions(_ options: [QuestionOption], given: String, alts: [String]) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(options) { opt in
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
                .overlay(RoundedRectangle(cornerRadius: 8).stroke(cardBorder, lineWidth: 1))
            }
        }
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
                reviewChoiceOptions(qOpts, given: given, alts: alts)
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
                ErrorTagPickerStrip(selectedTag: currentTag, prefix: "错因:", showBorder: true) { tag in
                    store.setErrorTag(
                        passageId: passage.id,
                        attemptId: att.id,
                        questionNumber: question.number,
                        tag: currentTag == tag ? nil : tag
                    )
                }
            }
        }
    }
}
