import Foundation

extension DocStore {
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
