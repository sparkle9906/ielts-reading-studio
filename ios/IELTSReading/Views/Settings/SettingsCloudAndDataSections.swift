import SwiftUI
import UIKit

extension SettingsSheet {
    var cloudAndAutoGenerateSection: some View {
        @Bindable var bindStore = store
        return Section("云端与自动出题") {
            Toggle(isOn: Binding(
                get: { store.cloudConfig.enabled },
                set: { newVal in Task { await store.setCloudSyncEnabled(newVal) } }
            )) {
                HStack(spacing: 8) {
                    Text("云端同步")
                    if store.cloudConfig.enabled && !store.cloudSyncStatus.isEmpty {
                        Text(store.cloudSyncStatus)
                            .font(.caption)
                            .foregroundStyle(store.cloudSyncIsError ? Theme.danger : Theme.inkMuted)
                    }
                }
            }

            if !store.cloudConfig.enabled {
                Button(showCloudConfig ? "收起服务器配置" : "配置服务器") {
                    showCloudConfig.toggle()
                }
                .font(.subheadline)
            }

            if store.cloudConfig.enabled || showCloudConfig {
                TextField("服务器地址", text: $draftCloudEndpoint)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .keyboardType(.URL)
                    .focused($focusedField, equals: .cloudEndpoint)
                    .onSubmit {
                        focusedField = nil
                        commitDrafts()
                    }

                SecureField("SYNC_TOKEN", text: $draftCloudToken)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .focused($focusedField, equals: .cloudToken)
                    .onSubmit {
                        focusedField = nil
                        commitDrafts()
                    }

                HStack(spacing: 12) {
                    Button {
                        runCloudTest()
                    } label: {
                        if isTestingCloud { ProgressView().controlSize(.small) }
                        else { Text("测试云端") }
                    }
                    .buttonStyle(.bordered)
                    .disabled(isTestingCloud)

                    if store.cloudConfig.enabled {
                        Button {
                            focusedField = nil
                            commitDrafts()
                            Task { await store.syncWithCloud() }
                        } label: {
                            if store.isCloudSyncing { ProgressView().controlSize(.small) }
                            else { Text("立即同步") }
                        }
                        .buttonStyle(.borderedProminent)
                        .disabled(store.isCloudSyncing)
                    }

                    Spacer()

                    if let cloudTestResult {
                        Text(cloudTestResult)
                            .font(.caption)
                            .foregroundStyle(cloudTestSuccess ? Theme.success : Theme.danger)
                            .lineLimit(1)
                    }
                }
            }

            Toggle("每日自动出题", isOn: $bindStore.doc.settings.bot.enabled)

            if store.doc.settings.bot.enabled {
                DatePicker("生成时间", selection: botTimeBinding, displayedComponents: .hourAndMinute)
            }
        }
    }

    var readingPreferencesSection: some View {
        @Bindable var bindStore = store
        return Section("阅读偏好") {
            VStack(alignment: .leading, spacing: 8) {
                Text("字号").font(.subheadline)
                Picker("字号", selection: $bindStore.doc.settings.fontSize) {
                    ForEach(FontSizePreference.allCases, id: \.self) { size in
                        Text(size.label).tag(size)
                    }
                }
                .pickerStyle(.segmented)
            }
            .padding(.vertical, 2)

            VStack(alignment: .leading, spacing: 8) {
                Text("发音").font(.subheadline)
                Picker("发音", selection: $bindStore.doc.settings.accent) {
                    ForEach(Accent.allCases, id: \.self) { acc in
                        Text(acc.fullLabel).tag(acc)
                    }
                }
                .pickerStyle(.segmented)
            }
            .padding(.vertical, 2)

            Toggle("做题计时器", isOn: $bindStore.doc.settings.showTimer)
        }
    }

    var dataBackupSection: some View {
        Section("数据") {
            Menu {
                Button { importFromClipboard() } label: {
                    Label("从剪贴板导入", systemImage: "clipboard")
                }
                Button { showFileImporter = true } label: {
                    Label("从文件导入 (.json)", systemImage: "folder")
                }
                Button {
                    pasteText = ""
                    showPasteSheet = true
                } label: {
                    Label("粘贴 JSON", systemImage: "doc.on.clipboard")
                }
            } label: {
                HStack {
                    Label("导入数据", systemImage: "square.and.arrow.down")
                    Spacer()
                    Image(systemName: "chevron.right")
                        .font(.caption)
                        .foregroundStyle(Theme.inkMuted)
                }
            }

            Menu {
                Button { copyBackupToClipboard() } label: {
                    Label("复制 JSON", systemImage: "doc.on.doc")
                }
                if let exportURL = exportFileURL {
                    ShareLink(item: exportURL) {
                        Label("分享文件 (.json)", systemImage: "square.and.arrow.up")
                    }
                } else {
                    Button { prepareExportFile() } label: {
                        Label("生成备份文件", systemImage: "doc.badge.arrow.up")
                    }
                }
            } label: {
                HStack {
                    Label("导出备份", systemImage: "square.and.arrow.up")
                    Spacer()
                    Image(systemName: "chevron.right")
                        .font(.caption)
                        .foregroundStyle(Theme.inkMuted)
                }
            }

            Button(role: .destructive) {
                showResetConfirm = true
            } label: {
                Label("清空全部数据", systemImage: "trash")
            }
        }
    }

    @ViewBuilder
    var resetConfirmButtons: some View {
        if store.cloudConfig.enabled {
            Button("仅清空本地（并关闭同步）", role: .destructive) {
                Task {
                    await store.resetAllData(clearCloud: false)
                    prepareExportFile()
                }
            }
            Button("同时清空本地与云端", role: .destructive) {
                Task {
                    await store.resetAllData(clearCloud: true)
                    prepareExportFile()
                }
            }
        } else {
            Button("确认清空", role: .destructive) {
                Task {
                    await store.resetAllData(clearCloud: false)
                    prepareExportFile()
                }
            }
        }
        Button("取消", role: .cancel) {}
    }

    func consumePendingIncomingData() {
        guard let data = router.pendingImportData else { return }
        let filename = router.pendingImportFilename ?? "外部备份文件"
        router.pendingImportData = nil
        router.pendingImportFilename = nil
        loadImportPreview(data: data, name: filename)
    }

    func handleFileImportResult(_ result: Result<[URL], Error>) {
        switch result {
        case .success(let urls):
            guard let url = urls.first else { return }
            let accessing = url.startAccessingSecurityScopedResource()
            defer { if accessing { url.stopAccessingSecurityScopedResource() } }
            do {
                loadImportPreview(data: try Data(contentsOf: url), name: url.lastPathComponent)
            } catch {
                importError = "读取文件失败：\(error.localizedDescription)"
            }
        case .failure(let error):
            importError = "打开文件失败：\(error.localizedDescription)"
        }
    }

    func loadImportPreview(data: Data, name: String) {
        do {
            let (parsed, summary) = try store.previewImport(data: data)
            previewDoc = parsed
            previewSummary = summary
            previewSourceName = name
        } catch {
            importError = error.localizedDescription
        }
    }

    func importFromClipboard() {
        guard let text = UIPasteboard.general.string,
              !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              let data = text.data(using: .utf8) else {
            importError = "剪贴板中没有可用 JSON 文本。"
            return
        }
        loadImportPreview(data: data, name: "剪贴板")
    }

    func copyBackupToClipboard() {
        guard let data = store.exportJSONData(),
              let text = String(data: data, encoding: .utf8) else {
            return
        }
        UIPasteboard.general.string = text
        store.showToast("已复制 JSON")
    }

    func prepareExportFile() {
        guard let data = store.exportJSONData() else { return }
        let url = FileManager.default.temporaryDirectory
            .appendingPathComponent("ielts-reading-backup-\(AIClient.todayDateString()).json")
        try? data.write(to: url, options: [.atomic])
        exportFileURL = url
    }

    func runCloudTest() {
        focusedField = nil
        commitDrafts()
        isTestingCloud = true
        cloudTestResult = nil
        let endpoint = store.cloudConfig.endpoint
        let token = store.cloudConfig.token
        Task {
            do {
                let reply = try await CloudSyncService.testConnection(endpoint: endpoint, token: token)
                cloudTestResult = reply
                cloudTestSuccess = true
            } catch {
                cloudTestResult = error.localizedDescription
                cloudTestSuccess = false
            }
            isTestingCloud = false
        }
    }
}

struct PasteJsonSheet: View {
    @Binding var text: String
    let onSubmit: (Data) -> Void
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            VStack(spacing: 12) {
                TextEditor(text: $text)
                    .font(.system(.caption, design: .monospaced))
                    .padding(8)
                    .background(Theme.surfaceMuted)
                    .clipShape(RoundedRectangle(cornerRadius: 10))
                    .overlay(RoundedRectangle(cornerRadius: 10).stroke(Theme.border, lineWidth: 1))
                Button {
                    if let data = text.data(using: .utf8) {
                        onSubmit(data)
                    }
                } label: {
                    Text("解析并预览")
                        .font(.headline)
                        .foregroundStyle(.white)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 12)
                        .background(Theme.primary)
                        .clipShape(RoundedRectangle(cornerRadius: 12))
                }
                .disabled(text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
            .padding(16)
            .navigationTitle("粘贴 JSON")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("取消") { dismiss() }
                }
            }
        }
    }
}

struct ImportPreviewConfirmSheet: View {
    let sourceName: String
    let summary: DocImportSummary
    @Binding var importMode: DocImportMode
    let onConfirm: () -> Void
    let onCancel: () -> Void

    var body: some View {
        NavigationStack {
            Form {
                Section("识别到的备份（\(sourceName)）") {
                    LabeledContent("包含进度的文章", value: "\(summary.passageWithProgressCount) 篇")
                    LabeledContent("作答轮次", value: "\(summary.totalAttemptsCount) 次")
                    LabeledContent("进行中草稿", value: "\(summary.activeCount) 篇")
                    LabeledContent("文章数", value: "\(summary.passagesCount) 篇")
                    LabeledContent("荧光笔标注", value: "\(summary.highlightCount) 条")
                    LabeledContent("词汇记忆", value: "\(summary.vocabStateCount) 词")
                }

                Section("导入方式") {
                    Picker("模式", selection: $importMode) {
                        ForEach(DocImportMode.allCases, id: \.self) { m in
                            Text(m.title).tag(m)
                        }
                    }
                    .pickerStyle(.inline)
                }

                Section {
                    Button(action: onConfirm) {
                        Text("确认导入")
                            .font(.headline)
                            .frame(maxWidth: .infinity, alignment: .center)
                    }
                }
            }
            .navigationTitle("导入数据")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("取消", action: onCancel)
                }
            }
        }
        .presentationDetents([.medium, .large])
    }
}
