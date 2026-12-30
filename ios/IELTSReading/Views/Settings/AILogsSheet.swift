import SwiftUI
import UIKit

struct AILogsSheet: View {
    private enum LogSource: String, CaseIterable, Identifiable {
        case local
        case cloud

        var id: String { rawValue }
        var label: String {
            switch self {
            case .local: return "本地直连"
            case .cloud: return "云端转发"
            }
        }
    }

    @Environment(DocStore.self) private var store
    @Environment(\.dismiss) private var dismiss

    @State private var source: LogSource = .local
    @State private var didInitSource = false
    @State private var entries: [AILogEntry] = []
    @State private var isLoading = false
    @State private var errorMessage: String? = nil
    @State private var copiedToast = false

    private static let isoWithFrac: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()
    private static let isoNoFrac = ISO8601DateFormatter()
    private static let timeFormatter: DateFormatter = {
        let f = DateFormatter()
        f.dateFormat = "HH:mm:ss"
        return f
    }()

    var body: some View {
        NavigationStack {
            VStack(spacing: 12) {
                Picker("日志来源", selection: $source) {
                    ForEach(LogSource.allCases) { item in
                        Text(item.label).tag(item)
                    }
                }
                .pickerStyle(.segmented)
                .padding(.horizontal, 16)

                HStack(spacing: 10) {
                    Button {
                        Task { await loadLogs() }
                    } label: {
                        Label(isLoading ? "加载中" : "刷新", systemImage: "arrow.clockwise")
                    }
                    .buttonStyle(.bordered)
                    .disabled(isLoading)

                    if source == .local {
                        Button {
                            AIClient.clearLogs()
                            entries = []
                        } label: {
                            Label("清空", systemImage: "trash")
                        }
                        .buttonStyle(.bordered)
                        .disabled(entries.isEmpty)
                    }

                    Spacer()

                    Button {
                        let text = entries
                            .map { "[\($0.ts)] [\($0.level.uppercased())] \($0.event) \($0.detailText)" }
                            .joined(separator: "\n")
                        UIPasteboard.general.string = text
                        copiedToast = true
                        Task {
                            try? await Task.sleep(for: .seconds(1.5))
                            copiedToast = false
                        }
                    } label: {
                        Label(copiedToast ? "已复制" : "复制全部", systemImage: copiedToast ? "checkmark" : "doc.on.doc")
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(entries.isEmpty)
                }
                .font(.caption.weight(.semibold))
                .padding(.horizontal, 16)

                if let errorMessage {
                    Text(errorMessage)
                        .font(.caption)
                        .foregroundStyle(Theme.danger)
                        .padding(10)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Theme.dangerSoft)
                        .clipShape(RoundedRectangle(cornerRadius: 8))
                        .padding(.horizontal, 16)
                }

                if entries.isEmpty && !isLoading {
                    VStack(spacing: 8) {
                        Spacer()
                        Text(source == .local ? "暂无本地 AI 请求日志" : "暂无云端 AI 请求日志")
                            .font(.subheadline)
                            .foregroundStyle(Theme.inkMuted)
                        Text("执行测试连接、拉取模型或 AI 出题后会在这里显示脱敏诊断轨迹。")
                            .font(.caption)
                            .foregroundStyle(Theme.inkMuted)
                            .multilineTextAlignment(.center)
                            .padding(.horizontal, 32)
                        Spacer()
                    }
                } else {
                    List(entries.reversed()) { entry in
                        VStack(alignment: .leading, spacing: 4) {
                            HStack(spacing: 6) {
                                Text(entry.isError ? "ERR" : "INF")
                                    .font(.system(size: 10, weight: .bold, design: .monospaced))
                                    .foregroundStyle(entry.isError ? Theme.danger : Theme.primary)
                                    .padding(.horizontal, 5)
                                    .padding(.vertical, 2)
                                    .background(entry.isError ? Theme.dangerSoft : Theme.primarySoft)
                                    .clipShape(RoundedRectangle(cornerRadius: 4))

                                Text(entry.event)
                                    .font(.system(.caption, design: .monospaced).weight(.semibold))
                                    .foregroundStyle(Theme.ink)
                                    .lineLimit(1)

                                Spacer()

                                Text(formatTime(entry.ts))
                                    .font(.system(.caption2, design: .monospaced))
                                    .foregroundStyle(Theme.inkMuted)
                            }

                            Text(entry.detailText)
                                .font(.system(.caption2, design: .monospaced))
                                .foregroundStyle(Theme.inkSecondary)
                                .textSelection(.enabled)
                        }
                        .padding(.vertical, 2)
                    }
                    .listStyle(.plain)
                }
            }
            .padding(.top, 8)
            .navigationTitle("AI 请求日志")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("关闭") { dismiss() }
                }
            }
            .onAppear {
                if !didInitSource {
                    didInitSource = true
                    let route = CloudSyncService.resolveAIRoute(config: store.cloudConfig, settings: store.doc.settings)
                    source = route.viaCloud ? .cloud : .local
                }
                Task { await loadLogs() }
            }
            .onChange(of: source) { _, _ in
                Task { await loadLogs() }
            }
        }
    }

    private func loadLogs() async {
        errorMessage = nil
        if source == .local {
            entries = AIClient.getRecentLogs()
            return
        }
        guard CloudSyncService.isReady(store.cloudConfig) else {
            entries = []
            errorMessage = "请先启用云端同步并填写服务器地址与 SYNC_TOKEN"
            return
        }
        isLoading = true
        defer { isLoading = false }
        do {
            entries = try await CloudSyncService.fetchAILogs(config: store.cloudConfig)
        } catch {
            entries = []
            errorMessage = error.localizedDescription
        }
    }

    private func formatTime(_ ts: String) -> String {
        if let d = Self.isoWithFrac.date(from: ts) ?? Self.isoNoFrac.date(from: ts) {
            return Self.timeFormatter.string(from: d)
        }
        return ts
    }
}
