import SwiftUI

private struct CachedParaphraseRow: Identifiable {
    let id: String
    let item: ParaphraseItem
    let searchableText: String
    let pairAttr: AttributedString
    let exampleAttr: AttributedString?
}

struct ParaphrasesView: View {
    @Environment(DocStore.self) private var store
    @Environment(AppRouter.self) private var router

    @State private var searchText = ""
    @State private var cachedRows: [CachedParaphraseRow] = []
    @FocusState private var isSearchFocused: Bool

    private var dataFingerprint: String {
        let passagePart = store.allPassages.map(\.id).joined(separator: ",")
        let progressPart = store.doc.progress
            .map { "\($0.key):\($0.value.attempts.count)" }
            .sorted()
            .joined(separator: ",")
        return "\(passagePart)|\(progressPart)"
    }

    var body: some View {
        NavigationStack {
            Group {
                if cachedRows.isEmpty {
                    emptyStateView
                } else {
                    listView
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Theme.canvas)
            .navigationTitle("同义替换")
            .navigationBarTitleDisplayMode(.large)
            .toolbar {
                TopUtilityToolbar()
                ToolbarItemGroup(placement: .keyboard) {
                    Spacer()
                    Button("完成") {
                        isSearchFocused = false
                    }
                    .fontWeight(.semibold)
                }
            }
            .onAppear {
                rebuildCacheIfNeeded()
            }
            .onChange(of: dataFingerprint) { _, _ in
                rebuildCacheIfNeeded()
            }
        }
    }

    private func rebuildCacheIfNeeded() {
        let items = ParaphraseExtractor.extractParaphrases(
            passages: store.allPassages,
            progress: store.doc.progress
        )
        cachedRows = items.map { item in
            let searchable = [
                item.stemExpr,
                item.passageExpr,
                item.note ?? "",
                item.exampleEn ?? "",
                item.exampleZh ?? ""
            ]
            .joined(separator: "\n")
            .lowercased()

            let exampleAttr: AttributedString? = {
                guard let en = item.exampleEn, !en.isEmpty else { return nil }
                return Self.highlightedExample(sentence: en, passageExpr: item.passageExpr)
            }()

            return CachedParaphraseRow(
                id: item.id,
                item: item,
                searchableText: searchable,
                pairAttr: Self.pairAttributedString(stem: item.stemExpr, passage: item.passageExpr),
                exampleAttr: exampleAttr
            )
        }
    }

    private var emptyStateView: some View {
        VStack(spacing: 10) {
            Image(systemName: "arrow.left.arrow.right.circle")
                .font(.system(size: 36))
                .foregroundStyle(Theme.inkMuted)
            Text("暂无同义替换记录")
                .font(.headline)
                .foregroundStyle(Theme.ink)
            Text("完成阅读文章后，同义替换、原文例句与翻译会自动沉淀到这里。")
                .font(.subheadline)
                .foregroundStyle(Theme.inkMuted)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 28)
        }
        .padding(.vertical, 64)
    }

    private var listView: some View {
        let trimmedQuery = searchText.trimmingCharacters(in: .whitespacesAndNewlines)
        let q = trimmedQuery.lowercased()
        let visibleRows = q.isEmpty
            ? cachedRows
            : cachedRows.filter { $0.searchableText.contains(q) }

        return ScrollView {
            VStack(spacing: 12) {
                HStack(spacing: 8) {
                    HStack(spacing: 8) {
                        Image(systemName: "magnifyingglass")
                            .font(.subheadline)
                            .foregroundStyle(Theme.inkMuted)
                        TextField("搜索替换表达、例句或翻译", text: $searchText)
                            .focused($isSearchFocused)
                            .submitLabel(.search)
                            .onSubmit {
                                isSearchFocused = false
                            }
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                        if !searchText.isEmpty {
                            Button {
                                searchText = ""
                            } label: {
                                Image(systemName: "xmark.circle.fill")
                                    .font(.subheadline)
                                    .foregroundStyle(Theme.inkMuted)
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel("清空搜索")
                        }
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 9)
                    .background(Theme.card)
                    .clipShape(RoundedRectangle(cornerRadius: 10))
                    .overlay(RoundedRectangle(cornerRadius: 10).stroke(Theme.border, lineWidth: 1))

                    if isSearchFocused {
                        Button("收起") {
                            isSearchFocused = false
                        }
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(Theme.primary)
                        .fixedSize()
                    } else {
                        Text(trimmedQuery.isEmpty ? "共 \(cachedRows.count) 组" : "\(visibleRows.count) / \(cachedRows.count) 组")
                            .font(.caption.monospacedDigit())
                            .foregroundStyle(Theme.inkMuted)
                            .fixedSize()
                    }
                }

                Group {
                    if visibleRows.isEmpty {
                        Text("没有找到与「\(trimmedQuery)」相关的同义替换")
                            .font(.subheadline)
                            .foregroundStyle(Theme.inkMuted)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 36)
                            .cardStyle(padding: 16)
                    } else {
                        LazyVStack(spacing: 12) {
                            ForEach(visibleRows) { row in
                                paraphraseCard(row)
                            }
                        }
                    }
                }
                .contentShape(Rectangle())
                .simultaneousGesture(
                    TapGesture().onEnded {
                        if isSearchFocused {
                            isSearchFocused = false
                        }
                    }
                )
            }
            .padding(16)
        }
        .scrollDismissesKeyboard(.immediately)
    }

    private func paraphraseCard(_ row: CachedParaphraseRow) -> some View {
        let item = row.item
        return VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 5) {
                Text(row.pairAttr)
                    .fixedSize(horizontal: false, vertical: true)

                if let note = item.note, !note.isEmpty {
                    Text(note)
                        .font(.caption)
                        .foregroundStyle(Theme.inkSecondary)
                }
            }

            if row.exampleAttr != nil || (item.exampleZh != nil && !(item.exampleZh?.isEmpty ?? true)) {
                VStack(alignment: .leading, spacing: 6) {
                    if let attr = row.exampleAttr {
                        Text(attr)
                            .lineSpacing(3)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    if let exampleZh = item.exampleZh, !exampleZh.isEmpty {
                        Text(exampleZh)
                            .font(.subheadline)
                            .foregroundStyle(Theme.inkSecondary)
                            .lineSpacing(2)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .padding(.vertical, 10)
                .padding(.horizontal, 12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Theme.surfaceMuted)
                .overlay(alignment: .leading) {
                    Rectangle()
                        .fill(Theme.primary.opacity(0.35))
                        .frame(width: 2.5)
                }
                .clipShape(RoundedRectangle(cornerRadius: 8))
            }

            HStack {
                Spacer()
                Button {
                    isSearchFocused = false
                    router.openReview(passageId: item.passageId, tab: .explanation, focusQuestion: item.questionNumber)
                } label: {
                    Text("查看精讲 →")
                        .font(.caption.weight(.medium))
                        .foregroundStyle(Theme.inkMuted)
                }
                .buttonStyle(.plain)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .cardStyle(padding: 15)
    }

    private static func pairAttributedString(stem: String, passage: String) -> AttributedString {
        var result = AttributedString(stem)
        result.font = .system(size: 16, weight: .semibold, design: .serif)
        result.foregroundColor = Theme.ink

        var approx = AttributedString("  ≈  ")
        approx.font = .system(size: 14, weight: .bold)
        approx.foregroundColor = Theme.primary
        result.append(approx)

        var target = AttributedString(passage)
        target.font = .system(size: 16, weight: .semibold, design: .serif)
        target.foregroundColor = Theme.primary
        result.append(target)

        return result
    }

    private static func highlightedExample(sentence: String, passageExpr: String) -> AttributedString {
        var attr = AttributedString(sentence)
        attr.font = .system(size: 14.5, weight: .regular, design: .serif)
        attr.foregroundColor = Theme.ink

        let ranges = ParaphraseExtractor.highlightRanges(in: sentence, passageExpr: passageExpr)
        for range in ranges {
            if let attrRange = Range(range, in: attr) {
                attr[attrRange].foregroundColor = Theme.primary
                attr[attrRange].backgroundColor = Theme.primarySoft
                attr[attrRange].font = .system(size: 14.5, weight: .semibold, design: .serif)
            }
        }
        return attr
    }
}
