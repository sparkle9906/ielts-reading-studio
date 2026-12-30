import SwiftUI

struct WordsFlashCardView: View {
    let item: PoolVocab
    let srsState: VocabSrsState
    let cardIndex: Int
    let totalCount: Int
    let mode: WordsReviewMode
    let revealed: Bool
    @Binding var typedWord: String
    let spellChecked: Bool
    let spellCorrect: Bool
    var spellFocused: FocusState<Bool>.Binding
    let onToggleStar: () -> Void
    let onCheckSpelling: () -> Void
    let onReveal: () -> Void
    let onOpenDetail: () -> Void
    let onRate: (VocabRating) -> Void

    private var vocab: Vocab { item.vocab }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack {
                Text("\(cardIndex + 1) / \(totalCount)")
                    .font(.caption.bold().monospacedDigit())
                    .foregroundStyle(Theme.inkMuted)
                ProgressView(value: Double(cardIndex + 1), total: Double(max(1, totalCount)))
                    .tint(Theme.primary)
                Button(action: onToggleStar) {
                    Image(systemName: srsState.starred ? "star.fill" : "star")
                        .font(.title3)
                        .foregroundStyle(srsState.starred ? Theme.warning : Theme.inkMuted)
                }
                .buttonStyle(.plain)
            }

            switch mode {
            case .enToZh:
                enToZhFront
            case .zhToEn:
                zhToEnFront
            case .spell:
                spellFront
            }

            if revealed {
                Divider()
                revealedDetails
                ratingBar
            } else {
                Button(action: onReveal) {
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

    private var enToZhFront: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(vocab.word)
                .font(.system(size: 32, weight: .bold, design: .serif))
                .foregroundStyle(Theme.ink)
            HStack(spacing: 8) {
                if !vocab.ipa.isEmpty {
                    Text(vocab.ipa).font(.subheadline).foregroundStyle(Theme.inkMuted)
                }
                if !vocab.pos.isEmpty { PillBadge(text: vocab.pos) }
            }
            AccentPlayButtons(word: vocab.word).padding(.top, 4)
        }
    }

    private var zhToEnFront: some View {
        VStack(alignment: .leading, spacing: 8) {
            if !vocab.pos.isEmpty { PillBadge(text: vocab.pos) }
            Text(vocab.glossZh).font(.title2.bold()).foregroundStyle(Theme.ink)
            if !vocab.otherSenses.isEmpty {
                Text(vocab.otherSenses).font(.subheadline).foregroundStyle(Theme.inkSecondary)
            }
        }
    }

    private var spellFront: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(vocab.glossZh).font(.title3.bold()).foregroundStyle(Theme.ink)
            HStack {
                AccentPlayButtons(word: vocab.word)
                Spacer()
            }
            HStack(spacing: 8) {
                TextField("拼写英文单词", text: $typedWord)
                    .focused(spellFocused)
                    .submitLabel(.done)
                    .onSubmit {
                        spellFocused.wrappedValue = false
                        onCheckSpelling()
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
                    spellFocused.wrappedValue = false
                    onCheckSpelling()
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

    private var revealedDetails: some View {
        VStack(alignment: .leading, spacing: 8) {
            if mode != .enToZh {
                HStack {
                    Text(vocab.word)
                        .font(.system(size: 22, weight: .bold, design: .serif))
                        .foregroundStyle(Theme.ink)
                    if !vocab.ipa.isEmpty {
                        Text(vocab.ipa).font(.caption).foregroundStyle(Theme.inkMuted)
                    }
                    Spacer()
                    AccentPlayButtons(word: vocab.word, compact: true)
                }
            }
            if mode == .enToZh {
                Text(vocab.glossZh).font(.title3.bold()).foregroundStyle(Theme.primary)
                if !vocab.otherSenses.isEmpty {
                    Text("他义：\(vocab.otherSenses)").font(.subheadline).foregroundStyle(Theme.inkSecondary)
                }
            }
            if !vocab.collocations.isEmpty {
                Text("搭配：\(vocab.collocations)").font(.subheadline).foregroundStyle(Theme.inkSecondary)
            }
            if !vocab.exampleEn.isEmpty {
                VStack(alignment: .leading, spacing: 4) {
                    Text(vocab.exampleEn)
                        .font(.system(size: 15, design: .serif))
                        .foregroundStyle(Theme.ink)
                    if !vocab.exampleZh.isEmpty {
                        Text(vocab.exampleZh).font(.caption).foregroundStyle(Theme.inkSecondary)
                    }
                }
                .padding(10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Theme.surfaceMuted)
                .clipShape(RoundedRectangle(cornerRadius: 8))
            }
            HStack {
                Button("查看完整词卡", action: onOpenDetail)
                    .font(.caption.weight(.medium))
                Spacer()
                if let url = SRS.dictionaryURL(for: vocab.word) {
                    Link("剑桥词典", destination: url)
                        .font(.caption.weight(.medium))
                }
            }
            .foregroundStyle(Theme.primary)
        }
    }

    private var ratingBar: some View {
        HStack(spacing: 10) {
            ratingButton(title: "生疏", subtitle: "重来", color: Theme.danger, bg: Theme.dangerSoft) { onRate(.again) }
            ratingButton(title: "模糊", subtitle: "1 天后", color: Theme.warning, bg: Theme.warningSoft) { onRate(.hard) }
            ratingButton(title: "掌握", subtitle: "拉长间隔", color: Theme.success, bg: Theme.successSoft) { onRate(.good) }
        }
    }

    private func ratingButton(title: String, subtitle: String, color: Color, bg: Color, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(spacing: 2) {
                Text(title).font(.subheadline.bold())
                Text(subtitle).font(.caption2)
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
}
