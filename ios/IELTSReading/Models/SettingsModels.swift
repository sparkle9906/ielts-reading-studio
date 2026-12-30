import Foundation

enum ApiMode: String, Codable, CaseIterable, Hashable {
    case auto
    case chat
    case responses

    var label: String {
        switch self {
        case .auto: return "自动"
        case .chat: return "Chat"
        case .responses: return "Responses"
        }
    }
}

enum ReasoningEffort: String, Codable, CaseIterable, Hashable {
    case auto
    case none
    case low
    case medium
    case high

    var label: String {
        switch self {
        case .auto: return "自动"
        case .none: return "关闭"
        case .low: return "低"
        case .medium: return "中"
        case .high: return "高"
        }
    }
}

enum Accent: String, Codable, CaseIterable, Hashable {
    case uk
    case us

    var shortLabel: String {
        switch self {
        case .uk: return "英"
        case .us: return "美"
        }
    }

    var fullLabel: String {
        switch self {
        case .uk: return "英音"
        case .us: return "美音"
        }
    }
}

enum FontSizePreference: String, Codable, CaseIterable, Hashable {
    case sm
    case md
    case lg

    var label: String {
        switch self {
        case .sm: return "小"
        case .md: return "标准"
        case .lg: return "大"
        }
    }

    var bodyPointSize: CGFloat {
        switch self {
        case .sm: return 16
        case .md: return 18
        case .lg: return 20
        }
    }
}

struct BotSettings: Codable, Hashable {
    var enabled: Bool
    var pushTime: String // "HH:mm"
    var timezone: String
    var chatId: String

    static func `default`() -> BotSettings {
        BotSettings(enabled: true, pushTime: "09:00", timezone: "Asia/Shanghai", chatId: "")
    }

    enum CodingKeys: String, CodingKey {
        case enabled, pushTime, timezone, chatId
    }

    init(enabled: Bool = true, pushTime: String = "09:00", timezone: String = "Asia/Shanghai", chatId: String = "") {
        self.enabled = enabled
        self.pushTime = pushTime
        self.timezone = timezone
        self.chatId = chatId
    }

    init(from decoder: Decoder) throws {
        let d = BotSettings.default()
        let c = try decoder.container(keyedBy: CodingKeys.self)
        enabled = try c.decodeIfPresent(Bool.self, forKey: .enabled) ?? d.enabled
        let rawTime = (try c.decodeIfPresent(String.self, forKey: .pushTime)) ?? d.pushTime
        pushTime = rawTime.range(of: #"^\d{2}:\d{2}$"#, options: .regularExpression) != nil ? rawTime : d.pushTime
        let rawTz = (try c.decodeIfPresent(String.self, forKey: .timezone) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        timezone = rawTz.isEmpty ? d.timezone : rawTz
        chatId = try c.decodeIfPresent(String.self, forKey: .chatId) ?? d.chatId
    }
}

enum AIProvider: String, Codable, CaseIterable, Hashable {
    case gemini
    case openai
    case anthropic
    case custom

    var label: String {
        switch self {
        case .gemini: return "Gemini"
        case .openai: return "OpenAI"
        case .anthropic: return "Anthropic"
        case .custom: return "自定义"
        }
    }

    var defaultBase: String {
        switch self {
        case .gemini: return AIClient.googleGeminiBase
        case .openai: return AIClient.openAIBase
        case .anthropic: return AIClient.anthropicBase
        case .custom: return ""
        }
    }

    var defaultApiMode: ApiMode {
        switch self {
        case .gemini, .anthropic: return .chat
        case .openai, .custom: return .auto
        }
    }

    var recommendedModels: [String] {
        switch self {
        case .gemini: return AIClient.googleGeminiModels
        case .openai: return AIClient.openAIModels
        case .anthropic: return AIClient.anthropicModels
        case .custom: return []
        }
    }

    var defaultModel: String {
        recommendedModels.first ?? ""
    }
}

enum AIRouteMode: String, Codable, CaseIterable, Hashable {
    case auto
    case direct
    case cloud

    var label: String {
        switch self {
        case .auto: return "自动"
        case .direct: return "本地直连"
        case .cloud: return "云端转发"
        }
    }
}

struct AIProviderProfile: Codable, Hashable {
    var apiBase: String
    var model: String
    var apiKey: String
    var apiMode: ApiMode
    var reasoningEffort: ReasoningEffort

    init(
        apiBase: String = "",
        model: String = "",
        apiKey: String = "",
        apiMode: ApiMode = .auto,
        reasoningEffort: ReasoningEffort = .auto
    ) {
        self.apiBase = apiBase
        self.model = model
        self.apiKey = apiKey
        self.apiMode = apiMode
        self.reasoningEffort = reasoningEffort
    }

    enum CodingKeys: String, CodingKey {
        case apiBase, model, apiKey, apiMode, reasoningEffort
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        apiBase = try c.decodeIfPresent(String.self, forKey: .apiBase) ?? ""
        model = try c.decodeIfPresent(String.self, forKey: .model) ?? ""
        apiKey = try c.decodeIfPresent(String.self, forKey: .apiKey) ?? ""
        apiMode = (try? c.decodeIfPresent(ApiMode.self, forKey: .apiMode)) ?? .auto
        reasoningEffort = (try? c.decodeIfPresent(ReasoningEffort.self, forKey: .reasoningEffort)) ?? .auto
    }
}

struct Settings: Codable, Hashable {
    var apiBase: String
    var model: String
    var apiKey: String
    var apiMode: ApiMode
    var reasoningEffort: ReasoningEffort
    var aiProvider: AIProvider?
    var aiRoute: AIRouteMode
    var providerProfiles: [String: AIProviderProfile]
    var fontSize: FontSizePreference
    var showTimer: Bool
    var accent: Accent
    var bot: BotSettings

    var activeAIProvider: AIProvider {
        aiProvider ?? AIClient.detectProvider(apiBase: apiBase)
    }

    var aiProfile: AIProviderProfile {
        get {
            AIProviderProfile(
                apiBase: apiBase,
                model: model,
                apiKey: apiKey,
                apiMode: apiMode,
                reasoningEffort: reasoningEffort
            )
        }
        set {
            apiBase = newValue.apiBase
            model = newValue.model
            apiKey = newValue.apiKey
            apiMode = newValue.apiMode
            reasoningEffort = newValue.reasoningEffort
        }
    }

    mutating func saveAIProfile(_ profile: AIProviderProfile) {
        let provider = activeAIProvider
        aiProvider = provider
        aiProfile = profile
        providerProfiles[provider.rawValue] = profile
    }

    mutating func switchAIProvider(to next: AIProvider) {
        let current = activeAIProvider
        guard next != current else { return }
        providerProfiles[current.rawValue] = aiProfile
        aiProvider = next
        saveAIProfile(providerProfiles[next.rawValue] ?? AIProviderProfile(
            apiBase: next.defaultBase,
            model: next.defaultModel,
            apiMode: next.defaultApiMode
        ))
    }

    static func `default`() -> Settings {
        Settings(
            apiBase: "https://www.packyapi.ai/v1",
            model: "grok-4.7",
            apiKey: "",
            apiMode: .auto,
            reasoningEffort: .auto,
            aiProvider: nil,
            aiRoute: .auto,
            providerProfiles: [:],
            fontSize: .md,
            showTimer: true,
            accent: .uk,
            bot: .default()
        )
    }

    enum CodingKeys: String, CodingKey {
        case apiBase, model, apiKey, apiMode, reasoningEffort, aiProvider, aiRoute, providerProfiles, fontSize, showTimer, accent, bot
    }

    init(
        apiBase: String,
        model: String,
        apiKey: String,
        apiMode: ApiMode,
        reasoningEffort: ReasoningEffort = .auto,
        aiProvider: AIProvider? = nil,
        aiRoute: AIRouteMode = .auto,
        providerProfiles: [String: AIProviderProfile] = [:],
        fontSize: FontSizePreference,
        showTimer: Bool,
        accent: Accent,
        bot: BotSettings = .default()
    ) {
        self.apiBase = apiBase
        self.model = model
        self.apiKey = apiKey
        self.apiMode = apiMode
        self.reasoningEffort = reasoningEffort
        self.aiProvider = aiProvider
        self.aiRoute = aiRoute
        self.providerProfiles = providerProfiles
        self.fontSize = fontSize
        self.showTimer = showTimer
        self.accent = accent
        self.bot = bot
    }

    init(from decoder: Decoder) throws {
        let d = Settings.default()
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let decodedProvider = (try? c.decodeIfPresent(AIProvider.self, forKey: .aiProvider)) ?? nil
        let rawBase = try c.decodeIfPresent(String.self, forKey: .apiBase)?.trimmingCharacters(in: .whitespacesAndNewlines)
        apiBase = decodedProvider != nil ? (rawBase ?? d.apiBase) : (rawBase.flatMap { $0.isEmpty ? nil : $0 } ?? d.apiBase)
        let rawModel = try c.decodeIfPresent(String.self, forKey: .model)?.trimmingCharacters(in: .whitespacesAndNewlines)
        model = decodedProvider != nil ? (rawModel ?? d.model) : (rawModel.flatMap { $0.isEmpty ? nil : $0 } ?? d.model)

        apiKey = try c.decodeIfPresent(String.self, forKey: .apiKey) ?? d.apiKey
        apiMode = (try? c.decodeIfPresent(ApiMode.self, forKey: .apiMode)) ?? d.apiMode
        reasoningEffort = (try? c.decodeIfPresent(ReasoningEffort.self, forKey: .reasoningEffort)) ?? d.reasoningEffort
        aiRoute = (try? c.decodeIfPresent(AIRouteMode.self, forKey: .aiRoute)) ?? d.aiRoute
        var decodedProfiles = (try? c.decodeIfPresent([String: AIProviderProfile].self, forKey: .providerProfiles)) ?? [:]
        let effectiveProvider = decodedProvider ?? AIClient.detectProvider(apiBase: apiBase)
        aiProvider = effectiveProvider
        if decodedProfiles[effectiveProvider.rawValue] == nil {
            decodedProfiles[effectiveProvider.rawValue] = AIProviderProfile(
                apiBase: apiBase,
                model: model,
                apiKey: apiKey,
                apiMode: apiMode,
                reasoningEffort: reasoningEffort
            )
        }
        providerProfiles = decodedProfiles
        fontSize = (try? c.decodeIfPresent(FontSizePreference.self, forKey: .fontSize)) ?? d.fontSize
        showTimer = try c.decodeIfPresent(Bool.self, forKey: .showTimer) ?? d.showTimer
        accent = (try? c.decodeIfPresent(Accent.self, forKey: .accent)) ?? d.accent
        bot = (try? c.decodeIfPresent(BotSettings.self, forKey: .bot)) ?? d.bot
    }
}
