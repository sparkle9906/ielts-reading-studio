import Foundation

struct CloudSyncConfig: Codable, Equatable {
    var enabled: Bool
    var endpoint: String
    var token: String
    var lastRevision: Int?
    var lastSyncedAt: Int64?

    static let defaultEndpoint = "https://35-194-132-233.sslip.io"
    private static let defaultsKey = "ielts-reading-cloud-config-v1"

    static func `default`() -> CloudSyncConfig {
        CloudSyncConfig(enabled: false, endpoint: defaultEndpoint, token: "", lastRevision: nil, lastSyncedAt: nil)
    }

    static func load() -> CloudSyncConfig {
        guard let data = UserDefaults.standard.data(forKey: defaultsKey),
              let decoded = try? JSONDecoder().decode(CloudSyncConfig.self, from: data) else {
            return .default()
        }
        var out = decoded
        if out.endpoint.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            out.endpoint = defaultEndpoint
        }
        return out
    }

    func save() {
        if let data = try? JSONEncoder().encode(self) {
            UserDefaults.standard.set(data, forKey: Self.defaultsKey)
        }
    }
}

enum CloudSyncError: LocalizedError {
    case missingConfig
    case unauthorized
    case serverError(String)
    case tooManyConflicts

    var errorDescription: String? {
        switch self {
        case .missingConfig: return "请先填写服务器地址与同步密钥"
        case .unauthorized: return "同步密钥 (SYNC_TOKEN) 不正确"
        case .serverError(let msg): return msg
        case .tooManyConflicts: return "云端并发冲突过多，请稍后重试"
        }
    }
}

struct CloudGenerateJob: Codable {
    let id: String
    let status: String
    let createdAt: Int64
    let updatedAt: Int64
    let finishedAt: Int64?
    let passage: Passage?
    let error: String?
    let revision: Int?
}

struct CloudGenerateJobEnvelope: Codable {
    let job: CloudGenerateJob?
}

struct AILogEntry: Identifiable, Hashable {
    let id: String
    let ts: String
    let level: String
    let event: String
    let detailText: String

    var isError: Bool { level == "error" }
}

struct ResolvedAIRoute {
    let viaCloud: Bool
    let mode: AIRouteMode
    let cloudReady: Bool
    let blockedReason: String?
}

enum CloudSyncService {
    static func isReady(_ config: CloudSyncConfig) -> Bool {
        config.enabled
            && !config.endpoint.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && !config.token.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    static func resolveAIRoute(config: CloudSyncConfig, settings: Settings) -> ResolvedAIRoute {
        let ready = isReady(config)
        switch settings.aiRoute {
        case .direct:
            return ResolvedAIRoute(viaCloud: false, mode: .direct, cloudReady: ready, blockedReason: nil)
        case .cloud:
            if ready {
                return ResolvedAIRoute(viaCloud: true, mode: .cloud, cloudReady: true, blockedReason: nil)
            }
            return ResolvedAIRoute(
                viaCloud: true,
                mode: .cloud,
                cloudReady: false,
                blockedReason: "已设为经云端转发 AI 请求，请先开启云端同步并填写服务器地址与 SYNC_TOKEN"
            )
        case .auto:
            return ResolvedAIRoute(viaCloud: ready, mode: .auto, cloudReady: ready, blockedReason: nil)
        }
    }
    private static func makeURL(endpoint: String, path: String) throws -> URL {
        var base = endpoint.trimmingCharacters(in: .whitespacesAndNewlines)
        while base.hasSuffix("/") { base.removeLast() }
        guard !base.isEmpty, let url = URL(string: "\(base)\(path)") else {
            throw CloudSyncError.missingConfig
        }
        return url
    }

    private static func authorizedRequest(
        endpoint: String,
        token: String,
        path: String,
        method: String,
        bodyObj: [String: Any]? = nil,
        timeout: TimeInterval
    ) throws -> URLRequest {
        let url = try makeURL(endpoint: endpoint, path: path)
        var req = URLRequest(url: url)
        req.httpMethod = method
        req.timeoutInterval = timeout
        req.setValue("Bearer \(token.trimmingCharacters(in: .whitespacesAndNewlines))", forHTTPHeaderField: "Authorization")
        if let bodyObj {
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = try JSONSerialization.data(withJSONObject: bodyObj)
        }
        return req
    }

    private static func sendAuthorizedRequest(_ req: URLRequest) async throws -> (data: Data, statusCode: Int) {
        let (data, response) = try await URLSession.shared.data(for: req)
        guard let http = response as? HTTPURLResponse else {
            throw CloudSyncError.serverError("无效的网络响应")
        }
        if http.statusCode == 401 { throw CloudSyncError.unauthorized }
        return (data, http.statusCode)
    }

    private static func decodeSyncEnvelope(_ data: Data) throws -> (revision: Int, doc: Doc) {
        guard let obj = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let rev = (obj["revision"] as? NSNumber)?.intValue,
              let docObj = obj["doc"],
              let docData = try? JSONSerialization.data(withJSONObject: docObj) else {
            throw CloudSyncError.serverError("云端响应解析失败")
        }
        return (rev, try DocParser.parseDoc(from: docData))
    }

    private static func decodeRequiredJob(from data: Data) throws -> CloudGenerateJob {
        let envelope = try JSONDecoder().decode(CloudGenerateJobEnvelope.self, from: data)
        guard let job = envelope.job else {
            throw CloudSyncError.serverError("云端未返回任务信息")
        }
        return job
    }

    private static func fetchRemote(endpoint: String, token: String) async throws -> (revision: Int, doc: Doc) {
        let req = try authorizedRequest(endpoint: endpoint, token: token, path: "/api/sync", method: "GET", timeout: 20)
        let (data, status) = try await sendAuthorizedRequest(req)
        guard (200..<300).contains(status) else {
            throw CloudSyncError.serverError("拉取云端失败 (\(status))")
        }
        return try decodeSyncEnvelope(data)
    }

    private static func pushRemote(
        endpoint: String,
        token: String,
        baseRevision: Int,
        doc: Doc,
        force: Bool
    ) async throws -> (statusCode: Int, revision: Int, doc: Doc) {
        let docData = try JSONEncoder().encode(doc)
        let docObj = try JSONSerialization.jsonObject(with: docData)
        let bodyObj: [String: Any] = ["baseRevision": baseRevision, "doc": docObj, "force": force]
        let req = try authorizedRequest(endpoint: endpoint, token: token, path: "/api/sync", method: "PUT", bodyObj: bodyObj, timeout: 25)
        let (data, status) = try await sendAuthorizedRequest(req)
        guard status == 200 || status == 409 else {
            throw CloudSyncError.serverError("上传云端失败 (\(status))")
        }
        let decoded = try decodeSyncEnvelope(data)
        return (status, decoded.revision, decoded.doc)
    }

    static func testConnection(endpoint: String, token: String) async throws -> String {
        let trimmedToken = token.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedToken.isEmpty else { throw CloudSyncError.missingConfig }
        let remote = try await fetchRemote(endpoint: endpoint, token: trimmedToken)
        return "连接成功（云端版本 r\(remote.revision)）"
    }

    static func sync(localDoc: Doc, config: CloudSyncConfig) async throws -> (doc: Doc, revision: Int, syncedAt: Int64) {
        let trimmedToken = config.token.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedToken.isEmpty else { throw CloudSyncError.missingConfig }

        var currentLocal = localDoc
        var remote = try await fetchRemote(endpoint: config.endpoint, token: trimmedToken)

        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]

        for _ in 0..<3 {
            let merged = DocParser.merge(current: remote.doc, incoming: currentLocal)
            if let mergedData = try? encoder.encode(merged),
               let remoteData = try? encoder.encode(remote.doc),
               mergedData == remoteData {
                return (remote.doc, remote.revision, SRS.nowMs())
            }
            let res = try await pushRemote(
                endpoint: config.endpoint,
                token: trimmedToken,
                baseRevision: remote.revision,
                doc: merged,
                force: false
            )
            if res.statusCode == 200 {
                return (res.doc, res.revision, SRS.nowMs())
            }
            currentLocal = merged
            remote = (res.revision, res.doc)
        }

        throw CloudSyncError.tooManyConflicts
    }

    static func forcePush(doc: Doc, config: CloudSyncConfig) async throws -> (revision: Int, syncedAt: Int64) {
        let trimmedToken = config.token.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedToken.isEmpty else { throw CloudSyncError.missingConfig }
        let res = try await pushRemote(
            endpoint: config.endpoint,
            token: trimmedToken,
            baseRevision: 0,
            doc: doc,
            force: true
        )
        return (res.revision, SRS.nowMs())
    }

    // MARK: - Cloud AI Relay & Background Generate

    private static func aiSettingsDict(_ settings: Settings?) -> [String: Any]? {
        guard let s = settings else { return nil }
        return [
            "apiBase": s.apiBase,
            "model": s.model,
            "apiKey": s.apiKey,
            "apiMode": s.apiMode.rawValue,
            "reasoningEffort": s.reasoningEffort.rawValue
        ]
    }

    private static func generateOptionsDict(_ options: GenerateOptions) -> [String: Any] {
        var dict: [String: Any] = [:]
        if let diff = options.difficulty {
            dict["difficulty"] = diff.rawValue
        }
        let trimmedTopic = options.topic.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmedTopic.isEmpty {
            dict["topic"] = trimmedTopic
        }
        if !options.focusKinds.isEmpty {
            dict["focusKinds"] = options.focusKinds.map { $0.rawValue }
        }
        return dict
    }

    private static func aiRequestData(
        config: CloudSyncConfig,
        path: String,
        method: String,
        bodyObj: [String: Any]? = nil,
        timeout: TimeInterval
    ) async throws -> Data {
        guard isReady(config) else { throw CloudSyncError.missingConfig }
        let req = try authorizedRequest(endpoint: config.endpoint, token: config.token, path: path, method: method, bodyObj: bodyObj, timeout: timeout)
        let (data, status) = try await sendAuthorizedRequest(req)
        guard (200..<300).contains(status) else {
            if let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
               let msg = obj["error"] as? String,
               !msg.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                throw CloudSyncError.serverError(msg)
            }
            throw CloudSyncError.serverError("云端请求失败 (\(status))")
        }
        return data
    }

    static func testAI(config: CloudSyncConfig, settingsOverride: Settings? = nil) async throws -> String {
        var body: [String: Any] = [:]
        if let overrideDict = aiSettingsDict(settingsOverride) {
            body["settingsOverride"] = overrideDict
        }
        let data = try await aiRequestData(
            config: config,
            path: "/api/ai/test",
            method: "POST",
            bodyObj: body,
            timeout: 50
        )
        guard let obj = try JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            return "OK"
        }
        let reply = (obj["reply"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return reply.isEmpty ? "OK" : reply
    }

    static func fetchModels(config: CloudSyncConfig, settingsOverride: Settings? = nil) async throws -> [String] {
        var body: [String: Any] = [:]
        if let overrideDict = aiSettingsDict(settingsOverride) {
            body["settingsOverride"] = overrideDict
        }
        let data = try await aiRequestData(
            config: config,
            path: "/api/ai/models",
            method: "POST",
            bodyObj: body,
            timeout: 35
        )
        guard let obj = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let models = obj["models"] as? [String] else {
            throw CloudSyncError.serverError("云端响应解析失败")
        }
        return models
    }

    static func startGenerate(
        config: CloudSyncConfig,
        options: GenerateOptions,
        settingsOverride: Settings? = nil
    ) async throws -> CloudGenerateJob {
        var body: [String: Any] = [
            "options": generateOptionsDict(options)
        ]
        if let overrideDict = aiSettingsDict(settingsOverride) {
            body["settingsOverride"] = overrideDict
        }
        let data = try await aiRequestData(
            config: config,
            path: "/api/ai/generate",
            method: "POST",
            bodyObj: body,
            timeout: 20
        )
        return try decodeRequiredJob(from: data)
    }

    static func getGenerateJob(config: CloudSyncConfig, jobId: String? = nil) async throws -> CloudGenerateJob? {
        let path: String
        if let jobId, !jobId.isEmpty {
            let encoded = jobId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? jobId
            path = "/api/ai/generate/\(encoded)"
        } else {
            path = "/api/ai/generate"
        }
        let data = try await aiRequestData(
            config: config,
            path: path,
            method: "GET",
            bodyObj: nil,
            timeout: 20
        )
        let envelope = try JSONDecoder().decode(CloudGenerateJobEnvelope.self, from: data)
        return envelope.job
    }

    static func cancelGenerate(config: CloudSyncConfig, jobId: String) async throws -> CloudGenerateJob {
        let encoded = jobId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? jobId
        let data = try await aiRequestData(
            config: config,
            path: "/api/ai/generate/\(encoded)/cancel",
            method: "POST",
            bodyObj: [:],
            timeout: 20
        )
        return try decodeRequiredJob(from: data)
    }

    static func fetchAILogs(config: CloudSyncConfig) async throws -> [AILogEntry] {
        let data = try await aiRequestData(
            config: config,
            path: "/api/ai/logs",
            method: "GET",
            bodyObj: nil,
            timeout: 15
        )
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let rawLogs = obj["logs"] as? [[String: Any]] else {
            return []
        }
        return rawLogs.enumerated().map { idx, row in
            let ts = (row["ts"] as? String) ?? ""
            let level = (row["level"] as? String) ?? "info"
            let event = (row["event"] as? String) ?? "unknown"
            let detailObj = row["detail"] ?? [:]
            let detailText: String = {
                if let dData = try? JSONSerialization.data(withJSONObject: detailObj, options: [.sortedKeys]),
                   let str = String(data: dData, encoding: .utf8) {
                    return str
                }
                return "{}"
            }()
            return AILogEntry(
                id: "\(ts)-\(event)-\(idx)",
                ts: ts,
                level: level,
                event: event,
                detailText: detailText
            )
        }
    }
}
