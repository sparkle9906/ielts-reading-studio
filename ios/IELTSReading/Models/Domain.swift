import Foundation

enum Difficulty: String, Codable, CaseIterable, Hashable {
    case passage1 = "passage-1"
    case passage2 = "passage-2"
    case passage3 = "passage-3"

    var shortLabel: String {
        switch self {
        case .passage1: return "P1"
        case .passage2: return "P2"
        case .passage3: return "P3"
        }
    }

    var displayLabel: String {
        switch self {
        case .passage1: return "Passage 1"
        case .passage2: return "Passage 2"
        case .passage3: return "Passage 3"
        }
    }
}

enum QuestionKind: String, Codable, CaseIterable, Hashable {
    case headings
    case information
    case features
    case yesNo = "yes-no"
    case trueFalse = "true-false"
    case choice
    case completion
}

struct QuestionOption: Codable, Hashable, Identifiable {
    var id: String
    var en: String
    var zh: String

    init(id: String, en: String, zh: String = "") {
        self.id = id
        self.en = en
        self.zh = zh
    }

    enum CodingKeys: String, CodingKey {
        case id, en, zh
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        en = try c.decode(String.self, forKey: .en)
        zh = try c.decodeIfPresent(String.self, forKey: .zh) ?? ""
    }
}

struct Question: Codable, Hashable, Identifiable {
    var id: Int { number }
    var number: Int
    var stemEn: String
    var stemZh: String
    var options: [QuestionOption]?
    var answer: String
    var alternates: [String]?
    var locateParagraph: String?
    var locateQuote: String?
    var explanation: String

    init(
        number: Int,
        stemEn: String,
        stemZh: String = "",
        options: [QuestionOption]? = nil,
        answer: String,
        alternates: [String]? = nil,
        locateParagraph: String? = nil,
        locateQuote: String? = nil,
        explanation: String = ""
    ) {
        self.number = number
        self.stemEn = stemEn
        self.stemZh = stemZh
        self.options = options
        self.answer = answer
        self.alternates = alternates
        self.locateParagraph = locateParagraph
        self.locateQuote = locateQuote
        self.explanation = explanation
    }

    enum CodingKeys: String, CodingKey {
        case number, stemEn, stemZh, options, answer, alternates, locateParagraph, locateQuote, explanation
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        number = try c.decode(Int.self, forKey: .number)
        stemEn = try c.decode(String.self, forKey: .stemEn)
        stemZh = try c.decodeIfPresent(String.self, forKey: .stemZh) ?? ""
        options = try c.decodeIfPresent([QuestionOption].self, forKey: .options)
        answer = try c.decode(String.self, forKey: .answer)
        let rawAlts = try c.decodeIfPresent([String].self, forKey: .alternates)?
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
        alternates = (rawAlts?.isEmpty == false) ? rawAlts : nil
        locateParagraph = try c.decodeIfPresent(String.self, forKey: .locateParagraph)
        locateQuote = try c.decodeIfPresent(String.self, forKey: .locateQuote)
        explanation = try c.decodeIfPresent(String.self, forKey: .explanation) ?? ""
    }
}

struct QuestionGroup: Codable, Hashable, Identifiable {
    var id: String {
        let first = questions.first?.number ?? 0
        return "\(kind.rawValue)-\(first)"
    }
    var kind: QuestionKind
    var reuse: Bool
    var wordLimit: Int?
    var options: [QuestionOption]?
    var questions: [Question]

    init(
        kind: QuestionKind,
        reuse: Bool = false,
        wordLimit: Int? = nil,
        options: [QuestionOption]? = nil,
        questions: [Question]
    ) {
        self.kind = kind
        self.reuse = reuse
        self.wordLimit = wordLimit
        self.options = options
        self.questions = questions
    }

    enum CodingKeys: String, CodingKey {
        case kind, reuse, wordLimit, options, questions
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        kind = try c.decode(QuestionKind.self, forKey: .kind)
        reuse = try c.decodeIfPresent(Bool.self, forKey: .reuse) ?? false
        wordLimit = try c.decodeIfPresent(Int.self, forKey: .wordLimit)
        options = try c.decodeIfPresent([QuestionOption].self, forKey: .options)
        questions = try c.decode([Question].self, forKey: .questions)
    }
}

struct Paragraph: Codable, Hashable, Identifiable {
    var id: String { label }
    var label: String
    var en: String
    var zh: String

    init(label: String, en: String, zh: String = "") {
        self.label = label
        self.en = en
        self.zh = zh
    }

    enum CodingKeys: String, CodingKey {
        case label, en, zh
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        label = try c.decode(String.self, forKey: .label)
        en = try c.decode(String.self, forKey: .en)
        zh = try c.decodeIfPresent(String.self, forKey: .zh) ?? ""
    }
}

struct Vocab: Codable, Hashable, Identifiable {
    var id: String { word.lowercased() }
    var word: String
    var ipa: String
    var pos: String
    var glossZh: String
    var otherSenses: String
    var collocations: String
    var usage: String
    var exampleEn: String
    var exampleZh: String

    init(
        word: String,
        ipa: String = "",
        pos: String = "",
        glossZh: String = "",
        otherSenses: String = "",
        collocations: String = "",
        usage: String = "",
        exampleEn: String = "",
        exampleZh: String = ""
    ) {
        self.word = word
        self.ipa = ipa
        self.pos = pos
        self.glossZh = glossZh
        self.otherSenses = otherSenses
        self.collocations = collocations
        self.usage = usage
        self.exampleEn = exampleEn
        self.exampleZh = exampleZh
    }

    enum CodingKeys: String, CodingKey {
        case word, ipa, pos, glossZh, otherSenses, collocations, usage, exampleEn, exampleZh
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        word = try c.decode(String.self, forKey: .word)
        ipa = try c.decodeIfPresent(String.self, forKey: .ipa) ?? ""
        pos = try c.decodeIfPresent(String.self, forKey: .pos) ?? ""
        glossZh = try c.decodeIfPresent(String.self, forKey: .glossZh) ?? ""
        otherSenses = try c.decodeIfPresent(String.self, forKey: .otherSenses) ?? ""
        collocations = try c.decodeIfPresent(String.self, forKey: .collocations) ?? ""
        usage = try c.decodeIfPresent(String.self, forKey: .usage) ?? ""
        exampleEn = try c.decodeIfPresent(String.self, forKey: .exampleEn) ?? ""
        exampleZh = try c.decodeIfPresent(String.self, forKey: .exampleZh) ?? ""
    }
}

struct Pattern: Codable, Hashable, Identifiable {
    var id: String { "\(structure)-\(quote.prefix(24))" }
    var structure: String
    var usage: String
    var quote: String

    init(structure: String = "", usage: String = "", quote: String = "") {
        self.structure = structure
        self.usage = usage
        self.quote = quote
    }

    enum CodingKeys: String, CodingKey {
        case structure, usage, quote
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        structure = try c.decodeIfPresent(String.self, forKey: .structure) ?? ""
        usage = try c.decodeIfPresent(String.self, forKey: .usage) ?? ""
        quote = try c.decodeIfPresent(String.self, forKey: .quote) ?? ""
    }
}

struct Passage: Codable, Hashable, Identifiable {
    var id: String
    var date: String
    var titleEn: String
    var titleZh: String
    var suggestedMinutes: Int
    var difficulty: Difficulty
    var paragraphs: [Paragraph]
    var groups: [QuestionGroup]
    var vocab: [Vocab]
    var patterns: [Pattern]

    var totalQuestions: Int {
        groups.reduce(0) { $0 + $1.questions.count }
    }

    init(
        id: String,
        date: String,
        titleEn: String,
        titleZh: String = "",
        suggestedMinutes: Int = 20,
        difficulty: Difficulty,
        paragraphs: [Paragraph],
        groups: [QuestionGroup],
        vocab: [Vocab] = [],
        patterns: [Pattern] = []
    ) {
        self.id = id
        self.date = date
        self.titleEn = titleEn
        self.titleZh = titleZh.isEmpty ? titleEn : titleZh
        self.suggestedMinutes = suggestedMinutes
        self.difficulty = difficulty
        self.paragraphs = paragraphs
        self.groups = groups
        self.vocab = vocab
        self.patterns = patterns
    }

    enum CodingKeys: String, CodingKey {
        case id, date, titleEn, titleZh, suggestedMinutes, difficulty, paragraphs, groups, vocab, patterns
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        date = try c.decode(String.self, forKey: .date)
        titleEn = try c.decode(String.self, forKey: .titleEn)
        let zh = try c.decodeIfPresent(String.self, forKey: .titleZh) ?? ""
        titleZh = zh.isEmpty ? titleEn : zh
        suggestedMinutes = try c.decodeIfPresent(Int.self, forKey: .suggestedMinutes) ?? 20
        difficulty = try c.decode(Difficulty.self, forKey: .difficulty)
        paragraphs = try c.decode([Paragraph].self, forKey: .paragraphs)
        groups = try c.decode([QuestionGroup].self, forKey: .groups)
        vocab = try c.decodeIfPresent([Vocab].self, forKey: .vocab) ?? []
        patterns = try c.decodeIfPresent([Pattern].self, forKey: .patterns) ?? []
    }
}

enum ErrorTag: String, Codable, CaseIterable, Hashable {
    case locate
    case paraphrase
    case vocab
    case overinfer
    case trap
    case time
}

// Web JSON uses stringified numeric keys ("1", "2") for answers and errorTags.
private func decodeIntKeyedStrings(from container: KeyedDecodingContainer<AttemptCodingKeyPlaceholder>, forKey key: AttemptCodingKeyPlaceholder) throws -> [Int: String] {
    guard let raw = try container.decodeIfPresent([String: String].self, forKey: key) else {
        return [:]
    }
    var out: [Int: String] = [:]
    for (k, v) in raw {
        if let n = Int(k) { out[n] = v }
    }
    return out
}

private enum AttemptCodingKeyPlaceholder: String, CodingKey {
    case answers, errorTags
}

struct AttemptRecord: Codable, Hashable, Identifiable {
    var id: String
    var completedAt: String
    var answers: [Int: String]
    var elapsedSec: Int?
    var correct: Int
    var total: Int
    var errorTags: [Int: ErrorTag]

    init(
        id: String,
        completedAt: String,
        answers: [Int: String],
        elapsedSec: Int?,
        correct: Int,
        total: Int,
        errorTags: [Int: ErrorTag] = [:]
    ) {
        self.id = id
        self.completedAt = completedAt
        self.answers = answers
        self.elapsedSec = elapsedSec
        self.correct = correct
        self.total = total
        self.errorTags = errorTags
    }

    enum CodingKeys: String, CodingKey {
        case id, completedAt, answers, elapsedSec, correct, total, errorTags
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decodeIfPresent(String.self, forKey: .id) ?? UUID().uuidString
        completedAt = try c.decodeIfPresent(String.self, forKey: .completedAt) ?? ISO8601DateFormatter().string(from: Date())
        let rawAnswers = try c.decodeIfPresent([String: String].self, forKey: .answers) ?? [:]
        var parsedAnswers: [Int: String] = [:]
        for (k, v) in rawAnswers {
            if let num = Int(k) { parsedAnswers[num] = v }
        }
        answers = parsedAnswers

        if let secDouble = try? c.decodeIfPresent(Double.self, forKey: .elapsedSec) {
            elapsedSec = secDouble.isFinite ? Int(secDouble.rounded()) : nil
        } else {
            elapsedSec = nil
        }
        correct = try c.decode(Int.self, forKey: .correct)
        total = try c.decode(Int.self, forKey: .total)

        let rawTags = try c.decodeIfPresent([String: String].self, forKey: .errorTags) ?? [:]
        var parsedTags: [Int: ErrorTag] = [:]
        for (k, v) in rawTags {
            if let num = Int(k), let tag = ErrorTag(rawValue: v) {
                parsedTags[num] = tag
            }
        }
        errorTags = parsedTags
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(completedAt, forKey: .completedAt)
        let stringAnswers = Dictionary(uniqueKeysWithValues: answers.map { (String($0.key), $0.value) })
        try c.encode(stringAnswers, forKey: .answers)
        try c.encode(elapsedSec, forKey: .elapsedSec)
        try c.encode(correct, forKey: .correct)
        try c.encode(total, forKey: .total)
        let stringTags = Dictionary(uniqueKeysWithValues: errorTags.map { (String($0.key), $0.value.rawValue) })
        try c.encode(stringTags, forKey: .errorTags)
    }
}

struct ActiveAttempt: Codable, Hashable {
    var answers: [Int: String]
    var flags: [Int]
    var elapsedSec: Int
    var startedAt: String

    init(answers: [Int: String] = [:], flags: [Int] = [], elapsedSec: Int = 0, startedAt: String = ISO8601DateFormatter().string(from: Date())) {
        self.answers = answers
        self.flags = flags
        self.elapsedSec = elapsedSec
        self.startedAt = startedAt
    }

    enum CodingKeys: String, CodingKey {
        case answers, flags, elapsedSec, startedAt
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let rawAnswers = try c.decodeIfPresent([String: String].self, forKey: .answers) ?? [:]
        var parsed: [Int: String] = [:]
        for (k, v) in rawAnswers {
            if let num = Int(k) { parsed[num] = v }
        }
        answers = parsed
        flags = try c.decodeIfPresent([Int].self, forKey: .flags) ?? []
        if let sec = try? c.decodeIfPresent(Double.self, forKey: .elapsedSec) {
            elapsedSec = sec.isFinite ? max(0, Int(sec.rounded())) : 0
        } else {
            elapsedSec = 0
        }
        startedAt = try c.decodeIfPresent(String.self, forKey: .startedAt) ?? ISO8601DateFormatter().string(from: Date())
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        let stringAnswers = Dictionary(uniqueKeysWithValues: answers.map { (String($0.key), $0.value) })
        try c.encode(stringAnswers, forKey: .answers)
        try c.encode(flags, forKey: .flags)
        try c.encode(elapsedSec, forKey: .elapsedSec)
        try c.encode(startedAt, forKey: .startedAt)
    }
}

struct PassageProgress: Codable, Hashable {
    var active: ActiveAttempt?
    var attempts: [AttemptRecord]
    var activeClearedAt: String?

    init(active: ActiveAttempt? = nil, attempts: [AttemptRecord] = [], activeClearedAt: String? = nil) {
        self.active = active
        self.attempts = attempts
        self.activeClearedAt = activeClearedAt
    }

    enum CodingKeys: String, CodingKey {
        case active, attempts, activeClearedAt
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        active = try c.decodeIfPresent(ActiveAttempt.self, forKey: .active)
        attempts = try c.decodeIfPresent([AttemptRecord].self, forKey: .attempts) ?? []
        activeClearedAt = try c.decodeIfPresent(String.self, forKey: .activeClearedAt)
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(active, forKey: .active)
        try c.encode(attempts, forKey: .attempts)
        try c.encodeIfPresent(activeClearedAt, forKey: .activeClearedAt)
    }
}

enum HighlightColor: String, Codable, CaseIterable, Hashable {
    case yellow
    case cyan

    var label: String {
        switch self {
        case .yellow: return "黄荧光"
        case .cyan: return "青荧光"
        }
    }
}

struct PassageHighlight: Codable, Hashable, Identifiable {
    var id: String
    var paragraphLabel: String
    var start: Int
    var end: Int
    var color: HighlightColor
}

struct VocabSrsState: Codable, Hashable {
    var level: Int // 0...3
    var correctStreak: Int
    var misses: Int
    var nextDueAt: Int64 // Epoch ms (matches JS Date.now())
    var lastReviewedAt: Int64
    var starred: Bool

    static func empty() -> VocabSrsState {
        VocabSrsState(level: 0, correctStreak: 0, misses: 0, nextDueAt: 0, lastReviewedAt: 0, starred: false)
    }

    enum CodingKeys: String, CodingKey {
        case level, correctStreak, misses, nextDueAt, lastReviewedAt, starred
    }

    init(level: Int, correctStreak: Int, misses: Int, nextDueAt: Int64, lastReviewedAt: Int64, starred: Bool) {
        self.level = min(3, max(0, level))
        self.correctStreak = correctStreak
        self.misses = misses
        self.nextDueAt = nextDueAt
        self.lastReviewedAt = lastReviewedAt
        self.starred = starred
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let rawLevel = try c.decodeIfPresent(Int.self, forKey: .level) ?? 0
        level = min(3, max(0, rawLevel))
        correctStreak = try c.decodeIfPresent(Int.self, forKey: .correctStreak) ?? 0
        misses = try c.decodeIfPresent(Int.self, forKey: .misses) ?? 0
        if let due = try? c.decodeIfPresent(Double.self, forKey: .nextDueAt) {
            nextDueAt = Int64(due)
        } else {
            nextDueAt = 0
        }
        if let last = try? c.decodeIfPresent(Double.self, forKey: .lastReviewedAt) {
            lastReviewedAt = Int64(last)
        } else {
            lastReviewedAt = 0
        }
        starred = try c.decodeIfPresent(Bool.self, forKey: .starred) ?? false
    }
}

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
            AIProviderProfile(apiBase: apiBase, model: model, apiKey: apiKey,
                              apiMode: apiMode, reasoningEffort: reasoningEffort)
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
            apiBase: next.defaultBase, model: next.defaultModel, apiMode: next.defaultApiMode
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
            providerProfiles: [:],
            fontSize: .md,
            showTimer: true,
            accent: .uk,
            bot: .default()
        )
    }

    enum CodingKeys: String, CodingKey {
        case apiBase, model, apiKey, apiMode, reasoningEffort, aiProvider, providerProfiles, fontSize, showTimer, accent, bot
    }

    init(
        apiBase: String,
        model: String,
        apiKey: String,
        apiMode: ApiMode,
        reasoningEffort: ReasoningEffort = .auto,
        aiProvider: AIProvider? = nil,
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

struct Doc: Codable, Hashable {
    var schemaVersion: Int
    var progress: [String: PassageProgress]
    var highlights: [String: [PassageHighlight]]
    var vocabSrs: [String: VocabSrsState]
    var sessionSize: Int
    var settings: Settings
    var settingsUpdatedAt: Int64
    var passages: [Passage]
    var deletedPassages: [String: Int64]

    static func empty() -> Doc {
        Doc(
            schemaVersion: 2,
            progress: [:],
            highlights: [:],
            vocabSrs: [:],
            sessionSize: 10,
            settings: .default(),
            settingsUpdatedAt: 0,
            passages: [],
            deletedPassages: [:]
        )
    }

    enum CodingKeys: String, CodingKey {
        case schemaVersion, progress, highlights, vocabSrs, sessionSize, settings, settingsUpdatedAt, passages, generated, deletedPassages
    }

    init(
        schemaVersion: Int = 2,
        progress: [String: PassageProgress] = [:],
        highlights: [String: [PassageHighlight]] = [:],
        vocabSrs: [String: VocabSrsState] = [:],
        sessionSize: Int = 10,
        settings: Settings = .default(),
        settingsUpdatedAt: Int64 = 0,
        passages: [Passage] = [],
        deletedPassages: [String: Int64] = [:]
    ) {
        self.schemaVersion = schemaVersion
        self.progress = progress
        self.highlights = highlights
        self.vocabSrs = vocabSrs
        self.sessionSize = max(1, sessionSize)
        self.settings = settings
        self.settingsUpdatedAt = settingsUpdatedAt
        self.passages = passages
        self.deletedPassages = deletedPassages
    }

    init(from decoder: Decoder) throws {
        let d = Doc.empty()
        let c = try decoder.container(keyedBy: CodingKeys.self)
        schemaVersion = 2
        progress = (try? c.decodeIfPresent([String: PassageProgress].self, forKey: .progress)) ?? d.progress
        highlights = (try? c.decodeIfPresent([String: [PassageHighlight]].self, forKey: .highlights)) ?? d.highlights
        let rawSrs = (try? c.decodeIfPresent([String: VocabSrsState].self, forKey: .vocabSrs)) ?? [:]
        var normalizedSrs: [String: VocabSrsState] = [:]
        for (k, v) in rawSrs {
            normalizedSrs[k.lowercased()] = v
        }
        vocabSrs = normalizedSrs
        let rawSize = try c.decodeIfPresent(Int.self, forKey: .sessionSize) ?? d.sessionSize
        sessionSize = max(1, rawSize)
        settings = (try? c.decodeIfPresent(Settings.self, forKey: .settings)) ?? d.settings
        if let ts = try? c.decodeIfPresent(Double.self, forKey: .settingsUpdatedAt) {
            settingsUpdatedAt = Int64(ts)
        } else {
            settingsUpdatedAt = 0
        }

        let mainPassages = (try? c.decodeIfPresent([Passage].self, forKey: .passages)) ?? []
        let legacyGen = (try? c.decodeIfPresent([Passage].self, forKey: .generated)) ?? []
        var merged: [Passage] = []
        var seen = Set<String>()
        for item in mainPassages + legacyGen where !seen.contains(item.id) {
            seen.insert(item.id)
            merged.append(item)
        }
        passages = merged

        if let rawDeleted = try? c.decodeIfPresent([String: Double].self, forKey: .deletedPassages) {
            var map: [String: Int64] = [:]
            for (k, v) in rawDeleted where v > 0 {
                map[k] = Int64(v)
            }
            deletedPassages = map
        } else {
            deletedPassages = [:]
        }
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(schemaVersion, forKey: .schemaVersion)
        try c.encode(progress, forKey: .progress)
        try c.encode(highlights, forKey: .highlights)
        try c.encode(vocabSrs, forKey: .vocabSrs)
        try c.encode(sessionSize, forKey: .sessionSize)
        try c.encode(settings, forKey: .settings)
        try c.encode(settingsUpdatedAt, forKey: .settingsUpdatedAt)
        try c.encode(passages, forKey: .passages)
        try c.encode(deletedPassages, forKey: .deletedPassages)
    }
}
