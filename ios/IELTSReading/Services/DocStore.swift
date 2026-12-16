import Foundation
import Observation

@MainActor
@Observable
final class DocStore {
    private static let saveQueue = DispatchQueue(label: "com.brian.ieltsreading.docsave", qos: .utility)

    private let storageURL: URL?
    private var suppressDidSetSideEffects = false
    private var suppressNextAutoSync = false
    private var autoSyncTask: Task<Void, Never>?
    private var pendingSaveTask: Task<Void, Never>?
    private var localMutationVersion = 0
    private var pendingSyncAfterCurrent = false
    private var tickSaveCounter = 0

    var doc: Doc {
        didSet {
            guard !suppressDidSetSideEffects else { return }
            localMutationVersion += 1
            if doc.settings != oldValue.settings {
                suppressDidSetSideEffects = true
                doc.settingsUpdatedAt = SRS.nowMs()
                suppressDidSetSideEffects = false
            }
            scheduleSave()
            if suppressNextAutoSync {
                suppressNextAutoSync = false
            } else {
                scheduleAutoSyncIfNeeded()
            }
        }
    }

    // Cloud Sync state (local-only preference, never uploaded)
    var cloudConfig: CloudSyncConfig {
        didSet {
            cloudConfig.save()
        }
    }
    var isCloudSyncing = false
    var cloudSyncStatus: String = ""
    var cloudSyncIsError = false

    // Background AI generation state (survives sheet dismissal)
    var isGenerating = false
    var generateElapsedSec = 0
    var generateError: String?
    var lastGeneratedPassage: Passage?
    var toastMessage: String?

    private var generateTask: Task<Void, Never>?
    private var timerTask: Task<Void, Never>?
    private var activeCloudJobId: String?

    var allPassages: [Passage] {
        doc.passages
    }

    func passage(for id: String) -> Passage? {
        allPassages.first { $0.id == id }
    }

    init(storageURL: URL? = nil, cloudConfig: CloudSyncConfig? = nil) {
        let resolvedURL = storageURL ?? Self.defaultStorageURL()
        self.storageURL = resolvedURL
        self.cloudConfig = cloudConfig ?? CloudSyncConfig.load()

        if let data = try? Data(contentsOf: resolvedURL),
           let loaded = try? DocParser.parseDoc(from: data) {
            self.doc = loaded
        } else {
            self.doc = Doc.empty()
            self.flushSave()
        }
    }

    /// In-memory initializer for unit tests
    init(inMemoryDoc: Doc) {
        self.storageURL = nil
        self.cloudConfig = .default()
        self.doc = inMemoryDoc
    }

    // MARK: - Persistence

    private static func defaultStorageURL() -> URL {
        let fm = FileManager.default
        let appSupport = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? fm.urls(for: .documentDirectory, in: .userDomainMask).first!
        let dir = appSupport.appendingPathComponent("IELTSReading", isDirectory: true)
        try? fm.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent("ielts-reading.json")
    }

    private func scheduleSave() {
        pendingSaveTask?.cancel()
        guard let url = storageURL else { return }
        pendingSaveTask = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(300))
            if Task.isCancelled { return }
            guard let self else { return }
            let snapshot = self.doc
            Self.saveQueue.async {
                let encoder = JSONEncoder()
                if let data = try? encoder.encode(snapshot) {
                    try? data.write(to: url, options: [.atomic])
                }
            }
        }
    }

    func flushSave() {
        pendingSaveTask?.cancel()
        pendingSaveTask = nil
        guard let url = storageURL else { return }
        let snapshot = doc
        Self.saveQueue.sync {
            let encoder = JSONEncoder()
            if let data = try? encoder.encode(snapshot) {
                try? data.write(to: url, options: [.atomic])
            }
        }
    }

    private func replaceDocWithoutAutoSync(_ next: Doc) {
        suppressDidSetSideEffects = true
        doc = next
        suppressDidSetSideEffects = false
        flushSave()
    }

    // MARK: - Cloud Sync

    private func scheduleAutoSyncIfNeeded() {
        autoSyncTask?.cancel()
        guard cloudConfig.enabled else { return }
        autoSyncTask = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(1500))
            if Task.isCancelled { return }
            await self?.syncWithCloud()
        }
    }

    func setCloudSyncEnabled(_ enabled: Bool) async {
        cloudConfig.enabled = enabled
        if !enabled {
            autoSyncTask?.cancel()
            cloudSyncStatus = "已关闭云端同步"
            cloudSyncIsError = false
            return
        }
        await syncWithCloud()
    }

    func syncIfEnabled() async {
        guard cloudConfig.enabled else { return }
        await syncWithCloud()
    }

    func syncWithCloud() async {
        guard cloudConfig.enabled else { return }
        if isCloudSyncing {
            pendingSyncAfterCurrent = true
            return
        }
        isCloudSyncing = true
        cloudSyncIsError = false
        cloudSyncStatus = "正在同步…"

        let startVersion = localMutationVersion
        do {
            let res = try await CloudSyncService.sync(localDoc: doc, config: cloudConfig)
            if localMutationVersion == startVersion {
                replaceDocWithoutAutoSync(res.doc)
            } else {
                let reconciled = DocParser.merge(current: res.doc, incoming: doc)
                replaceDocWithoutAutoSync(reconciled)
                pendingSyncAfterCurrent = true
            }
            cloudConfig.lastRevision = res.revision
            cloudConfig.lastSyncedAt = res.syncedAt
            cloudSyncStatus = "已同步 (r\(res.revision))"
            cloudSyncIsError = false
        } catch {
            cloudSyncStatus = error.localizedDescription
            cloudSyncIsError = true
        }

        isCloudSyncing = false
        if pendingSyncAfterCurrent {
            pendingSyncAfterCurrent = false
            await syncWithCloud()
        }
    }

    // MARK: - Exam lifecycle

    func progress(for passageId: String) -> PassageProgress {
        doc.progress[passageId] ?? PassageProgress()
    }

    func startOrResumeExam(passageId: String) {
        var entry = progress(for: passageId)
        if entry.active == nil {
            entry.active = ActiveAttempt(
                answers: [:],
                flags: [],
                elapsedSec: 0,
                startedAt: ISO8601DateFormatter().string(from: Date())
            )
            doc.progress[passageId] = entry
        }
    }

    func setAnswer(passageId: String, questionNumber: Int, value: String, elapsedSec: Int? = nil) {
        var entry = progress(for: passageId)
        guard var active = entry.active else { return }
        if value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            active.answers.removeValue(forKey: questionNumber)
        } else {
            active.answers[questionNumber] = value
        }
        if let elapsedSec {
            active.elapsedSec = max(active.elapsedSec, elapsedSec)
        }
        entry.active = active
        doc.progress[passageId] = entry
    }

    func toggleFlag(passageId: String, questionNumber: Int, elapsedSec: Int? = nil) {
        var entry = progress(for: passageId)
        guard var active = entry.active else { return }
        if let idx = active.flags.firstIndex(of: questionNumber) {
            active.flags.remove(at: idx)
        } else {
            active.flags.append(questionNumber)
        }
        if let elapsedSec {
            active.elapsedSec = max(active.elapsedSec, elapsedSec)
        }
        entry.active = active
        doc.progress[passageId] = entry
    }

    func saveElapsed(passageId: String, elapsedSec: Int) {
        var entry = progress(for: passageId)
        guard var active = entry.active else { return }
        let clamped = max(0, elapsedSec)
        guard active.elapsedSec != clamped else { return }
        active.elapsedSec = clamped
        entry.active = active
        suppressDidSetSideEffects = true
        doc.progress[passageId] = entry
        suppressDidSetSideEffects = false
        scheduleSave()
    }

    func tickElapsed(passageId: String) {
        var entry = progress(for: passageId)
        guard var active = entry.active else { return }
        active.elapsedSec += 1
        entry.active = active
        suppressDidSetSideEffects = true
        doc.progress[passageId] = entry
        suppressDidSetSideEffects = false
        tickSaveCounter += 1
        if tickSaveCounter >= 15 {
            tickSaveCounter = 0
            scheduleSave()
        }
    }

    func abandonActiveAttempt(passageId: String) {
        var entry = progress(for: passageId)
        entry.active = nil
        entry.activeClearedAt = ISO8601DateFormatter().string(from: Date())
        if cloudConfig.enabled {
            suppressNextAutoSync = true
            autoSyncTask?.cancel()
        }
        doc.progress[passageId] = entry
        flushSave()
        if cloudConfig.enabled {
            Task { await syncWithCloud() }
        }
    }

    @discardableResult
    func submitExam(passage: Passage, elapsedSec: Int? = nil) -> AttemptRecord? {
        var entry = progress(for: passage.id)
        guard var active = entry.active else { return nil }
        if let elapsedSec {
            active.elapsedSec = max(active.elapsedSec, elapsedSec)
        }
        let graded = Grader.grade(passage: passage, answers: active.answers)
        let nowIso = ISO8601DateFormatter().string(from: Date())
        let record = AttemptRecord(
            id: "att-\(UUID().uuidString.prefix(8).lowercased())",
            completedAt: nowIso,
            answers: active.answers,
            elapsedSec: active.elapsedSec,
            correct: graded.correct,
            total: graded.total,
            errorTags: [:]
        )
        entry.active = nil
        entry.activeClearedAt = nowIso
        entry.attempts.append(record)
        if cloudConfig.enabled {
            suppressNextAutoSync = true
            autoSyncTask?.cancel()
        }
        doc.progress[passage.id] = entry
        flushSave()
        if cloudConfig.enabled {
            Task { await syncWithCloud() }
        }
        return record
    }

    // MARK: - Review, Error Tags & Highlights

    func setErrorTag(passageId: String, attemptId: String, questionNumber: Int, tag: ErrorTag?) {
        var entry = progress(for: passageId)
        guard let idx = entry.attempts.firstIndex(where: { $0.id == attemptId }) else { return }
        if let tag {
            entry.attempts[idx].errorTags[questionNumber] = tag
        } else {
            entry.attempts[idx].errorTags.removeValue(forKey: questionNumber)
        }
        doc.progress[passageId] = entry
    }

    func highlights(for passageId: String, paragraphLabel: String? = nil) -> [PassageHighlight] {
        let all = doc.highlights[passageId] ?? []
        guard let paragraphLabel else { return all }
        return all.filter { $0.paragraphLabel == paragraphLabel }
    }

    func addHighlight(passageId: String, paragraphLabel: String, start: Int, end: Int, color: HighlightColor) {
        guard end > start else { return }
        var list = doc.highlights[passageId] ?? []
        let exists = list.contains {
            $0.paragraphLabel == paragraphLabel && $0.start == start && $0.end == end && $0.color == color
        }
        guard !exists else { return }
        list.append(PassageHighlight(
            id: "hl-\(UUID().uuidString.prefix(8).lowercased())",
            paragraphLabel: paragraphLabel,
            start: start,
            end: end,
            color: color
        ))
        doc.highlights[passageId] = list
    }

    func removeHighlight(passageId: String, highlightId: String) {
        guard var list = doc.highlights[passageId] else { return }
        list.removeAll { $0.id == highlightId }
        if list.isEmpty {
            doc.highlights.removeValue(forKey: passageId)
        } else {
            doc.highlights[passageId] = list
        }
    }

    func clearParagraphHighlights(passageId: String, paragraphLabel: String) {
        guard var list = doc.highlights[passageId] else { return }
        list.removeAll { $0.paragraphLabel == paragraphLabel }
        if list.isEmpty {
            doc.highlights.removeValue(forKey: passageId)
        } else {
            doc.highlights[passageId] = list
        }
    }

    // MARK: - Vocab SRS

    func rateVocab(word: String, rating: VocabRating) {
        let key = word.lowercased()
        doc.vocabSrs[key] = SRS.reviewCard(prev: doc.vocabSrs[key], rating: rating)
    }

    func toggleStar(word: String) {
        let key = word.lowercased()
        var state = doc.vocabSrs[key] ?? .empty()
        state.starred.toggle()
        doc.vocabSrs[key] = state
    }

    func isStarred(word: String) -> Bool {
        doc.vocabSrs[word.lowercased()]?.starred ?? false
    }

    // MARK: - Passages & AI Background Task

    func isGenerated(passageId: String) -> Bool {
        passageId.hasPrefix("g-")
    }

    func deletePassage(id: String) {
        doc.passages.removeAll { $0.id == id }
        doc.progress.removeValue(forKey: id)
        doc.highlights.removeValue(forKey: id)
        doc.deletedPassages[id] = SRS.nowMs()
    }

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

    private func finishGeneratedPassage(_ passage: Passage, syncAfter: Bool) {
        doc.deletedPassages.removeValue(forKey: passage.id)
        if !doc.passages.contains(where: { $0.id == passage.id }) {
            doc.passages.insert(passage, at: 0)
        }
        lastGeneratedPassage = passage
        activeCloudJobId = nil
        isGenerating = false
        timerTask?.cancel()
        showToast("AI 新题已加入题库")
        if syncAfter {
            Task { await syncWithCloud() }
        }
    }

    private func runCloudPollLoop(jobId: String) async {
        activeCloudJobId = jobId
        var consecutiveFailures = 0

        while !Task.isCancelled {
            do {
                try await Task.sleep(for: .milliseconds(2500))
                try Task.checkCancellation()
                guard CloudSyncService.isReady(cloudConfig) else {
                    activeCloudJobId = nil
                    isGenerating = false
                    timerTask?.cancel()
                    return
                }
                guard let remote = try await CloudSyncService.getGenerateJob(config: cloudConfig, jobId: jobId) else {
                    activeCloudJobId = nil
                    isGenerating = false
                    timerTask?.cancel()
                    return
                }
                consecutiveFailures = 0
                switch remote.status {
                case "done":
                    if let passage = remote.passage {
                        finishGeneratedPassage(passage, syncAfter: true)
                    } else {
                        activeCloudJobId = nil
                        isGenerating = false
                        timerTask?.cancel()
                    }
                    return
                case "error":
                    generateError = remote.error ?? "生成失败"
                    activeCloudJobId = nil
                    isGenerating = false
                    timerTask?.cancel()
                    return
                case "cancelled":
                    activeCloudJobId = nil
                    isGenerating = false
                    timerTask?.cancel()
                    return
                default:
                    break
                }
            } catch is CancellationError {
                isGenerating = false
                timerTask?.cancel()
                return
            } catch {
                consecutiveFailures += 1
                if consecutiveFailures >= 5 {
                    generateError = error.localizedDescription
                    activeCloudJobId = nil
                    isGenerating = false
                    timerTask?.cancel()
                    return
                }
            }
        }
    }

    func resumeCloudGenerateIfRunning() async {
        guard CloudSyncService.isReady(cloudConfig), !isGenerating else { return }
        guard let remote = try? await CloudSyncService.getGenerateJob(config: cloudConfig),
              remote.status == "running",
              !isGenerating,
              CloudSyncService.isReady(cloudConfig) else {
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
        isGenerating = true
        generateElapsedSec = 0
        generateError = nil
        lastGeneratedPassage = nil

        let settingsSnapshot = doc.settings
        let cloudSnapshot = cloudConfig
        let viaCloud = CloudSyncService.isReady(cloudSnapshot)

        startGenerateTimer()

        generateTask?.cancel()
        if viaCloud {
            generateTask = Task { [weak self] in
                guard let self else { return }
                do {
                    let remote = try await CloudSyncService.startGenerate(
                        config: cloudSnapshot,
                        options: options,
                        settingsOverride: settingsSnapshot
                    )
                    try Task.checkCancellation()
                    switch remote.status {
                    case "done":
                        if let passage = remote.passage {
                            self.finishGeneratedPassage(passage, syncAfter: true)
                        } else {
                            self.isGenerating = false
                            self.timerTask?.cancel()
                        }
                    case "error":
                        self.generateError = remote.error ?? "生成失败"
                        self.isGenerating = false
                        self.timerTask?.cancel()
                    case "cancelled":
                        self.isGenerating = false
                        self.timerTask?.cancel()
                    default:
                        self.generateElapsedSec = max(0, Int((SRS.nowMs() - remote.createdAt) / 1000))
                        await self.runCloudPollLoop(jobId: remote.id)
                    }
                } catch is CancellationError {
                    self.activeCloudJobId = nil
                    self.isGenerating = false
                    self.timerTask?.cancel()
                } catch {
                    self.generateError = error.localizedDescription
                    self.activeCloudJobId = nil
                    self.isGenerating = false
                    self.timerTask?.cancel()
                }
            }
            return
        }

        generateTask = Task { [weak self] in
            do {
                let passage = try await AIClient.generatePassage(settings: settingsSnapshot, options: options)
                try Task.checkCancellation()
                guard let self else { return }
                self.finishGeneratedPassage(passage, syncAfter: false)
            } catch is CancellationError {
                self?.isGenerating = false
                self?.timerTask?.cancel()
            } catch {
                self?.generateError = error.localizedDescription
                self?.isGenerating = false
                self?.timerTask?.cancel()
            }
        }
    }

    func cancelGeneration() {
        let activeJobId = activeCloudJobId
        let cloudSnapshot = cloudConfig
        activeCloudJobId = nil
        generateTask?.cancel()
        timerTask?.cancel()
        isGenerating = false
        if let activeJobId, CloudSyncService.isReady(cloudSnapshot) {
            Task {
                _ = try? await CloudSyncService.cancelGenerate(config: cloudSnapshot, jobId: activeJobId)
            }
        }
    }

    func showToast(_ message: String) {
        toastMessage = message
        Task { [weak self] in
            try? await Task.sleep(for: .seconds(2.8))
            if self?.toastMessage == message {
                self?.toastMessage = nil
            }
        }
    }

    // MARK: - Backup Import / Export / Reset

    func previewImport(data: Data) throws -> (doc: Doc, summary: DocImportSummary) {
        let parsed = try DocParser.parseDoc(from: data)
        let summary = DocParser.summarize(parsed)
        return (parsed, summary)
    }

    func applyImport(_ incoming: Doc, mode: DocImportMode) {
        switch mode {
        case .merge:
            var cleanedCurrent = doc
            for p in incoming.passages {
                cleanedCurrent.deletedPassages.removeValue(forKey: p.id)
            }
            doc = DocParser.merge(current: cleanedCurrent, incoming: incoming)
        case .replace:
            doc = incoming
        }
        flushSave()
        showToast("数据已导入")
    }

    func exportJSONData() -> Data? {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        return try? encoder.encode(doc)
    }

    func resetAllData(clearCloud: Bool = false) async {
        autoSyncTask?.cancel()
        let keptSettings = doc.settings
        var blank = Doc.empty()
        blank.settings = keptSettings
        blank.settingsUpdatedAt = doc.settingsUpdatedAt
        replaceDocWithoutAutoSync(blank)

        guard cloudConfig.enabled else {
            showToast("已清空全部数据，当前为空白项目")
            return
        }

        if clearCloud {
            isCloudSyncing = true
            cloudSyncStatus = "正在清空云端…"
            defer { isCloudSyncing = false }
            do {
                let res = try await CloudSyncService.forcePush(doc: blank, config: cloudConfig)
                cloudConfig.lastRevision = res.revision
                cloudConfig.lastSyncedAt = res.syncedAt
                cloudSyncStatus = "本地与云端已清空"
                cloudSyncIsError = false
                showToast("本地与云端已清空")
            } catch {
                cloudSyncStatus = error.localizedDescription
                cloudSyncIsError = true
                showToast("云端清空失败：\(error.localizedDescription)")
            }
        } else {
            cloudConfig.enabled = false
            cloudSyncStatus = "已关闭同步并清空本地"
            cloudSyncIsError = false
            showToast("已清空本地数据并关闭云端同步")
        }
    }
}
