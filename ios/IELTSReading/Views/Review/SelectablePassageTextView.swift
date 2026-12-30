import SwiftUI
import UIKit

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
