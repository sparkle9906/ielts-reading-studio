import SwiftUI
import UniformTypeIdentifiers

struct SettingsSheet: View {
    @Environment(DocStore.self) var store
    @Environment(AppRouter.self) var router
    @Environment(\.dismiss) var dismiss

    @State var showFileImporter = false
    @State var showPasteSheet = false
    @State var pasteText = ""

    @State var previewDoc: Doc? = nil
    @State var previewSummary: DocImportSummary? = nil
    @State var previewSourceName: String = ""
    @State var importMode: DocImportMode = .merge
    @State var importError: String? = nil

    @State var exportFileURL: URL? = nil
    @State var showResetConfirm = false

    enum SettingsField: Hashable {
        case cloudEndpoint
        case cloudToken
        case apiBase
        case model
        case apiKey
    }

    @FocusState var focusedField: SettingsField?

    var selectedProvider: AIProvider { store.doc.settings.activeAIProvider }
    @State var manualModelInput = false
    @State var showCloudConfig = false

    @State var draftCloudEndpoint = ""
    @State var draftCloudToken = ""
    @State var draftApiBase = ""
    @State var draftModel = ""
    @State var draftApiKey = ""

    @State var isTestingAPI = false
    @State var testElapsedSec = 0
    @State var apiTestResult: String? = nil
    @State var apiTestSuccess = false
    @State var showApiKey = false

    @State var fetchedModels: [String] = []
    @State var modelFetchTask: Task<Void, Never>?
    @State var modelFetchSettings: Settings?
    @State var modelFetchCloud: CloudSyncConfig?
    @State var isFetchingModels = false
    @State var modelsFetchStatus: String? = nil
    @State var modelsFetchSuccess = false

    @State var isTestingCloud = false
    @State var cloudTestResult: String? = nil
    @State var cloudTestSuccess = false
    @State var showAILogsSheet = false

    var currentAIRoute: ResolvedAIRoute {
        CloudSyncService.resolveAIRoute(config: store.cloudConfig, settings: store.doc.settings)
    }

    var botTimeBinding: Binding<Date> {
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

    var providerBinding: Binding<AIProvider> {
        Binding(get: { selectedProvider }, set: { switchProvider($0) })
    }

    var canSelectModel: Bool {
        !fetchedModels.isEmpty || !selectedProvider.recommendedModels.isEmpty
    }

    func aiProfileBinding<Value>(_ field: WritableKeyPath<AIProviderProfile, Value>) -> Binding<Value> {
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
        NavigationStack {
            Form {
                aiSection
                cloudAndAutoGenerateSection
                readingPreferencesSection
                dataBackupSection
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
                    Button("收起") { focusedField = nil }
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
            .onChange(of: focusedField) { _, _ in commitDrafts() }
            .onChange(of: store.doc.settings) { previous, current in
                if previous.activeAIProvider != current.activeAIProvider
                    || previous.apiBase != current.apiBase
                    || previous.apiKey != current.apiKey
                    || previous.aiRoute != current.aiRoute {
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
                if focusedField == nil { syncDraftsFromStore() }
            }
            .onChange(of: router.pendingImportData) { _, _ in
                consumePendingIncomingData()
            }
            .fileImporter(
                isPresented: $showFileImporter,
                allowedContentTypes: [.json],
                allowsMultipleSelection: false
            ) { result in
                handleFileImportResult(result)
            }
            .sheet(isPresented: $showPasteSheet) {
                PasteJsonSheet(text: $pasteText) { data in
                    showPasteSheet = false
                    loadImportPreview(data: data, name: "粘贴文本")
                }
            }
            .sheet(isPresented: $showAILogsSheet) {
                AILogsSheet()
            }
            .sheet(isPresented: Binding(
                get: { previewDoc != nil && previewSummary != nil },
                set: { if !$0 { previewDoc = nil; previewSummary = nil } }
            )) {
                if let incoming = previewDoc, let summary = previewSummary {
                    ImportPreviewConfirmSheet(
                        sourceName: previewSourceName,
                        summary: summary,
                        importMode: $importMode,
                        onConfirm: {
                            store.applyImport(incoming, mode: importMode)
                            prepareExportFile()
                            previewDoc = nil
                            previewSummary = nil
                        },
                        onCancel: {
                            previewDoc = nil
                            previewSummary = nil
                        }
                    )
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
                resetConfirmButtons
            }
        }
    }

    func switchProvider(_ next: AIProvider) {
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

    func syncDraftsFromStore() {
        draftCloudEndpoint = store.cloudConfig.endpoint
        draftCloudToken = store.cloudConfig.token
        draftApiBase = store.doc.settings.apiBase
        draftModel = store.doc.settings.model
        draftApiKey = store.doc.settings.apiKey
    }

    func commitDrafts() {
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
}
