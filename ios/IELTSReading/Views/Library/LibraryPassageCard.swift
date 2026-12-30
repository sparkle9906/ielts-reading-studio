import SwiftUI

struct LibraryPassageCard: View {
    let passage: Passage
    let entry: PassageProgress
    let isGenerated: Bool
    let onOpenReview: () -> Void
    let onOpenExam: () -> Void
    let onDelete: () -> Void

    var body: some View {
        let attempts = entry.attempts
        let completed = !attempts.isEmpty
        let hasActive = entry.active != nil
        let latest = attempts.last
        let prev = attempts.count >= 2 ? attempts[attempts.count - 2] : nil

        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 6) {
                PillBadge(text: passage.difficulty.shortLabel, foreground: Theme.primary, background: Theme.primarySoft, border: Theme.primary.opacity(0.2))
                if isGenerated {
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
                        if let prev, latest.correct - prev.correct > 0 {
                            Text("+\(latest.correct - prev.correct)")
                                .font(.caption2.bold())
                                .foregroundStyle(Theme.success)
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
                    Button(action: onOpenReview) {
                        Label("精讲", systemImage: "text.book.closed")
                            .font(.subheadline.weight(.semibold))
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 9)
                            .background(Theme.primary)
                            .foregroundStyle(.white)
                            .clipShape(RoundedRectangle(cornerRadius: 10))
                    }
                    .buttonStyle(.plain)

                    Button(action: onOpenExam) {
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
                    Button(action: onOpenExam) {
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

                Button(role: .destructive, action: onDelete) {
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
