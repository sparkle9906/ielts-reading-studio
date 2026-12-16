import SwiftUI
import UIKit
import UniformTypeIdentifiers

struct SettingsSheet: View {
    @Environment(DocStore.self) private var store
    @Environment(AppRouter.self) private var router
    @Environment(\.dismiss) private var dismiss

    @State private var showFileImporter = false
    @State private var showPasteSheet = false
    @State private var pasteText = ""

    @State private var previewDoc: Doc? = nil
    @State private var previewSummary: DocImportSummary? = nil
    @State private var previewSourceName: String = ""
    @State private var importMode: DocImportMode = .merge
    @State private var importError: String? = nil

    @State private var exportFileURL: URL? = nil
    @State private var showResetConfirm = false

    private enum SettingsField: Hashable {
        case cloudEndpoint
        case cloudToken
        case apiBase
        case model
        case apiKey
    }

    @FocusState private var focusedField: SettingsField?

    private var selectedProvider: AIProvider { store.doc.settings.activeAIProvider }
    @State private var manualModelInput = false
    @State private var showCloudConfig = false

    @State private var draftCloudEndpoint = ""
    @State private var draftCloudToken = ""
    @State private var draftApiBase = ""
    @State private var draftModel = ""
    @State private var draftApiKey = ""

    @State private var isTestingAPI = false
    @State private var testElapsedSec = 0
    @State private var apiTestResult: String? = nil
    @State private var apiTestSuccess = false
    @State private var showApiKey = false

    @State private var fetchedModels: [String] = []
    @State private var modelFetchTask: Task<Void, Never>?
    @State private var modelFetchSettings: Settings?
    @State private var modelFetchCloud: CloudSyncConfig?
    @State private var isFetchingModels = false
    @State private var modelsFetchStatus: String? = nil
    @State private var modelsFetchSuccess = false

    @State private var isTestingCloud = false
    @State private var cloudTestResult: String? = nil
    @State private var cloudTestSuccess = false

    private var botTimeBinding: Binding<Date> {
        Binding(
            get: {
                let parts = store.doc.settings.bot.pushTime.split(separator: ":")
                let h = parts.count == 2 ? (Int(parts[0]) ?? 9) : 9
                let m = parts.count == 2 ? (Int(parts[1]) ?? 0) : 0
                return Calendar.current.date(bySettingHour: h, minute: m, second: 0, of: Date()) ?? Date()
            },
            set: { newDate in
                let comps = Calendar.current.dateComponents([.hour, .minute], from: newDate)
                let h = comps.hour ?? 9
                let m = comps.minute ?? 0
                store.doc.settings.bot.pushTime = String(format: "%02d:%02d", h, m)
            }
        )
    }

    private var providerBinding: Binding<AIProvider> {
        Binding(
            get: { selectedProvider },
            set: { switchProvider($0) }
        )
    }

    private var canSelectModel: Bool {
        !fetchedModels.isEmpty || !selectedProvider.recommendedModels.isEmpty
    }

    private func aiProfileBinding<Value>(_ field: WritableKeyPath<AIProviderProfile, Value>) -> Binding<Value> {
        Binding(
            get: { store.doc.settings.aiProfile[keyPath: field] },
            set: { value in
                focusedField = nil
                commitDrafts()
                var settings = store.doc.settings
                var profile = settings.aiProfile
                profile[keyPath: field] = value
                settings.saveAIProfile(profile)
                store.doc.settings = settings
            }
        )
    }

    var body: some View {
        @Bindable var bindStore = store
        NavigationStack {
            Form {
                // 1. AI 接口
                Section("AI 接口") {
                    Picker("服务商", selection: providerBinding) {
                        ForEach(AIProvider.allCases, id: \.self) { provider in
                            Text(provider.label).tag(provider)
                        }
                    }
                    .pickerStyle(.segmented)

                    if selectedProvider == .custom {
                        TextField("Base URL", text: $draftApiBase)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .keyboardType(.URL)
                            .focused($focusedField, equals: .apiBase)
                            .onSubmit {
                                focusedField = nil
                                commitDrafts()
                            }

                        Picker("协议", selection: aiProfileBinding(\.apiMode)) {
                            ForEach(ApiMode.allCases, id: \.self) { m in
                                Text(m.label).tag(m)
                            }
                        }
                        .pickerStyle(.segmented)
                    }

                    HStack {
                        Group {
                            if showApiKey {
                                TextField("API Key", text: $draftApiKey)
                            } else {
                                SecureField("API Key", text: $draftApiKey)
                            }
                        }
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .focused($focusedField, equals: .apiKey)
                        .onSubmit {
                            focusedField = nil
                            commitDrafts()
                        }

                        Button {
                            showApiKey.toggle()
                        } label: {
                            Image(systemName: showApiKey ? "eye.slash" : "eye")
                                .foregroundStyle(Theme.inkMuted)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(showApiKey ? "隐藏 API Key" : "显示 API Key")
                    }

                    HStack(spacing: 10) {
                        if !canSelectModel || manualModelInput {
                            TextField("模型名称", text: $draftModel)
                                .textInputAutocapitalization(.never)
                                .autocorrectionDisabled()
                                .focused($focusedField, equals: .model)
                                .onSubmit {
                                    focusedField = nil
                                    commitDrafts()
                                }
                        } else {
                            Menu {
                                if !fetchedModels.isEmpty {
                                    Section("接口可用") {
                                        ForEach(fetchedModels, id: \.self) { m in
                                            Button(m) { selectModel(m) }
                                        }
                                    }
                                }
                                if !selectedProvider.recommendedModels.isEmpty {
                                    Section(selectedProvider.label) {
                                        ForEach(selectedProvider.recommendedModels, id: \.self) { m in
                                            Button(m) { selectModel(m) }
                                        }
                                    }
                                }
                            } label: {
                                HStack(spacing: 6) {
                                    Text("模型")
                                        .foregroundStyle(Theme.ink)
                                    Spacer()
                                    Text(draftModel.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "选择模型" : draftModel)
                                        .foregroundStyle(Theme.inkSecondary)
                                        .lineLimit(1)
                                    Image(systemName: "chevron.up.chevron.down")
                                        .font(.caption2)
                                        .foregroundStyle(Theme.inkMuted)
                                }
                            }
                            .accessibilityIdentifier("ai-model-menu")
                        }

                        if canSelectModel {
                            Button(manualModelInput ? "列表" : "手填") {
                                manualModelInput.toggle()
                            }
                            .font(.caption.weight(.medium))
                            .foregroundStyle(Theme.primary)
                            .buttonStyle(.borderless)
                        }

                        Button {
                            fetchModelsFromEndpoint()
                        } label: {
                            if isFetchingModels {
                                ProgressView().controlSize(.small)
                            } else {
                                Text("拉取")
                                    .font(.caption.weight(.semibold))
                            }
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                        .disabled(isFetchingModels)
                    }

                    if let modelsFetchStatus {
                        Text(modelsFetchStatus)
                            .font(.caption)
                            .foregroundStyle(modelsFetchSuccess ? Theme.success : Theme.danger)
                    }

                    VStack(alignment: .leading, spacing: 8) {
                        Text("思考等级")
                            .font(.subheadline)
                            .foregroundStyle(Theme.ink)
                        Picker("思考等级", selection: aiProfileBinding(\.reasoningEffort)) {
                            ForEach(ReasoningEffort.allCases, id: \.self) { e in
                                Text(e.label).tag(e)
                            }
                        }
                        .pickerStyle(.segmented)
                    }
                    .padding(.vertical, 2)

                    HStack {
                        Button {
                            runConnectionTest()
                        } label: {
                            HStack(spacing: 6) {
                                if isTestingAPI {
                                    ProgressView().controlSize(.small)
                                    Text("测试中 (\(testElapsedSec)s)")
                                } else {
                                    Text("测试连接")
                                }
                            }
                        }
                        .disabled(isTestingAPI)

                        Spacer()

                        if let apiTestResult {
                            Text(apiTestResult)
                                .font(.caption)
                                .foregroundStyle(apiTestSuccess ? Theme.success : Theme.danger)
                                .lineLimit(2)
                                .multilineTextAlignment(.trailing)
                        }
                    }
                }

                // 2. 云端同步与定时生成
                Section("云端与自动出题") {
                    Toggle(isOn: Binding(
                        get: { store.cloudConfig.enabled },
                        set: { newVal in
                            Task { await store.setCloudSyncEnabled(newVal) }
                        }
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
                                if isTestingCloud {
                                    ProgressView().controlSize(.small)
                                } else {
                                    Text("测试云端")
                                }
                            }
                            .buttonStyle(.bordered)
                            .disabled(isTestingCloud)

                            if store.cloudConfig.enabled {
                                Button {
                                    focusedField = nil
                                    commitDrafts()
                                    Task { await store.syncWithCloud() }
                                } label: {
                                    if store.isCloudSyncing {
                                        ProgressView().controlSize(.small)
                                    } else {
                                        Text("立即同步")
                                    }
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

                // 3. 阅读偏好
                Section("阅读偏好") {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("字号")
                            .font(.subheadline)
                        Picker("字号", selection: $bindStore.doc.settings.fontSize) {
                            ForEach(FontSizePreference.allCases, id: \.self) { size in
                                Text(size.label).tag(size)
                            }
                        }
                        .pickerStyle(.segmented)
                    }
                    .padding(.vertical, 2)

                    VStack(alignment: .leading, spacing: 8) {
                        Text("发音")
                            .font(.subheadline)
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

                // 4. 数据
                Section("数据") {
                    Menu {
                        Button {
                            importFromClipboard()
                        } label: {
                            Label("从剪贴板导入", systemImage: "clipboard")
                        }
                        Button {
                            showFileImporter = true
                        } label: {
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
                        Button {
                            copyBackupToClipboard()
                        } label: {
                            Label("复制 JSON", systemImage: "doc.on.doc")
                        }
                        if let exportURL = exportFileURL {
                            ShareLink(item: exportURL) {
                                Label("分享文件 (.json)", systemImage: "square.and.arrow.up")
                            }
                        } else {
                            Button {
                                prepareExportFile()
                            } label: {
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
            .navigationTitle("设置")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("完成") {
                        focusedField = nil
                        commitDrafts()
                        dismiss()
                    }
                }
                ToolbarItemGroup(placement: .keyboard) {
                    Spacer()
                    Button("收起") {
                        focusedField = nil
                    }
                    .fontWeight(.semibold)
                }
            }
            .onAppear {
                syncDraftsFromStore()
                prepareExportFile()
                consumePendingIncomingData()
            }
            .onDisappear {
                commitDrafts()
                resetModelFetch()
            }
            .onChange(of: focusedField) { _, _ in
                commitDrafts()
            }
            .onChange(of: store.doc.settings) { previous, current in
                if previous.activeAIProvider != current.activeAIProvider
                    || previous.apiBase != current.apiBase || previous.apiKey != current.apiKey {
                    if !matchesModelFetch(current, cloud: store.cloudConfig) { resetModelFetch() }
                    apiTestResult = nil
                }
                if focusedField == nil || previous.activeAIProvider != current.activeAIProvider {
                    syncDraftsFromStore()
                }
            }
            .onChange(of: store.cloudConfig) { previous, current in
                guard !sameAICloudRoute(previous, current) else { return }
                if !matchesModelFetch(store.doc.settings, cloud: current) { resetModelFetch() }
                if focusedField == nil {
                    syncDraftsFromStore()
                }
            }
            .onChange(of: router.pendingImportData) { _, _ in
                consumePendingIncomingData()
            }
            .fileImporter(
                isPresented: $showFileImporter,
                allowedContentTypes: [.json],
                allowsMultipleSelection: false
            ) { result in
                switch result {
                case .success(let urls):
                    guard let url = urls.first else { return }
                    let accessing = url.startAccessingSecurityScopedResource()
                    defer { if accessing { url.stopAccessingSecurityScopedResource() } }
                    do {
                        let data = try Data(contentsOf: url)
                        loadImportPreview(data: data, name: url.lastPathComponent)
                    } catch {
                        importError = "读取文件失败：\(error.localizedDescription)"
                    }
                case .failure(let error):
                    importError = "打开文件失败：\(error.localizedDescription)"
                }
            }
            .sheet(isPresented: $showPasteSheet) {
                NavigationStack {
                    VStack(spacing: 12) {
                        TextEditor(text: $pasteText)
                            .font(.system(.caption, design: .monospaced))
                            .padding(8)
                            .background(Theme.surfaceMuted)
                            .clipShape(RoundedRectangle(cornerRadius: 10))
                            .overlay(RoundedRectangle(cornerRadius: 10).stroke(Theme.border, lineWidth: 1))
                        Button {
                            if let data = pasteText.data(using: .utf8) {
                                showPasteSheet = false
                                loadImportPreview(data: data, name: "粘贴文本")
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
                        .disabled(pasteText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                    .padding(16)
                    .navigationTitle("粘贴 JSON")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        ToolbarItem(placement: .topBarTrailing) {
                            Button("取消") { showPasteSheet = false }
                        }
                    }
                }
            }
            .sheet(isPresented: Binding(
                get: { previewDoc != nil && previewSummary != nil },
                set: { if !$0 { previewDoc = nil; previewSummary = nil } }
            )) {
                if let incoming = previewDoc, let summary = previewSummary {
                    importPreviewConfirmSheet(incoming: incoming, summary: summary)
                }
            }
            .alert("导入失败", isPresented: Binding(
                get: { importError != nil },
                set: { if !$0 { importError = nil } }
            )) {
                Button("好", role: .cancel) {}
            } message: {
                Text(importError ?? "")
            }
            .confirmationDialog(
                "清空全部数据并初始化？",
                isPresented: $showResetConfirm,
                titleVisibility: .visible
            ) {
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
        }
    }

    private func switchProvider(_ next: AIProvider) {
        guard next != selectedProvider else { return }
        focusedField = nil
        commitDrafts()
        resetModelFetch()
        apiTestResult = nil
        manualModelInput = false
        showApiKey = false
        var settings = store.doc.settings
        settings.switchAIProvider(to: next)
        store.doc.settings = settings
        syncDraftsFromStore()
    }

    private func resetModelFetch() {
        modelFetchTask?.cancel()
        modelFetchTask = nil
        modelFetchSettings = nil
        modelFetchCloud = nil
        isFetchingModels = false
        modelsFetchStatus = nil
        fetchedModels = []
    }

    private func consumePendingIncomingData() {
        guard let data = router.pendingImportData else { return }
        let filename = router.pendingImportFilename ?? "外部备份文件"
        router.pendingImportData = nil
        router.pendingImportFilename = nil
        loadImportPreview(data: data, name: filename)
    }

    private func loadImportPreview(data: Data, name: String) {
        do {
            let (parsed, summary) = try store.previewImport(data: data)
            previewDoc = parsed
            previewSummary = summary
            previewSourceName = name
        } catch {
            importError = error.localizedDescription
        }
    }

    private func importPreviewConfirmSheet(incoming: Doc, summary: DocImportSummary) -> some View {
        NavigationStack {
            Form {
                Section("识别到的备份（\(previewSourceName)）") {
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
                    Button {
                        store.applyImport(incoming, mode: importMode)
                        prepareExportFile()
                        previewDoc = nil
                        previewSummary = nil
                    } label: {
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
                    Button("取消") {
                        previewDoc = nil
                        previewSummary = nil
                    }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }

    private func importFromClipboard() {
        guard let text = UIPasteboard.general.string,
              !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              let data = text.data(using: .utf8) else {
            importError = "剪贴板中没有可用 JSON 文本。"
            return
        }
        loadImportPreview(data: data, name: "剪贴板")
    }

    private func copyBackupToClipboard() {
        guard let data = store.exportJSONData(),
              let text = String(data: data, encoding: .utf8) else {
            return
        }
        UIPasteboard.general.string = text
        store.showToast("已复制 JSON")
    }

    private func prepareExportFile() {
        guard let data = store.exportJSONData() else { return }
        let url = FileManager.default.temporaryDirectory
            .appendingPathComponent("ielts-reading-backup-\(AIClient.todayDateString()).json")
        try? data.write(to: url, options: [.atomic])
        exportFileURL = url
    }

    private func syncDraftsFromStore() {
        draftCloudEndpoint = store.cloudConfig.endpoint
        draftCloudToken = store.cloudConfig.token
        draftApiBase = store.doc.settings.apiBase
        draftModel = store.doc.settings.model
        draftApiKey = store.doc.settings.apiKey
    }

    private func commitDrafts() {
        let nextEndpoint = draftCloudEndpoint.trimmingCharacters(in: .whitespacesAndNewlines)
        let nextToken = draftCloudToken.trimmingCharacters(in: .whitespacesAndNewlines)
        if store.cloudConfig.endpoint != nextEndpoint || store.cloudConfig.token != nextToken {
            var cfg = store.cloudConfig
            cfg.endpoint = nextEndpoint
            cfg.token = nextToken
            store.cloudConfig = cfg
        }

        let nextBase = draftApiBase.trimmingCharacters(in: .whitespacesAndNewlines)
        let nextModel = draftModel.trimmingCharacters(in: .whitespacesAndNewlines)
        let rawKeyTrimmed = draftApiKey.trimmingCharacters(in: .whitespacesAndNewlines)
        let nextKey = AIClient.sanitizeApiKey(draftApiKey)
        if nextKey != rawKeyTrimmed && !nextKey.isEmpty {
            draftApiKey = nextKey
            store.showToast("已提取 API Key")
        }
        if store.doc.settings.apiBase != nextBase
            || store.doc.settings.model != nextModel
            || store.doc.settings.apiKey != nextKey {
            var updated = store.doc.settings
            var profile = updated.aiProfile
            profile.apiBase = nextBase
            profile.model = nextModel
            profile.apiKey = nextKey
            updated.saveAIProfile(profile)
            store.doc.settings = updated
        }
    }

    private func runCloudTest() {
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

    private func selectModel(_ model: String) {
        focusedField = nil
        draftModel = model
        commitDrafts()
    }

    private func sameAICloudRoute(_ first: CloudSyncConfig, _ second: CloudSyncConfig) -> Bool {
        first.enabled == second.enabled && first.endpoint == second.endpoint && first.token == second.token
    }

    private func matchesModelFetch(_ settings: Settings, cloud: CloudSyncConfig) -> Bool {
        guard let snapshot = modelFetchSettings, let route = modelFetchCloud else { return false }
        return sameAICloudRoute(route, cloud) && snapshot.activeAIProvider == settings.activeAIProvider
            && snapshot.apiBase == settings.apiBase && snapshot.apiKey == settings.apiKey
    }

    private func fetchModelsFromEndpoint() {
        focusedField = nil
        commitDrafts()
        modelFetchTask?.cancel()
        isFetchingModels = true
        modelsFetchStatus = nil
        let snapshot = store.doc.settings
        let cloudSnapshot = store.cloudConfig
        modelFetchSettings = snapshot
        modelFetchCloud = cloudSnapshot
        let viaCloud = CloudSyncService.isReady(cloudSnapshot)
        modelFetchTask = Task {
            do {
                let list = viaCloud
                    ? try await CloudSyncService.fetchModels(config: cloudSnapshot, settingsOverride: snapshot)
                    : try await AIClient.fetchAvailableModels(settings: snapshot)
                guard !Task.isCancelled, matchesModelFetch(store.doc.settings, cloud: store.cloudConfig) else { return }
                fetchedModels = list
                modelsFetchSuccess = !list.isEmpty
                modelsFetchStatus = list.isEmpty ? "无可用对话模型" : "\(list.count) 个可用模型（\(viaCloud ? "云端" : "直连")）"
                if !list.isEmpty {
                    manualModelInput = false
                    if draftModel.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                        selectModel(list[0])
                    }
                }
            } catch {
                guard !Task.isCancelled, matchesModelFetch(store.doc.settings, cloud: store.cloudConfig) else { return }
                modelsFetchStatus = error.localizedDescription
                modelsFetchSuccess = false
            }
            isFetchingModels = false
        }
    }

    private func runConnectionTest() {
        focusedField = nil
        commitDrafts()
        isTestingAPI = true
        testElapsedSec = 0
        apiTestResult = nil
        apiTestSuccess = false
        let snapshot = store.doc.settings
        let cloudSnapshot = store.cloudConfig
        let viaCloud = CloudSyncService.isReady(cloudSnapshot)
        let ticker = Task { @MainActor in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(1))
                if Task.isCancelled { break }
                testElapsedSec += 1
            }
        }
        Task {
            defer {
                ticker.cancel()
                isTestingAPI = false
            }
            do {
                let reply = viaCloud
                    ? try await CloudSyncService.testAI(config: cloudSnapshot, settingsOverride: snapshot)
                    : try await AIClient.testConnection(settings: snapshot)
                guard snapshot.activeAIProvider == selectedProvider else { return }
                apiTestResult = "\(viaCloud ? "云端" : "直连")正常 (\(testElapsedSec)s)：\(reply)"
                apiTestSuccess = true
            } catch {
                guard snapshot.activeAIProvider == selectedProvider else { return }
                apiTestResult = "\(viaCloud ? "云端" : "直连")失败 (\(testElapsedSec)s)：\(error.localizedDescription)"
                apiTestSuccess = false
            }
        }
    }
}
