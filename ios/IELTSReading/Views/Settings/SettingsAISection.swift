import SwiftUI

extension SettingsSheet {
    var aiSection: some View {
        @Bindable var bindStore = store
        return Section("AI 接口") {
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
                modelPickerOrInput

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
                        Text("拉取").font(.caption.weight(.semibold))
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

            VStack(alignment: .leading, spacing: 6) {
                Text("请求方式")
                    .font(.subheadline)
                    .foregroundStyle(Theme.ink)
                Picker("请求方式", selection: $bindStore.doc.settings.aiRoute) {
                    ForEach(AIRouteMode.allCases, id: \.self) { mode in
                        Text(mode.label).tag(mode)
                    }
                }
                .pickerStyle(.segmented)
                if let blocked = currentAIRoute.blockedReason {
                    Text(blocked)
                        .font(.caption)
                        .foregroundStyle(Theme.danger)
                } else {
                    Text(currentAIRoute.viaCloud ? "当前将通过云端服务器转发 AI 请求" : "当前由设备本地直连 AI 接口")
                        .font(.caption)
                        .foregroundStyle(Theme.inkMuted)
                }
            }
            .padding(.vertical, 2)

            Button {
                showAILogsSheet = true
            } label: {
                HStack {
                    Text("请求日志")
                    Spacer()
                    Text(currentAIRoute.viaCloud ? "云端 / 本地" : "本地直连")
                        .font(.caption)
                        .foregroundStyle(Theme.inkMuted)
                }
            }
        }
    }

    @ViewBuilder
    private var modelPickerOrInput: some View {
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
    }

    func resetModelFetch() {
        modelFetchTask?.cancel()
        modelFetchTask = nil
        modelFetchSettings = nil
        modelFetchCloud = nil
        isFetchingModels = false
        modelsFetchStatus = nil
        fetchedModels = []
    }

    func selectModel(_ model: String) {
        focusedField = nil
        draftModel = model
        commitDrafts()
    }

    func sameAICloudRoute(_ first: CloudSyncConfig, _ second: CloudSyncConfig) -> Bool {
        first.enabled == second.enabled && first.endpoint == second.endpoint && first.token == second.token
    }

    func matchesModelFetch(_ settings: Settings, cloud: CloudSyncConfig) -> Bool {
        guard let snapshot = modelFetchSettings, let route = modelFetchCloud else { return false }
        return sameAICloudRoute(route, cloud) && snapshot.activeAIProvider == settings.activeAIProvider
            && snapshot.apiBase == settings.apiBase && snapshot.apiKey == settings.apiKey
            && snapshot.aiRoute == settings.aiRoute
    }

    func fetchModelsFromEndpoint() {
        focusedField = nil
        commitDrafts()
        modelFetchTask?.cancel()
        modelsFetchStatus = nil
        let snapshot = store.doc.settings
        let cloudSnapshot = store.cloudConfig
        let route = CloudSyncService.resolveAIRoute(config: cloudSnapshot, settings: snapshot)
        if let blocked = route.blockedReason {
            isFetchingModels = false
            modelsFetchSuccess = false
            modelsFetchStatus = blocked
            return
        }
        isFetchingModels = true
        modelFetchSettings = snapshot
        modelFetchCloud = cloudSnapshot
        let viaCloud = route.viaCloud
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

    func runConnectionTest() {
        focusedField = nil
        commitDrafts()
        let snapshot = store.doc.settings
        let cloudSnapshot = store.cloudConfig
        let route = CloudSyncService.resolveAIRoute(config: cloudSnapshot, settings: snapshot)
        if let blocked = route.blockedReason {
            isTestingAPI = false
            apiTestResult = blocked
            apiTestSuccess = false
            return
        }
        isTestingAPI = true
        testElapsedSec = 0
        apiTestResult = nil
        apiTestSuccess = false
        let viaCloud = route.viaCloud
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
