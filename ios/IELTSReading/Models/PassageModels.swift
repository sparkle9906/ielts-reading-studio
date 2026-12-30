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
