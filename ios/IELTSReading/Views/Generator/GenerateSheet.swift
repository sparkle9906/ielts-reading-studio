import SwiftUI

struct GenerateSheet: View {
    @Environment(DocStore.self) private var store
    @Environment(AppRouter.self) private var router
    @Environment(\.dismiss) private var dismiss

    @State private var difficulty: Difficulty? = .passage2
    @State private var topic: String = ""
    @State private var selectedKinds: Set<QuestionKind> = []

    init(initialFocusKind: QuestionKind? = nil) {
        if let initialFocusKind {
            _selectedKinds = State(initialValue: [initialFocusKind])
        }
    }

    var body: some View {
        let route = CloudSyncService.resolveAIRoute(config: store.cloudConfig, settings: store.doc.settings)
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    if store.isGenerating {
                        generatingBanner
                    } else if let blocked = route.blockedReason {
                        Text(blocked)
                            .font(.subheadline)
                            .foregroundStyle(Theme.danger)
                            .padding(12)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(Theme.dangerSoft)
                            .clipShape(RoundedRectangle(cornerRadius: 10))
                    } else if let err = store.generateError {
                        Text(err)
                            .font(.subheadline)
                            .foregroundStyle(Theme.danger)
                            .padding(12)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(Theme.dangerSoft)
                            .clipShape(RoundedRectangle(cornerRadius: 10))
                    } else if let created = store.lastGeneratedPassage {
                        // 刚生成的 AI 题目严格防剧透：不展示中文标题、题数、题型
                        VStack(alignment: .leading, spacing: 10) {
                            PillBadge(text: "已加入题库", foreground: Theme.success, background: Theme.successSoft)
                            Text(created.titleEn)
                                .font(.system(size: 19, weight: .bold, design: .serif))
                                .foregroundStyle(Theme.ink)
                            Button {
                                dismiss()
                                router.openExam(passageId: created.id)
                            } label: {
                                Label("立即开始做题", systemImage: "play.fill")
                                    .font(.headline)
                                    .foregroundStyle(.white)
                                    .frame(maxWidth: .infinity)
                                    .padding(.vertical, 12)
                                    .background(Theme.primary)
                                    .clipShape(RoundedRectangle(cornerRadius: 12))
                            }
                            .buttonStyle(.plain)
                        }
                        .cardStyle(padding: 16)
                    }

                    VStack(alignment: .leading, spacing: 10) {
                        Text("目标难度")
                            .font(.subheadline.bold())
                        HStack(spacing: 8) {
                            diffButton(title: "随机", value: nil)
                            ForEach(Difficulty.allCases, id: \.self) { d in
                                diffButton(title: d.shortLabel, value: d)
                            }
                        }
                    }

                    VStack(alignment: .leading, spacing: 8) {
                        Text("主题偏好（可选）")
                            .font(.subheadline.bold())
                        TextField("例如：deep-sea ecology / urban architecture", text: $topic)
                            .textInputAutocapitalization(.never)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 10)
                            .background(Theme.card)
                            .clipShape(RoundedRectangle(cornerRadius: 10))
                            .overlay(RoundedRectangle(cornerRadius: 10).stroke(Theme.border, lineWidth: 1))
                    }

                    VStack(alignment: .leading, spacing: 10) {
                        Text("指定题型（可选）")
                            .font(.subheadline.bold())
                        FlowChipLayout(spacing: 8) {
                            ForEach(QuestionKind.allCases, id: \.self) { kind in
                                let active = selectedKinds.contains(kind)
                                Button {
                                    if active {
                                        selectedKinds.remove(kind)
                                    } else {
                                        selectedKinds.insert(kind)
                                    }
                                } label: {
                                    Text(Instructions.kindLabel(kind).zh)
                                        .font(.caption.weight(.medium))
                                        .foregroundStyle(active ? .white : Theme.inkSecondary)
                                        .padding(.horizontal, 11)
                                        .padding(.vertical, 7)
                                        .background(active ? Theme.primary : Theme.card)
                                        .clipShape(Capsule())
                                        .overlay(Capsule().stroke(active ? Theme.primary : Theme.border, lineWidth: 1))
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }

                    if !store.isGenerating {
                        Button {
                            let options = GenerateOptions(
                                difficulty: difficulty,
                                topic: topic,
                                focusKinds: Array(selectedKinds)
                            )
                            store.startBackgroundGeneration(options: options)
                        } label: {
                            Label(route.viaCloud ? "云端生成新文章" : "本地直连生成", systemImage: "sparkles")
                                .font(.headline)
                                .foregroundStyle(.white)
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 13)
                                .background(route.blockedReason != nil ? Theme.border : Theme.primary)
                                .clipShape(RoundedRectangle(cornerRadius: 12))
                        }
                        .buttonStyle(.plain)
                        .disabled(route.blockedReason != nil)
                    }
                }
                .padding(16)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(Theme.canvas)
            .navigationTitle("AI 出题")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("关闭") { dismiss() }
                }
            }
        }
    }

    private var generatingBanner: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                ProgressView()
                Text("正在生成中 · \(store.generateElapsedSec)s")
                    .font(.headline.monospacedDigit())
                    .foregroundStyle(Theme.primary)
                Spacer()
                Button("取消") {
                    store.cancelGeneration()
                }
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(Theme.danger)
            }
            Text("可先关闭此窗口继续刷题或背词，完成后将自动加入题库。")
                .font(.caption)
                .foregroundStyle(Theme.inkSecondary)
        }
        .cardStyle(padding: 14, background: Theme.primarySoft)
    }

    private func diffButton(title: String, value: Difficulty?) -> some View {
        let selected = difficulty == value
        return Button {
            difficulty = value
        } label: {
            Text(title)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(selected ? .white : Theme.ink)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 9)
                .background(selected ? Theme.primary : Theme.card)
                .clipShape(RoundedRectangle(cornerRadius: 10))
                .overlay(RoundedRectangle(cornerRadius: 10).stroke(selected ? Theme.primary : Theme.border, lineWidth: 1))
        }
        .buttonStyle(.plain)
    }
}
