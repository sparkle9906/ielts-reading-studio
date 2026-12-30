import SwiftUI

struct WordsCatalogView: View {
    @Environment(DocStore.self) private var store

    let fullPool: [PoolVocab]
    @Binding var catalogSearch: String
    @Binding var masteryFilter: MasteryFilter
    let onOpenDetail: (Vocab) -> Void
    let onToggleStar: (String) -> Void
    let onStudyBatch: ([PoolVocab]) -> Void

    private var filteredCatalog: [PoolVocab] {
        let q = catalogSearch.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        return fullPool.filter { item in
            let s = store.doc.vocabSrs[item.id] ?? .empty()
            switch masteryFilter {
            case .all: break
            case .starred: if !s.starred { return false }
            case .newOrWeak: if s.level > 0 { return false }
            case .learning: if s.level != 1 && s.level != 2 { return false }
            case .mastered: if s.level < 3 { return false }
            }
            if !q.isEmpty {
                let hay = "\(item.vocab.word) \(item.vocab.glossZh) \(item.vocab.otherSenses)".lowercased()
                if !hay.contains(q) { return false }
            }
            return true
        }
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 12) {
                VStack(spacing: 8) {
                    TextField("搜索单词或中文释义", text: $catalogSearch)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .padding(.horizontal, 12)
                        .padding(.vertical, 9)
                        .background(Theme.card)
                        .clipShape(RoundedRectangle(cornerRadius: 10))
                        .overlay(RoundedRectangle(cornerRadius: 10).stroke(Theme.border, lineWidth: 1))

                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            ForEach(MasteryFilter.allCases, id: \.self) { m in
                                let selected = masteryFilter == m
                                Button { masteryFilter = m } label: {
                                    Text(m.rawValue)
                                        .font(.caption.weight(.medium))
                                        .foregroundStyle(selected ? .white : Theme.inkSecondary)
                                        .padding(.horizontal, 11)
                                        .padding(.vertical, 6)
                                        .background(selected ? Theme.primary : Theme.card)
                                        .clipShape(Capsule())
                                        .overlay(Capsule().stroke(selected ? Theme.primary : Theme.border, lineWidth: 1))
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }

                    HStack {
                        Text("共 \(filteredCatalog.count) 词")
                            .font(.caption)
                            .foregroundStyle(Theme.inkMuted)
                        Spacer()
                        if !filteredCatalog.isEmpty {
                            Button("复习筛选结果") { onStudyBatch(filteredCatalog) }
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(Theme.primary)
                        }
                    }
                }

                LazyVStack(spacing: 10) {
                    ForEach(filteredCatalog) { item in
                        catalogRow(item)
                    }
                }
            }
            .padding(16)
        }
        .scrollDismissesKeyboard(.interactively)
    }

    private func catalogRow(_ item: PoolVocab) -> some View {
        let s = store.doc.vocabSrs[item.id] ?? .empty()
        let levelText = s.level == 0 ? "生疏" : (s.level < 3 ? "学习中" : "已掌握")
        let levelColor = s.level == 0 ? Theme.inkMuted : (s.level < 3 ? Theme.warning : Theme.success)

        return Button { onOpenDetail(item.vocab) } label: {
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    Text(item.vocab.word)
                        .font(.system(size: 17, weight: .bold, design: .serif))
                        .foregroundStyle(Theme.ink)
                    if !item.vocab.ipa.isEmpty {
                        Text(item.vocab.ipa).font(.caption).foregroundStyle(Theme.inkMuted)
                    }
                    Spacer()
                    PillBadge(text: levelText, foreground: levelColor)
                    Button { onToggleStar(item.vocab.word) } label: {
                        Image(systemName: s.starred ? "star.fill" : "star")
                            .foregroundStyle(s.starred ? Theme.warning : Theme.inkMuted)
                    }
                    .buttonStyle(.plain)
                }

                HStack {
                    Text(item.vocab.glossZh)
                        .font(.subheadline)
                        .foregroundStyle(Theme.inkSecondary)
                        .lineLimit(1)
                    Spacer()
                    AccentPlayButtons(word: item.vocab.word, compact: true)
                }
            }
            .cardStyle(padding: 12)
        }
        .buttonStyle(.plain)
    }
}
