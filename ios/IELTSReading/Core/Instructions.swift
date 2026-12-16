import Foundation

struct GroupInstruction {
    let title: String
    let subtitle: String
    let note: String?
}

struct ErrorTagMeta {
    let label: String
    let tip: String
}

enum Instructions {
    static func kindLabel(_ kind: QuestionKind) -> (en: String, zh: String) {
        switch kind {
        case .trueFalse: return ("TRUE / FALSE / NOT GIVEN", "判断正误 (T/F/NG)")
        case .yesNo: return ("YES / NO / NOT GIVEN", "作者观点 (Y/N/NG)")
        case .headings: return ("Matching Headings", "段落小标题")
        case .information: return ("Matching Information", "段落信息定位")
        case .features: return ("Matching Features", "特征/人物匹配")
        case .choice: return ("Multiple Choice", "单项选择")
        case .completion: return ("Summary / Note Completion", "摘要/笔记填空")
        }
    }

    static func errorTagMeta(_ tag: ErrorTag) -> ErrorTagMeta {
        switch tag {
        case .locate:
            return ErrorTagMeta(label: "定位偏差", tip: "未找准对应段落或核心定位句，建议先划题干锚点词再扫读。")
        case .paraphrase:
            return ErrorTagMeta(label: "同义替换", tip: "未识别出原文与题干的同义改写，建议复盘时积累词组替换。")
        case .vocab:
            return ErrorTagMeta(label: "词汇障碍", tip: "关键词或熟词僻义理解有误，建议将本题生词加入重点复习。")
        case .overinfer:
            return ErrorTagMeta(label: "过度推断", tip: "主观脑补了原文未提及的比较或因果，混淆 FALSE 与 NOT GIVEN。")
        case .trap:
            return ErrorTagMeta(label: "干扰陷阱", tip: "被局部原词重现或细节修饰语吸引，忽略了否定/转折信号。")
        case .time:
            return ErrorTagMeta(label: "字数/超时", tip: "填空超出词数限制、词性未匹配，或时间紧张导致仓促作答。")
        }
    }

    private static func wordLimitText(_ limit: Int?) -> String {
        guard let limit else { return "WORDS FROM THE PASSAGE" }
        switch limit {
        case 1: return "ONE WORD ONLY"
        case 2: return "NO MORE THAN TWO WORDS"
        case 3: return "NO MORE THAN THREE WORDS"
        default: return "NO MORE THAN \(limit) WORDS"
        }
    }

    static func groupInstruction(for group: QuestionGroup) -> GroupInstruction {
        let nums = group.questions.map { $0.number }
        let first = nums.first ?? 1
        let last = nums.last ?? first
        let title = first == last ? "Question \(first)" : "Questions \(first)–\(last)"
        let note = group.reuse ? "NB: You may use any letter more than once." : nil

        switch group.kind {
        case .trueFalse:
            return GroupInstruction(
                title: title,
                subtitle: "Do the following statements agree with the information given in the passage? Choose TRUE, FALSE, or NOT GIVEN.",
                note: nil
            )
        case .yesNo:
            return GroupInstruction(
                title: title,
                subtitle: "Do the following statements agree with the claims of the writer? Choose YES, NO, or NOT GIVEN.",
                note: nil
            )
        case .headings:
            return GroupInstruction(
                title: title,
                subtitle: "Choose the correct heading for each paragraph from the list of headings below.",
                note: note
            )
        case .information:
            return GroupInstruction(
                title: title,
                subtitle: "Which paragraph contains the following information? Choose the correct letter.",
                note: note
            )
        case .features:
            return GroupInstruction(
                title: title,
                subtitle: "Match each statement with the correct item from the list below.",
                note: note
            )
        case .choice:
            return GroupInstruction(
                title: title,
                subtitle: "Choose the correct letter, A, B, C or D.",
                note: nil
            )
        case .completion:
            return GroupInstruction(
                title: title,
                subtitle: "Complete the summary/notes below. Write \(wordLimitText(group.wordLimit)) from the passage for each answer.",
                note: nil
            )
        }
    }

    /// Returns true if group options contain meaningful descriptions distinct from option ids (e.g. headings/features),
    /// filtering out redundant TRUE/True or NOT GIVEN/Not Given lists.
    static func meaningfulGroupOptions(for group: QuestionGroup) -> [QuestionOption] {
        guard let opts = group.options else { return [] }
        let meaningful = opts.filter { opt in
            let idNorm = opt.id.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            let enNorm = opt.en.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            return !enNorm.isEmpty && enNorm != idNorm
        }
        return meaningful
    }

    static func selectableOptions(for group: QuestionGroup, passage: Passage) -> [QuestionOption] {
        switch group.kind {
        case .trueFalse:
            return ["TRUE", "FALSE", "NOT GIVEN"].map { QuestionOption(id: $0, en: "") }
        case .yesNo:
            return ["YES", "NO", "NOT GIVEN"].map { QuestionOption(id: $0, en: "") }
        case .information:
            if let opts = group.options, !opts.isEmpty {
                return opts
            }
            return passage.paragraphs.map { QuestionOption(id: $0.label, en: "") }
        default:
            return group.options ?? []
        }
    }

    static func formatDuration(_ sec: Int) -> String {
        let clamped = max(0, sec)
        let m = clamped / 60
        let s = clamped % 60
        return String(format: "%02d:%02d", m, s)
    }

    static func formatBand(_ band: Double?) -> String {
        guard let band else { return "—" }
        return String(format: "%.1f", band)
    }
}
