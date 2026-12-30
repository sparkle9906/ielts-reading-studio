import Foundation
import SwiftUI
import Testing
import UIKit
@testable import IELTSReading

struct IELTSReadingTests {

    @Test func switchingAIProvidersPreservesEachProfile() {
        var settings = Settings.default()
        settings.aiProvider = .gemini
        settings.apiBase = AIClient.googleGeminiBase
        settings.model = "gemini-flash-latest"
        settings.apiKey = "gemini-key"
        settings.apiMode = .chat
        settings.saveAIProfile(settings.aiProfile)

        settings.switchAIProvider(to: .custom)
        settings.apiBase = "https://example.test/v1"
        settings.model = "custom-model"
        settings.apiKey = "custom-key"
        settings.apiMode = .responses
        settings.saveAIProfile(settings.aiProfile)

        settings.switchAIProvider(to: .gemini)

        #expect(settings.apiBase == AIClient.googleGeminiBase)
        #expect(settings.model == "gemini-flash-latest")
        #expect(settings.apiKey == "gemini-key")
        #expect(settings.providerProfiles[AIProvider.custom.rawValue]?.model == "custom-model")
        #expect(settings.providerProfiles[AIProvider.custom.rawValue]?.apiKey == "custom-key")
    }

    private func samplePassage(id: String = "p-1", answer: String = "TRUE") -> Passage {
        Passage(
            id: id,
            date: "2026-11-19",
            titleEn: "Urban Rooftop Farming",
            titleZh: "屋顶农业",
            suggestedMinutes: 12,
            difficulty: .passage1,
            paragraphs: [
                Paragraph(label: "A", en: "Since the early 2010s, rooftop farms have expanded rapidly.", zh: "自 2010 年代初以来，屋顶农场迅速扩展。")
            ],
            groups: [
                QuestionGroup(
                    kind: .trueFalse,
                    reuse: false,
                    questions: [
                        Question(
                            number: 1,
                            stemEn: "Rooftop farming began expanding after 2010.",
                            answer: answer,
                            locateParagraph: "A",
                            locateQuote: "Since the early 2010s",
                            explanation: "after 2010 ≈ Since the early 2010s"
                        )
                    ]
                )
            ],
            vocab: [
                Vocab(word: "abandon", pos: "v.", glossZh: "放弃")
            ],
            patterns: [
                Pattern(structure: "Since...", usage: "Time marker", quote: "Since the early 2010s")
            ]
        )
    }

    @MainActor
    @Test func initialStoreStartsCompletelyEmptyAndBundlesNoPassageData() throws {
        // App bundle must only contain audio resources, not preloaded passages/attempts
        #expect(Bundle.main.url(forResource: "passages", withExtension: "json") == nil)
        #expect(Bundle.main.url(forResource: "attempts", withExtension: "json") == nil)

        let ukUrl = Bundle.main.url(forResource: "abandon", withExtension: "mp3", subdirectory: "audio/uk")
        let usUrl = Bundle.main.url(forResource: "abandon", withExtension: "mp3", subdirectory: "audio/us")
        #expect(ukUrl != nil)
        #expect(usUrl != nil)
        if let ukUrl, let usUrl {
            let ukData = try Data(contentsOf: ukUrl)
            let usData = try Data(contentsOf: usUrl)
            #expect(ukData.count > 1000)
            #expect(usData.count > 1000)
            #expect(ukData != usData)
        }

        let tempURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("ielts-empty-init-\(UUID().uuidString).json")
        defer { try? FileManager.default.removeItem(at: tempURL) }

        let store = DocStore(storageURL: tempURL)
        #expect(store.allPassages.isEmpty)
        #expect(store.doc.progress.isEmpty)
        #expect(store.doc.highlights.isEmpty)
        #expect(store.doc.vocabSrs.isEmpty)

        let analytics = BandAnalytics.computeAnalytics(passages: store.allPassages, progress: store.doc.progress)
        #expect(analytics.completedPassages == 0)
        #expect(analytics.totalPassages == 0)
        #expect(analytics.estimatedBand == nil)
        #expect(ParaphraseExtractor.extractParaphrases(passages: store.allPassages, progress: store.doc.progress).isEmpty)
        #expect(SRS.poolOf(passages: store.allPassages, progress: store.doc.progress, srsMap: store.doc.vocabSrs).isEmpty)
    }

    @Test func graderHandlesAlternatesNormalizationAndWordLimit() {
        let q1 = Question(number: 1, stemEn: "Q1", answer: "drainage", alternates: ["drainage system", "rainwater"])
        let g1 = QuestionGroup(kind: .completion, wordLimit: 1, questions: [q1])

        #expect(Grader.isAnswerCorrect(question: q1, group: g1, given: "  DRAINAGE "))
        #expect(Grader.isAnswerCorrect(question: q1, group: g1, given: "rainwater"))
        #expect(!Grader.isAnswerCorrect(question: q1, group: g1, given: "drainage system"))

        let g2 = QuestionGroup(kind: .completion, wordLimit: 2, questions: [q1])
        #expect(Grader.isAnswerCorrect(question: q1, group: g2, given: "drainage   system"))
    }

    @Test func docRoundTripPreservesWebStringKeyedDictionariesAndLegacyGenerated() throws {
        let webJson = """
        {
          "schemaVersion": 2,
          "progress": {
            "2026-11-19": {
              "active": {
                "answers": {"1": "TRUE", "8": "drainage"},
                "flags": [8],
                "elapsedSec": 125,
                "startedAt": "2026-12-09T10:00:00Z"
              },
              "attempts": [
                {
                  "id": "att-1",
                  "completedAt": "2026-11-19",
                  "answers": {"1": "FALSE", "2": "TRUE"},
                  "elapsedSec": 720,
                  "correct": 9,
                  "total": 10,
                  "errorTags": {"9": "paraphrase"}
                }
              ]
            }
          },
          "highlights": {
            "2026-11-19": [
              {"id": "h1", "paragraphLabel": "A", "start": 0, "end": 18, "color": "yellow"}
            ]
          },
          "vocabSrs": {
            "Absorb": {"level": 2, "correctStreak": 3, "misses": 1, "nextDueAt": 1800000000000, "lastReviewedAt": 1790000000000, "starred": true}
          },
          "sessionSize": 15,
          "settings": {
            "apiBase": "https://www.packyapi.ai/v1",
            "model": "grok-4.7",
            "apiKey": "sk-test",
            "apiMode": "auto",
            "fontSize": "lg",
            "showTimer": false,
            "accent": "us"
          },
          "passages": [
            {
              "id": "2026-11-19",
              "date": "2026-11-19",
              "titleEn": "Urban Rooftop Farming",
              "titleZh": "屋顶农业",
              "suggestedMinutes": 12,
              "difficulty": "passage-1",
              "paragraphs": [{"label": "A", "en": "Alpha.", "zh": "甲"}],
              "groups": [{"kind": "true-false", "reuse": false, "questions": [{"number": 1, "stemEn": "S", "answer": "FALSE", "explanation": ""}]}]
            }
          ],
          "generated": [
            {
              "id": "g-legacy-1",
              "date": "2026-12-09",
              "titleEn": "Legacy Generated",
              "titleZh": "旧生成文章",
              "suggestedMinutes": 20,
              "difficulty": "passage-2",
              "paragraphs": [{"label": "A", "en": "Beta.", "zh": "乙"}],
              "groups": [{"kind": "true-false", "reuse": false, "questions": [{"number": 1, "stemEn": "S", "answer": "TRUE", "explanation": ""}]}]
            }
          ]
        }
        """.data(using: .utf8)!

        let parsed = try DocParser.parseDoc(from: webJson)
        #expect(parsed.schemaVersion == 2)
        #expect(parsed.passages.count == 2)
        #expect(parsed.passages.map(\.id) == ["2026-11-19", "g-legacy-1"])
        #expect(parsed.sessionSize == 15)
        #expect(parsed.settings.fontSize == .lg)
        #expect(parsed.settings.accent == .us)
        #expect(parsed.settings.showTimer == false)
        #expect(parsed.vocabSrs["absorb"]?.starred == true)
        #expect(parsed.progress["2026-11-19"]?.attempts.first?.errorTags[9] == .paraphrase)
        #expect(parsed.progress["2026-11-19"]?.active?.answers[8] == "drainage")

        // Raw Passage[] array JSON import
        let arrayData = try JSONEncoder().encode([samplePassage(id: "arr-1")])
        let arrayDoc = try DocParser.parseDoc(from: arrayData)
        #expect(arrayDoc.passages.count == 1)
        #expect(arrayDoc.passages.first?.id == "arr-1")
        #expect(arrayDoc.progress.isEmpty)

        // Re-encode and ensure numeric keys stay JSON dictionary objects
        let encoded = try JSONEncoder().encode(parsed)
        let rawObj = try JSONSerialization.jsonObject(with: encoded) as? [String: Any]
        let prog = rawObj?["progress"] as? [String: Any]
        let pEntry = prog?["2026-11-19"] as? [String: Any]
        let attempts = pEntry?["attempts"] as? [[String: Any]]
        let attAnswers = attempts?.first?["answers"] as? [String: String]
        #expect(attAnswers?["1"] == "FALSE")
        let attTags = attempts?.first?["errorTags"] as? [String: String]
        #expect(attTags?["9"] == "paraphrase")
    }

    @Test func legacyV1BackupMigratesCleanly() throws {
        let v1Json = """
        {
          "progress": {
            "2026-11-19": {
              "status": "completed",
              "answers": {"1": "FALSE"},
              "correct": 8,
              "total": 10,
              "elapsedSec": 600
            }
          },
          "misses": {
            "reinforce": 3
          }
        }
        """.data(using: .utf8)!

        let doc = try DocParser.parseDoc(from: v1Json)
        #expect(doc.progress["2026-11-19"]?.attempts.count == 1)
        #expect(doc.progress["2026-11-19"]?.attempts.first?.correct == 8)
        #expect(doc.vocabSrs["reinforce"]?.misses == 3)
    }

    @Test func srsIntervalsAndQuoteMatcherWork() {
        let now: Int64 = 1_700_000_000_000
        let s1 = SRS.reviewCard(prev: nil, rating: .good, now: now)
        #expect(s1.level == 1)
        #expect(s1.nextDueAt == now + SRS.dayMs)

        let s2 = SRS.reviewCard(prev: s1, rating: .good, now: now)
        #expect(s2.level == 2)
        #expect(s2.nextDueAt == now + 3 * SRS.dayMs)

        let sAgain = SRS.reviewCard(prev: s2, rating: .again, now: now)
        #expect(sAgain.level == 0)
        #expect(sAgain.misses == 1)

        let para = "Since the early 2010s, however, a growing number of cities—large and small—have begun to see these surfaces."
        let ranges = QuoteMatcher.findQuoteRanges(paragraphEn: para, quote: "early 2010s...cities-large and small")
        #expect(ranges.count == 2)
    }

    @MainActor
    @Test func storeExamLifecycleAbandonAndResetClearEverything() async throws {
        let tempURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("ielts-lifecycle-test-\(UUID().uuidString).json")
        defer { try? FileManager.default.removeItem(at: tempURL) }

        let p = samplePassage(id: "2026-11-19", answer: "TRUE")
        var initial = Doc.empty()
        initial.passages = [p]
        initial.settings.apiKey = "sk-keep-me"

        let store = DocStore(storageURL: tempURL)
        store.applyImport(initial, mode: .replace)
        #expect(store.allPassages.count == 1)

        store.startOrResumeExam(passageId: p.id)
        store.setAnswer(passageId: p.id, questionNumber: 1, value: "TRUE")
        store.toggleFlag(passageId: p.id, questionNumber: 1)
        let record = store.submitExam(passage: p)
        #expect(record?.correct == 1)
        #expect(ParaphraseExtractor.extractParaphrases(passages: store.allPassages, progress: store.doc.progress).count == 1)

        // Start retake then abandon
        store.startOrResumeExam(passageId: p.id)
        store.setAnswer(passageId: p.id, questionNumber: 1, value: "FALSE")
        store.abandonActiveAttempt(passageId: p.id)
        #expect(store.progress(for: p.id).active == nil)
        #expect(store.progress(for: p.id).attempts.count == 1)

        // Reset clears EVERYTHING (passages, progress, highlights, vocab, paraphrases) except settings
        await store.resetAllData()
        #expect(store.allPassages.isEmpty)
        #expect(store.doc.progress.isEmpty)
        #expect(store.doc.highlights.isEmpty)
        #expect(store.doc.vocabSrs.isEmpty)
        #expect(store.doc.settings.apiKey == "sk-keep-me")

        // Reloading from disk must remain completely empty
        let reloaded = DocStore(storageURL: tempURL)
        #expect(reloaded.allPassages.isEmpty)
        #expect(reloaded.doc.progress.isEmpty)
        #expect(reloaded.doc.settings.apiKey == "sk-keep-me")
    }

    @Test func mergeDeduplicatesPassagesRespectsTombstonesAndLatestSettings() {
        let p1 = samplePassage(id: "2026-11-19", answer: "TRUE")
        let p2 = samplePassage(id: "2026-11-20", answer: "FALSE")
        var current = Doc.empty()
        current.passages = [p1, p2]
        current.settings.apiKey = "sk-local-key"
        current.settings.bot.pushTime = "08:00"
        current.settingsUpdatedAt = 1000
        current.progress["2026-11-19"] = PassageProgress(
            active: nil,
            attempts: [
                AttemptRecord(
                    id: "seed-2026-11-19",
                    completedAt: "2026-11-19",
                    answers: [1: "FALSE"],
                    elapsedSec: nil,
                    correct: 7,
                    total: 9,
                    errorTags: [8: .locate]
                )
            ]
        )

        var incoming = Doc.empty()
        incoming.passages = [p1]
        incoming.deletedPassages = ["2026-11-20": 2500]
        incoming.settings.bot.pushTime = "21:30"
        incoming.settings.bot.chatId = "tg-chat-888"
        incoming.settingsUpdatedAt = 3000
        incoming.progress["2026-11-19"] = PassageProgress(
            active: ActiveAttempt(answers: [1: "FALSE", 2: "TRUE"], flags: [2], elapsedSec: 30),
            attempts: [
                AttemptRecord(
                    id: "seeded-2026-11-19",
                    completedAt: "2026-11-19",
                    answers: [1: "FALSE"],
                    elapsedSec: nil,
                    correct: 7,
                    total: 9,
                    errorTags: [9: .paraphrase]
                ),
                AttemptRecord(
                    id: "att-web-2",
                    completedAt: "2026-12-09T15:25:00Z",
                    answers: [1: "FALSE", 2: "TRUE"],
                    elapsedSec: 400,
                    correct: 9,
                    total: 9,
                    errorTags: [:]
                )
            ]
        )

        let merged = DocParser.merge(current: current, incoming: incoming)
        #expect(merged.passages.map(\.id) == ["2026-11-19"])
        #expect(merged.deletedPassages["2026-11-20"] == 2500)
        #expect(merged.settings.bot.pushTime == "21:30")
        #expect(merged.settings.bot.chatId == "tg-chat-888")
        #expect(merged.settings.apiKey == "sk-local-key")
        let entry = merged.progress["2026-11-19"]
        #expect(entry?.attempts.count == 2)
        #expect(entry?.attempts.first?.errorTags[8] == .locate)
        #expect(entry?.attempts.first?.errorTags[9] == .paraphrase)
        #expect(entry?.active?.elapsedSec == 30)
    }

    @Test func parseModelPassageNormalizesCompletionWordLimitAndAlternates() throws {
        let modelJson = """
        {
          "titleEn": "Urban Drainage",
          "titleZh": "城市排水",
          "suggestedMinutes": 20,
          "difficulty": "passage-2",
          "paragraphs": [
            {"label": "A", "en": "Cities rely on drainage.", "zh": "城市依赖排水。"}
          ],
          "groups": [
            {
              "kind": "completion",
              "reuse": false,
              "wordLimit": 3,
              "questions": [
                {
                  "number": 12,
                  "stemEn": "Old drains may _______ in storms.",
                  "answer": "clog and fail",
                  "alternates": ["clog", "clog and fail during intense storms"],
                  "locateParagraph": "A",
                  "locateQuote": "Cities rely on drainage.",
                  "explanation": "A"
                },
                {
                  "number": 13,
                  "stemEn": "Planners use _______.",
                  "answer": "health and income data",
                  "locateParagraph": "A",
                  "locateQuote": "Cities rely on drainage.",
                  "explanation": "A"
                }
              ]
            }
          ],
          "vocab": [],
          "patterns": []
        }
        """

        let parsed = try DocParser.parseModelPassage(from: modelJson, id: "g-test-1", date: "2026-12-12")
        let group = try #require(parsed.groups.first)
        #expect(group.wordLimit == 4)
        #expect(group.questions[0].alternates == ["clog"])
        #expect(Grader.isAnswerCorrect(question: group.questions[1], group: group, given: "health and income data"))
    }

    @Test func paraphraseExtractorAlignsExamplesAndHighlights() throws {
        let p = Passage(
            id: "p-para-align",
            date: "2026-12-12",
            titleEn: "Aligned",
            titleZh: "句对齐",
            difficulty: .passage1,
            paragraphs: [
                Paragraph(
                    label: "A",
                    en: "First sentence stays short. Second sentence relies on tiny crystals that respond quickly.",
                    zh: "第一句很短。第二句依赖微小晶体。而且这些晶体反应很迅速。"
                ),
                Paragraph(
                    label: "B",
                    en: "Birds follow magnetic fields. Their internal compass adjusts smoothly.",
                    zh: "鸟类跟随磁场。它们体内的罗盘平滑校准。"
                )
            ],
            groups: [
                QuestionGroup(
                    kind: .trueFalse,
                    questions: [
                        Question(
                            number: 1,
                            stemEn: "Microscopic crystals react rapidly.",
                            answer: "TRUE",
                            locateParagraph: "A",
                            locateQuote: "tiny crystals that respond quickly",
                            explanation: "microscopic crystals ≈ tiny crystals"
                        ),
                        Question(
                            number: 2,
                            stemEn: "Inner compass resets gently.",
                            answer: "TRUE",
                            locateParagraph: "B",
                            locateQuote: "internal compass adjusts smoothly",
                            explanation: "inner compass ≈ internal compass"
                        )
                    ]
                )
            ]
        )

        let progress: [String: PassageProgress] = [
            p.id: PassageProgress(
                active: nil,
                attempts: [
                    AttemptRecord(id: "a1", completedAt: "2026-12-12", answers: [1: "TRUE"], elapsedSec: nil, correct: 1, total: 2, errorTags: [:])
                ]
            )
        ]

        let items = ParaphraseExtractor.extractParaphrases(passages: [p], progress: progress)
        #expect(items.count == 2)

        #expect(items[0].exampleEn == "Second sentence relies on tiny crystals that respond quickly.")
        #expect(items[0].exampleZh?.contains("第二句依赖微小晶体") == true)
        #expect(items[0].exampleZh?.contains("而且这些晶体反应很迅速") == true)

        #expect(items[1].exampleEn == "Their internal compass adjusts smoothly.")
        #expect(items[1].exampleZh == "它们体内的罗盘平滑校准。")

        let sentence = try #require(items[0].exampleEn)
        let ranges = ParaphraseExtractor.highlightRanges(in: sentence, passageExpr: items[0].passageExpr)
        #expect(ranges.count == 1)
        #expect(String(sentence[ranges[0]]) == "tiny crystals")
    }

    @Test func mergeDropsZombieActiveRegradesAnswersAndModelCleansStrayOptions() throws {
        let fixedPassage = Passage(
            id: "g-2026-12-04-fa2ac60e",
            date: "2026-12-04",
            titleEn: "Urban Climate",
            titleZh: "城市气候",
            difficulty: .passage2,
            paragraphs: [Paragraph(label: "A", en: "Alpha.", zh: "甲")],
            groups: [
                QuestionGroup(
                    kind: .completion,
                    wordLimit: 3,
                    questions: [
                        Question(number: 13, stemEn: "Use _______ data.", answer: "health and income")
                    ]
                )
            ]
        )

        var remoteDoc = Doc.empty()
        remoteDoc.passages = [fixedPassage]
        remoteDoc.progress["g-2026-12-04-fa2ac60e"] = PassageProgress(
            active: nil,
            attempts: [
                AttemptRecord(
                    id: "att-3503692a",
                    completedAt: "2026-12-12T12:13:17Z",
                    answers: [13: "health and income"],
                    elapsedSec: 900,
                    correct: 1,
                    total: 1
                )
            ],
            activeClearedAt: "2026-12-12T12:13:17Z"
        )
        remoteDoc.progress["p-abandoned"] = PassageProgress(
            active: nil,
            attempts: [],
            activeClearedAt: "2026-12-12T12:20:00Z"
        )

        var staleClient = Doc.empty()
        staleClient.progress["g-2026-12-04-fa2ac60e"] = PassageProgress(
            active: ActiveAttempt(
                answers: [13: "old"],
                flags: [],
                elapsedSec: 516,
                startedAt: "2026-12-12T11:56:53Z"
            ),
            attempts: [
                AttemptRecord(
                    id: "att-3503692a",
                    completedAt: "2026-12-12T12:13:17Z",
                    answers: [13: "health and income"],
                    elapsedSec: 900,
                    correct: 0,
                    total: 1
                )
            ]
        )
        staleClient.progress["p-abandoned"] = PassageProgress(
            active: ActiveAttempt(answers: [:], flags: [], elapsedSec: 30, startedAt: "2026-12-12T12:10:00Z"),
            attempts: []
        )

        let merged = DocParser.merge(current: remoteDoc, incoming: staleClient)
        #expect(merged.progress["g-2026-12-04-fa2ac60e"]?.active == nil)
        #expect(merged.progress["g-2026-12-04-fa2ac60e"]?.attempts.first?.correct == 1)
        #expect(merged.progress["p-abandoned"]?.active == nil)

        let dirtyJson = """
        {
          "titleEn": "T",
          "titleZh": "测",
          "suggestedMinutes": 20,
          "difficulty": "passage-1",
          "paragraphs": [{"label": "A", "en": "Text.", "zh": "文。"}],
          "groups": [
            {
              "kind": "true-false",
              "reuse": false,
              "options": [{"id": "TRUE", "en": "TRUE", "zh": ""}],
              "questions": [
                {"number": 1, "stemEn": "S1", "answer": "TRUE", "alternates": ["true", " True "], "locateParagraph": "A", "locateQuote": "Text.", "explanation": "A"}
              ]
            }
          ],
          "vocab": [],
          "patterns": []
        }
        """
        let cleaned = try DocParser.parseModelPassage(from: dirtyJson, id: "g-clean", date: "2026-12-12")
        #expect(cleaned.groups[0].options == nil)
        #expect(cleaned.groups[0].questions[0].alternates == nil)
    }

    @Test func aiClientNormalizesBaseURLVariants() {
        #expect(AIClient.endpointURL(apiBase: "https://slb-v1.api.fan", kind: .responses)?.absoluteString == "https://slb-v1.api.fan/v1/responses")
        #expect(AIClient.endpointURL(apiBase: "https://slb-v1.api.fan/", kind: .chat)?.absoluteString == "https://slb-v1.api.fan/v1/chat/completions")
        #expect(AIClient.endpointURL(apiBase: "https://slb-v1.api.fan/v1", kind: .responses)?.absoluteString == "https://slb-v1.api.fan/v1/responses")
        #expect(AIClient.endpointURL(apiBase: "https://slb-v1.api.fan/v1/responses", kind: .chat)?.absoluteString == "https://slb-v1.api.fan/v1/chat/completions")
        #expect(AIClient.endpointURL(apiBase: "https://api.example.com/v1beta/openai", kind: .chat)?.absoluteString == "https://api.example.com/v1beta/openai/chat/completions")
    }

    @Test func settingsReasoningEffortAndCleanModelIdsWork() throws {
        let legacyJson = """
        {
          "schemaVersion": 2,
          "settings": {
            "apiBase": "https://generativelanguage.googleapis.com/v1beta/openai",
            "model": "gemini-2.5-flash",
            "apiMode": "chat"
          }
        }
        """.data(using: .utf8)!
        let parsedLegacy = try DocParser.parseDoc(from: legacyJson)
        #expect(parsedLegacy.settings.reasoningEffort == .auto)

        var updated = parsedLegacy
        updated.settings.reasoningEffort = .high
        let encoded = try JSONEncoder().encode(updated)
        let roundTrip = try DocParser.parseDoc(from: encoded)
        #expect(roundTrip.settings.reasoningEffort == .high)

        let cleaned = AIClient.cleanModelIds([
            "models/gemini-flash-latest",
            "models/gemini-4-hydrogen",
            "models/text-embedding-004",
            "imagen-3.0-generate-002",
            "gemini-3-pro-image-preview",
            "lyria-3-pro-preview",
            "gemini-3.8-live",
            "gemini-flash-latest"
        ])
        #expect(cleaned == ["gemini-4-hydrogen", "gemini-flash-latest"])

        let curlText = """
        curl "https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent" \\
          -H 'Content-Type: application/json' \\
          -H 'X-goog-api-key: AQ.FakeGoogleKey12345'
        """
        #expect(AIClient.sanitizeApiKey(curlText) == "AQ.FakeGoogleKey12345")
        #expect(AIClient.sanitizeApiKey("Authorization: Bearer sk-bearer-xyz\n") == "sk-bearer-xyz")
    }

    @MainActor
    @Test func selectableOptionsAndSaveElapsedWork() {
        var passage = samplePassage(id: "p-opt", answer: "YES")
        passage.paragraphs = [
            Paragraph(label: "A", en: "First paragraph.", zh: ""),
            Paragraph(label: "B", en: "Second paragraph.", zh: "")
        ]
        let yesNoGroup = QuestionGroup(
            kind: .yesNo,
            reuse: false,
            options: nil,
            questions: [Question(number: 1, stemEn: "Claim 1", answer: "YES")]
        )
        let tfGroup = QuestionGroup(
            kind: .trueFalse,
            reuse: false,
            options: nil,
            questions: [Question(number: 2, stemEn: "Claim 2", answer: "TRUE")]
        )
        let infoGroup = QuestionGroup(
            kind: .information,
            reuse: true,
            options: nil,
            questions: [Question(number: 3, stemEn: "Info 3", answer: "A")]
        )
        passage.groups = [yesNoGroup, tfGroup, infoGroup]

        #expect(Instructions.selectableOptions(for: yesNoGroup, passage: passage).map(\.id) == ["YES", "NO", "NOT GIVEN"])
        #expect(Instructions.selectableOptions(for: tfGroup, passage: passage).map(\.id) == ["TRUE", "FALSE", "NOT GIVEN"])
        #expect(Instructions.selectableOptions(for: infoGroup, passage: passage).map(\.id) == ["A", "B"])

        var doc = Doc.empty()
        doc.passages = [passage]
        let store = DocStore(inMemoryDoc: doc)
        store.startOrResumeExam(passageId: passage.id)
        store.saveElapsed(passageId: passage.id, elapsedSec: 42)
        #expect(store.progress(for: passage.id).active?.elapsedSec == 42)

        store.setAnswer(passageId: passage.id, questionNumber: 1, value: "YES", elapsedSec: 55)
        #expect(store.progress(for: passage.id).active?.elapsedSec == 55)

        let record = store.submitExam(passage: passage, elapsedSec: 63)
        #expect(record?.elapsedSec == 63)
        #expect(record?.answers[1] == "YES")
    }

    @Test func mergePreservesAndBackfillsOptionTranslations() {
        var stale = Doc.empty()
        let stalePassage = Passage(
            id: "p-trans",
            date: "2026-11-20",
            titleEn: "Magnetic Sense",
            titleZh: "磁感应",
            suggestedMinutes: 20,
            difficulty: .passage2,
            paragraphs: [Paragraph(label: "A", en: "Para A.", zh: "甲")],
            groups: [
                QuestionGroup(
                    kind: .headings,
                    reuse: false,
                    options: [QuestionOption(id: "i", en: "Heading one", zh: "")],
                    questions: [Question(number: 1, stemEn: "Paragraph A", stemZh: "", answer: "i")]
                ),
                QuestionGroup(
                    kind: .choice,
                    reuse: false,
                    questions: [
                        Question(
                            number: 2,
                            stemEn: "Why?",
                            stemZh: "",
                            options: [
                                QuestionOption(id: "A", en: "Reason A", zh: ""),
                                QuestionOption(id: "B", en: "Reason B", zh: "")
                            ],
                            answer: "A"
                        )
                    ]
                )
            ],
            vocab: [],
            patterns: []
        )
        stale.passages = [stalePassage]

        var rich = Doc.empty()
        let richPassage = Passage(
            id: "p-trans",
            date: "2026-11-20",
            titleEn: "Magnetic Sense",
            titleZh: "磁感应",
            suggestedMinutes: 20,
            difficulty: .passage2,
            paragraphs: [Paragraph(label: "A", en: "Para A.", zh: "甲")],
            groups: [
                QuestionGroup(
                    kind: .headings,
                    reuse: false,
                    options: [QuestionOption(id: "i", en: "Heading one", zh: "标题一")],
                    questions: [Question(number: 1, stemEn: "Paragraph A", stemZh: "A 段", answer: "i")]
                ),
                QuestionGroup(
                    kind: .choice,
                    reuse: false,
                    questions: [
                        Question(
                            number: 2,
                            stemEn: "Why?",
                            stemZh: "为什么？",
                            options: [
                                QuestionOption(id: "A", en: "Reason A", zh: "原因 A"),
                                QuestionOption(id: "B", en: "Reason B", zh: "原因 B")
                            ],
                            answer: "A"
                        )
                    ]
                )
            ],
            vocab: [],
            patterns: []
        )
        rich.passages = [richPassage]

        let merged = DocParser.merge(current: stale, incoming: rich)
        let p = merged.passages.first
        #expect(p?.groups[0].options?.first?.zh == "标题一")
        #expect(p?.groups[0].questions[0].stemZh == "A 段")
        #expect(p?.groups[1].questions[0].stemZh == "为什么？")
        #expect(p?.groups[1].questions[0].options?[0].zh == "原因 A")
        #expect(p?.groups[1].questions[0].options?[1].zh == "原因 B")
    }

    @Test func providerDetectionOpenAIPreservationAndSelectableAttributedStringWork() throws {
        #expect(AIClient.detectProvider(apiBase: "https://generativelanguage.googleapis.com/v1beta/openai") == .gemini)
        #expect(AIClient.detectProvider(apiBase: "https://api.openai.com") == .openai)
        #expect(AIClient.detectProvider(apiBase: "https://api.anthropic.com/v1/messages") == .anthropic)
        #expect(AIClient.detectProvider(apiBase: "https://www.packyapi.ai/v1") == .custom)

        #expect(AIClient.sanitizeApiKey("curl https://api.anthropic.com/v1/messages -H 'x-api-key: sk-ant-ios-9'") == "sk-ant-ios-9")

        let openaiJson = """
        {
          "schemaVersion": 2,
          "settings": {
            "apiBase": "https://api.openai.com/v1",
            "model": "gpt-4.1"
          }
        }
        """.data(using: .utf8)!
        let parsedOpenAI = try DocParser.parseDoc(from: openaiJson)
        #expect(parsedOpenAI.settings.apiBase == "https://api.openai.com/v1")
        #expect(parsedOpenAI.settings.model == "gpt-4.1")

        let text = "Urban farming improves local food resilience."
        let attr = PassageTextBuilder.buildNSAttributedParagraph(
            text: text,
            highlights: [PassageHighlight(id: "h1", paragraphLabel: "A", start: 0, end: 5, color: .yellow)],
            evidenceRanges: [],
            vocabList: [
                Vocab(
                    word: "resilience",
                    ipa: "",
                    pos: "n.",
                    glossZh: "韧性",
                    otherSenses: "",
                    collocations: "",
                    usage: "",
                    exampleEn: "",
                    exampleZh: ""
                )
            ],
            showVocabMarks: true,
            fontSize: 18
        )
        #expect(attr.string == text)
        let bg = attr.attribute(.backgroundColor, at: 1, effectiveRange: nil)
        let link = attr.attribute(.link, at: text.count - 3, effectiveRange: nil) as? URL
        #expect(bg != nil)
        #expect(link?.absoluteString == "ielts-vocab://resilience")
    }

    @MainActor
    @Test func selectablePassageTextViewMeasuresFullMultiLineHeightAndAppSupportsChineseMenu() {
        let longText = Array(
            repeating: "Over the past two decades, transnational pop idols have reshaped media ecosystems across East Asia through multilingual fan mobilization and digital platforms.",
            count: 3
        ).joined(separator: " ")
        let attr = PassageTextBuilder.buildNSAttributedParagraph(
            text: longText,
            highlights: [],
            evidenceRanges: [],
            vocabList: [],
            showVocabMarks: false,
            fontSize: 18
        )
        let host = UIHostingController(
            rootView: SelectablePassageTextView(attributedText: attr, onSelectVocab: nil)
                .frame(maxWidth: .infinity, alignment: .leading)
        )
        let size = host.sizeThatFits(in: CGSize(width: 330, height: CGFloat.greatestFiniteMagnitude))
        #expect(size.height > 150)

        let appBundle = Bundle(for: DocStore.self)
        #expect(appBundle.developmentLocalization == "zh-Hans")
        let localizations = appBundle.object(forInfoDictionaryKey: "CFBundleLocalizations") as? [String] ?? []
        #expect(localizations.contains("zh-Hans"))
    }

    @Test func aiProviderProfilesPersistAcrossSwitchingAndMerge() throws {
        var settings = Settings.default()
        settings.switchAIProvider(to: .gemini)
        var gemini = settings.aiProfile
        gemini.apiBase = AIProvider.gemini.defaultBase
        gemini.model = "gemini-2.5-flash"
        gemini.apiKey = "AIza-ios-gemini"
        gemini.reasoningEffort = .low
        settings.saveAIProfile(gemini)

        settings.switchAIProvider(to: .custom)
        #expect(settings.activeAIProvider == .custom)
        #expect(settings.apiKey == "")
        #expect(settings.providerProfiles[AIProvider.gemini.rawValue]?.apiKey == "AIza-ios-gemini")

        var custom = settings.aiProfile
        custom.apiBase = "https://relay.example.com/v1"
        custom.model = "deepseek-r1"
        custom.apiKey = "sk-ios-custom"
        custom.apiMode = .chat
        custom.reasoningEffort = .high
        settings.saveAIProfile(custom)

        settings.switchAIProvider(to: .gemini)
        #expect(settings.activeAIProvider == .gemini)
        #expect(settings.apiKey == "AIza-ios-gemini")
        #expect(settings.model == "gemini-2.5-flash")
        #expect(settings.reasoningEffort == .low)
        #expect(settings.providerProfiles[AIProvider.custom.rawValue]?.apiBase == "https://relay.example.com/v1")
        #expect(settings.providerProfiles[AIProvider.custom.rawValue]?.model == "deepseek-r1")
        #expect(settings.providerProfiles[AIProvider.custom.rawValue]?.apiKey == "sk-ios-custom")

        // Legacy JSON without providerProfiles seeds inferred provider
        let legacyJson = """
        {
          "schemaVersion": 2,
          "settingsUpdatedAt": 1000,
          "settings": {
            "apiBase": "https://generativelanguage.googleapis.com/v1beta/openai",
            "model": "gemini-2.5-pro",
            "apiKey": "AIza-legacy-ios"
          }
        }
        """.data(using: .utf8)!
        let legacyDoc = try DocParser.parseDoc(from: legacyJson)
        #expect(legacyDoc.settings.activeAIProvider == .gemini)
        #expect(legacyDoc.settings.providerProfiles["gemini"]?.apiKey == "AIza-legacy-ios")

        // Merge with newer doc switched to empty custom provider keeps gemini slot intact and does not leak key
        var newer = Doc.empty()
        newer.settingsUpdatedAt = 2000
        newer.settings.switchAIProvider(to: .custom)
        var newerCustom = newer.settings.aiProfile
        newerCustom.apiBase = "https://relay.example.com/v1"
        newerCustom.model = "custom-v1"
        newerCustom.apiKey = ""
        newer.settings.saveAIProfile(newerCustom)

        let merged = DocParser.merge(current: legacyDoc, incoming: newer)
        #expect(merged.settings.activeAIProvider == .custom)
        #expect(merged.settings.apiKey == "")
        #expect(merged.settings.providerProfiles["gemini"]?.apiKey == "AIza-legacy-ios")
        #expect(merged.settings.providerProfiles["custom"]?.model == "custom-v1")
    }

    @Test func modelPassageParserHandlesMissingParagraphLabelsAndNoisyCustomJson() throws {
        let noisyResponse = """
        <think>
        Drafting thoughts with {braces}
        </think>
        ```json
        {
          "passage": {
            "title": "Biomimicry in Rail",
            "difficulty": "Passage 2",
            "paragraphs": [
              {"en": "Engineers studied kingfisher beaks.", "zh": "工程师研究了翠鸟的喙。",},
              "Paragraph B: The redesigned nose reduced tunnel boom."
            ],
            "groups": [
              {
                "kind": "tfng",
                "questions": [
                  {
                    "number": "1",
                    "stem": "The beak inspired train design.",
                    "answer": "TRUE",
                    "locateParagraph": "Paragraph A",
                    "locateQuote": "Engineers studied kingfisher beaks.",
                  }
                ]
              }
            ],
            "vocab": [{"word": "aerodynamics", "meaning": "空气动力学"}]
          }
        }
        ```
        """

        let parsed = try DocParser.parseModelPassage(from: noisyResponse, id: "g-ios-test", date: "2026-12-15")
        #expect(parsed.difficulty == .passage2)
        #expect(parsed.titleEn == "Biomimicry in Rail")
        #expect(parsed.paragraphs.map(\.label) == ["A", "B"])
        #expect(parsed.paragraphs[1].en == "The redesigned nose reduced tunnel boom.")
        #expect(parsed.groups.first?.kind == .trueFalse)
        #expect(parsed.groups.first?.questions.first?.locateParagraph == "A")
        #expect(parsed.vocab.first?.glossZh == "空气动力学")
    }

    @Test
    func settingsAIRouteDefaultsAndDecodes() throws {
        let legacyJSON = """
        {
            "fontSize": "md",
            "accent": "uk",
            "apiBase": "https://api.openai.com/v1",
            "model": "gpt-5.4",
            "apiKey": "",
            "apiMode": "auto",
            "reasoningEffort": "medium",
            "bot": { "enabled": false, "pushTime": "09:00", "dailyTarget": 1 }
        }
        """
        let legacyData = Data(legacyJSON.utf8)
        let decodedLegacy = try JSONDecoder().decode(Settings.self, from: legacyData)
        #expect(decodedLegacy.aiRoute == .auto)

        let directDoc = try DocParser.parseDoc(from: Data(#"{"settings":{"aiRoute":"direct"}}"#.utf8))
        #expect(directDoc.settings.aiRoute == .direct)

        let invalidDoc = try DocParser.parseDoc(from: Data(#"{"settings":{"aiRoute":"unknown-mode"}}"#.utf8))
        #expect(invalidDoc.settings.aiRoute == .auto)
    }

    @Test
    func resolveAIRouteHandlesAutoDirectAndCloudModes() {
        let ready = CloudSyncConfig(enabled: true, endpoint: "https://sync.example.com", token: "tok", lastRevision: nil, lastSyncedAt: nil)
        let disabled = CloudSyncConfig(enabled: false, endpoint: "https://sync.example.com", token: "tok", lastRevision: nil, lastSyncedAt: nil)

        var settings = Settings.default()

        settings.aiRoute = .auto
        #expect(CloudSyncService.resolveAIRoute(config: ready, settings: settings).viaCloud == true)
        #expect(CloudSyncService.resolveAIRoute(config: disabled, settings: settings).viaCloud == false)
        #expect(CloudSyncService.resolveAIRoute(config: disabled, settings: settings).blockedReason == nil)

        settings.aiRoute = .direct
        let directWithCloud = CloudSyncService.resolveAIRoute(config: ready, settings: settings)
        #expect(directWithCloud.viaCloud == false)
        #expect(directWithCloud.blockedReason == nil)

        settings.aiRoute = .cloud
        let cloudReady = CloudSyncService.resolveAIRoute(config: ready, settings: settings)
        #expect(cloudReady.viaCloud == true)
        #expect(cloudReady.blockedReason == nil)

        let cloudBlocked = CloudSyncService.resolveAIRoute(config: disabled, settings: settings)
        #expect(cloudBlocked.viaCloud == true)
        #expect(cloudBlocked.blockedReason != nil)
    }

    @Test
    func aiClientRecordsAndClearsDiagnosticLogs() async {
        AIClient.clearLogs()
        #expect(AIClient.getRecentLogs().isEmpty)

        var settings = Settings.default()
        settings.switchAIProvider(to: .custom)
        var profile = settings.aiProfile
        profile.apiBase = "https://api.example.com/v1"
        profile.model = "gpt-5.4"
        profile.apiKey = ""
        settings.saveAIProfile(profile)

        do {
            _ = try await AIClient.testConnection(settings: settings)
            Issue.record("Expected missingApiKey error")
        } catch {
            // Expected
        }

        let logs = AIClient.getRecentLogs()
        #expect(logs.contains(where: { $0.event == "missing_api_key" && $0.isError }))

        AIClient.clearLogs()
        #expect(AIClient.getRecentLogs().isEmpty)
    }
}
