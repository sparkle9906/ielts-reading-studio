import Foundation
import Observation

@MainActor
@Observable
final class DocStore {
    static let saveQueue = DispatchQueue(label: "com.brian.ieltsreading.docsave", qos: .utility)

    let storageURL: URL?
    var suppressDidSetSideEffects = false
    var suppressNextAutoSync = false
    var autoSyncTask: Task<Void, Never>?
    var pendingSaveTask: Task<Void, Never>?
    var localMutationVersion = 0
    var pendingSyncAfterCurrent = false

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

    var generateTask: Task<Void, Never>?
    var timerTask: Task<Void, Never>?
    var activeCloudJobId: String?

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

    nonisolated static func writeDoc(_ snapshot: Doc, to url: URL) {
        if let data = try? JSONEncoder().encode(snapshot) {
            try? data.write(to: url, options: [.atomic])
        }
    }

    func scheduleSave() {
        pendingSaveTask?.cancel()
        guard let url = storageURL else { return }
        pendingSaveTask = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(300))
            if Task.isCancelled { return }
            guard let self else { return }
            let snapshot = self.doc
            Self.saveQueue.async {
                Self.writeDoc(snapshot, to: url)
            }
        }
    }

    func flushSave() {
        pendingSaveTask?.cancel()
        pendingSaveTask = nil
        guard let url = storageURL else { return }
        let snapshot = doc
        Self.saveQueue.sync {
            Self.writeDoc(snapshot, to: url)
        }
    }

    func replaceDocWithoutAutoSync(_ next: Doc) {
        suppressDidSetSideEffects = true
        doc = next
        suppressDidSetSideEffects = false
        flushSave()
    }

    func commitAndSyncImmediately(_ mutation: () -> Void) {
        if cloudConfig.enabled {
            suppressNextAutoSync = true
            autoSyncTask?.cancel()
        }
        mutation()
        flushSave()
        if cloudConfig.enabled {
            Task { await syncWithCloud() }
        }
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

    func showToast(_ message: String) {
        toastMessage = message
        Task { [weak self] in
            try? await Task.sleep(for: .seconds(2.8))
            if self?.toastMessage == message {
                self?.toastMessage = nil
            }
        }
    }
}
