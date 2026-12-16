import SwiftUI

enum Theme {
    // 方向 B：现代雅思机考工作台配色（冷静浅灰白画布 + 纯白卡片 + 深海靛蓝主色）
    static let canvas = Color(red: 244/255, green: 246/255, blue: 249/255) // #F4F6F9
    static let card = Color.white
    static let surfaceMuted = Color(red: 248/255, green: 250/255, blue: 252/255) // #F8FAFC
    static let border = Color(red: 229/255, green: 231/255, blue: 235/255) // #E5E7EB
    static let borderStrong = Color(red: 203/255, green: 213/255, blue: 225/255) // #CBD5E1

    static let ink = Color(red: 17/255, green: 24/255, blue: 39/255) // #111827
    static let inkSecondary = Color(red: 75/255, green: 85/255, blue: 99/255) // #4B5563
    static let inkMuted = Color(red: 107/255, green: 114/255, blue: 128/255) // #6B7280

    static let primary = Color(red: 29/255, green: 78/255, blue: 216/255) // #1D4ED8
    static let primarySoft = Color(red: 239/255, green: 246/255, blue: 255/255) // #EFF6FF

    static let success = Color(red: 21/255, green: 128/255, blue: 61/255) // #15803D
    static let successSoft = Color(red: 240/255, green: 253/255, blue: 244/255) // #F0FDF4

    static let warning = Color(red: 180/255, green: 83/255, blue: 9/255) // #B45309
    static let warningSoft = Color(red: 255/255, green: 251/255, blue: 235/255) // #FFFBEB

    static let danger = Color(red: 185/255, green: 28/255, blue: 28/255) // #B91C1C
    static let dangerSoft = Color(red: 254/255, green: 242/255, blue: 242/255) // #FEF2F2

    static let cornerRadius: CGFloat = 14
    static let smallCornerRadius: CGFloat = 10
}

struct CardModifier: ViewModifier {
    var padding: CGFloat = 16
    var background: Color = Theme.card

    func body(content: Content) -> some View {
        content
            .padding(padding)
            .background(background)
            .clipShape(RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous)
                    .stroke(Theme.border, lineWidth: 1)
            )
    }
}

extension View {
    func cardStyle(padding: CGFloat = 16, background: Color = Theme.card) -> some View {
        modifier(CardModifier(padding: padding, background: background))
    }
}

struct PillBadge: View {
    let text: String
    var foreground: Color = Theme.inkSecondary
    var background: Color = Theme.surfaceMuted
    var border: Color? = Theme.border

    var body: some View {
        Text(text)
            .font(.caption.weight(.medium))
            .foregroundStyle(foreground)
            .padding(.horizontal, 8)
            .padding(.vertical, 3)
            .background(background)
            .clipShape(Capsule())
            .overlay {
                if let border {
                    Capsule().stroke(border, lineWidth: 1)
                }
            }
    }
}
