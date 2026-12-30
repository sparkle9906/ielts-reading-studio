import Foundation

extension DocStore {
    private func startGenerateTimer() {
        timerTask?.cancel()
        timerTask = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(1))
                if Task.isCancelled { break }
                self?.generateElapsedSec += 1
            }
        }
    }

    private func stopGeneration(error: String? = nil, clearCloudJobId: Bool = true) {
        if clearCloudJobId { activeCloudJobId = nil }
        if let error { generateError = error }
        isGenerating = false
        timerTask?.cancel()
    }

    private func finishGeneratedPassage(_ passage: Passage, syncAfter: Bool) {
        doc.deletedPassages.removeValue(forKey: passage.id)
        if !doc.passages.contains(where: { $0.id == passage.id }) {
            doc.passages.insert(passage, at: 0)
        }
        lastGeneratedPassage = passage
        stopGeneration()
        showToast("AI 新题已加入题库")
        if syncAfter {
            Task { await syncWithCloud() }
        }
    }

    private func handleRemoteGenerateJob(_ remote: CloudGenerateJob) -> Bool {
        switch remote.status {
        case "done":
            if let passage = remote.passage {
                finishGeneratedPassage(passage, syncAfter: true)
            } else {
                stopGeneration()
            }
            return true
        case "error":
            stopGeneration(error: remote.error ?? "生成失败")
            return true
        case "cancelled":
            stopGeneration()
            return true
        default:
            return false
        }
    }

    private func runCloudPollLoop(jobId: String) async {
        activeCloudJobId = jobId
        var consecutiveFailures = 0

        while !Task.isCancelled {
            do {
                try await Task.sleep(for: .milliseconds(2500))
                try Task.checkCancellation()
                guard CloudSyncService.isReady(cloudConfig),
                      let remote = try await CloudSyncService.getGenerateJob(config: cloudConfig, jobId: jobId) else {
                    stopGeneration()
                    return
                }
                consecutiveFailures = 0
                if handleRemoteGenerateJob(remote) { return }
            } catch is CancellationError {
                stopGeneration(clearCloudJobId: false)
                return
            } catch {
                consecutiveFailures += 1
                if consecutiveFailures >= 5 {
                    stopGeneration(error: error.localizedDescription)
                    return
                }
            }
        }
    }

    func resumeCloudGenerateIfRunning() async {
        guard CloudSyncService.resolveAIRoute(config: cloudConfig, settings: doc.settings).viaCloud,
              !isGenerating else { return }
        guard let remote = try? await CloudSyncService.getGenerateJob(config: cloudConfig),
              remote.status == "running",
              !isGenerating,
              CloudSyncService.resolveAIRoute(config: cloudConfig, settings: doc.settings).viaCloud else {
            return
        }
        isGenerating = true
        generateError = nil
        lastGeneratedPassage = nil
        generateElapsedSec = max(0, Int((SRS.nowMs() - remote.createdAt) / 1000))
        activeCloudJobId = remote.id
        startGenerateTimer()

        generateTask?.cancel()
        let jobId = remote.id
        generateTask = Task { [weak self] in
            await self?.runCloudPollLoop(jobId: jobId)
        }
    }

    func startBackgroundGeneration(options: GenerateOptions) {
        guard !isGenerating else { return }

        let settingsSnapshot = doc.settings
        let cloudSnapshot = cloudConfig
        let route = CloudSyncService.resolveAIRoute(config: cloudSnapshot, settings: settingsSnapshot)
        if let blocked = route.blockedReason {
            generateError = blocked
            return
        }

        isGenerating = true
        generateElapsedSec = 0
        generateError = nil
        lastGeneratedPassage = nil
        startGenerateTimer()
        generateTask?.cancel()

        if route.viaCloud {
            generateTask = Task { [weak self] in
                guard let self else { return }
                do {
                    let remote = try await CloudSyncService.startGenerate(
                        config: cloudSnapshot,
                        options: options,
                        settingsOverride: settingsSnapshot
                    )
                    try Task.checkCancellation()
                    if self.handleRemoteGenerateJob(remote) { return }
                    self.generateElapsedSec = max(0, Int((SRS.nowMs() - remote.createdAt) / 1000))
                    await self.runCloudPollLoop(jobId: remote.id)
                } catch is CancellationError {
                    self.stopGeneration()
                } catch {
                    self.stopGeneration(error: error.localizedDescription)
                }
            }
            return
        }

        generateTask = Task { [weak self] in
            do {
                let passage = try await AIClient.generatePassage(settings: settingsSnapshot, options: options)
                try Task.checkCancellation()
                guard let self else { return }
                self.finishGeneratedPassage(passage, syncAfter: CloudSyncService.isReady(cloudSnapshot))
            } catch is CancellationError {
                self?.stopGeneration(clearCloudJobId: false)
            } catch {
                self?.stopGeneration(error: error.localizedDescription, clearCloudJobId: false)
            }
        }
    }

    func cancelGeneration() {
        let activeJobId = activeCloudJobId
        let cloudSnapshot = cloudConfig
        generateTask?.cancel()
        stopGeneration()
        if let activeJobId, CloudSyncService.isReady(cloudSnapshot) {
            Task {
                _ = try? await CloudSyncService.cancelGenerate(config: cloudSnapshot, jobId: activeJobId)
            }
        }
    }
}
