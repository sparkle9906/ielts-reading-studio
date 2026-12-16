import AVFoundation
import Foundation
import Observation

private struct AudioManifest: Decodable {
    let uk: [String]
    let us: [String]
}

@MainActor
@Observable
final class AudioPlayerService: NSObject, AVAudioPlayerDelegate, AVSpeechSynthesizerDelegate {
    private var ukSet: Set<String> = []
    private var usSet: Set<String> = []
    private var player: AVAudioPlayer?
    private let synthesizer = AVSpeechSynthesizer()
    private var remoteTask: Task<Void, Never>?

    private(set) var playingWord: String?
    private(set) var playingAccent: Accent?

    override init() {
        super.init()
        synthesizer.delegate = self
        loadManifest()
        configureAudioSession()
    }

    private func configureAudioSession() {
        #if os(iOS)
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playback, mode: .spokenAudio, options: [.duckOthers])
        } catch {
            // Non-fatal in simulator or restricted audio states
        }
        #endif
    }

    private func loadManifest() {
        guard let url = Bundle.main.url(forResource: "audio-manifest", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let manifest = try? JSONDecoder().decode(AudioManifest.self, from: data) else {
            return
        }
        ukSet = Set(manifest.uk)
        usSet = Set(manifest.us)
    }

    static func wordAudioSlug(_ word: String) -> String {
        let lower = word.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !lower.isEmpty else { return "" }
        let replaced = lower.replacingOccurrences(of: #"[^a-z0-9]+"#, with: "-", options: .regularExpression)
        return replaced.trimmingCharacters(in: CharacterSet(charactersIn: "-"))
    }

    func hasLocalAudio(for word: String, accent: Accent) -> Bool {
        let slug = Self.wordAudioSlug(word)
        guard !slug.isEmpty else { return false }
        return accent == .uk ? ukSet.contains(slug) : usSet.contains(slug)
    }

    func stop() {
        remoteTask?.cancel()
        remoteTask = nil
        player?.stop()
        player = nil
        if synthesizer.isSpeaking {
            synthesizer.stopSpeaking(at: .immediate)
        }
        playingWord = nil
        playingAccent = nil
    }

    func speak(_ text: String, accent: Accent) {
        let cleaned = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleaned.isEmpty else { return }

        stop()
        playingWord = cleaned
        playingAccent = accent

        #if os(iOS)
        try? AVAudioSession.sharedInstance().setActive(true)
        #endif

        let slug = Self.wordAudioSlug(cleaned)
        if !slug.isEmpty,
           let localUrl = Bundle.main.url(forResource: slug, withExtension: "mp3", subdirectory: "audio/\(accent.rawValue)"),
           playLocalFile(url: localUrl) {
            return
        }

        // Fallback 1: Youdao dictionary online voice (type=1 UK, type=2 US)
        let typeParam = accent == .uk ? 1 : 2
        if let encoded = cleaned.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed),
           let remoteUrl = URL(string: "https://dict.youdao.com/dictvoice?audio=\(encoded)&type=\(typeParam)") {
            remoteTask = Task { [weak self] in
                do {
                    var req = URLRequest(url: remoteUrl)
                    req.timeoutInterval = 6
                    let (data, response) = try await URLSession.shared.data(for: req)
                    try Task.checkCancellation()
                    if let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode),
                       !data.isEmpty,
                       let self,
                       self.playData(data) {
                        return
                    }
                } catch is CancellationError {
                    return
                } catch {
                    // Fall through to system speech synthesizer
                }
                self?.speakWithSynthesizer(cleaned, accent: accent)
            }
            return
        }

        speakWithSynthesizer(cleaned, accent: accent)
    }

    private func playLocalFile(url: URL) -> Bool {
        do {
            let audioPlayer = try AVAudioPlayer(contentsOf: url)
            audioPlayer.delegate = self
            audioPlayer.prepareToPlay()
            player = audioPlayer
            return audioPlayer.play()
        } catch {
            return false
        }
    }

    private func playData(_ data: Data) -> Bool {
        do {
            let audioPlayer = try AVAudioPlayer(data: data)
            audioPlayer.delegate = self
            audioPlayer.prepareToPlay()
            player = audioPlayer
            return audioPlayer.play()
        } catch {
            return false
        }
    }

    private func speakWithSynthesizer(_ text: String, accent: Accent) {
        let utterance = AVSpeechUtterance(string: text)
        let targetLang = accent == .uk ? "en-GB" : "en-US"
        let voices = AVSpeechSynthesisVoice.speechVoices().filter { $0.language.lowercased().hasPrefix("en") }
        let preferred = voices
            .sorted { scoreVoice($0, target: targetLang, accent: accent) > scoreVoice($1, target: targetLang, accent: accent) }
            .first
        utterance.voice = preferred ?? AVSpeechSynthesisVoice(language: targetLang)
        utterance.rate = 0.47
        synthesizer.speak(utterance)
    }

    private func scoreVoice(_ voice: AVSpeechSynthesisVoice, target: String, accent: Accent) -> Int {
        var score = 0
        let lang = voice.language.lowercased()
        if lang == target.lowercased() { score += 40 }
        else if lang.hasPrefix(target.prefix(2).lowercased()) { score += 10 }
        if voice.quality == .enhanced { score += 30 }
        if #available(iOS 16.0, *), voice.quality == .premium { score += 50 }
        let name = voice.name.lowercased()
        if accent == .uk && (name.contains("daniel") || name.contains("oliver") || name.contains("arthur")) { score += 15 }
        if accent == .us && (name.contains("alex") || name.contains("nathan") || name.contains("aaron")) { score += 15 }
        return score
    }

    private func deactivateAudioSession() {
        #if os(iOS)
        try? AVAudioSession.sharedInstance().setActive(false, options: [.notifyOthersOnDeactivation])
        #endif
    }

    nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        Task { @MainActor in
            if self.player === player {
                self.player = nil
                self.playingWord = nil
                self.playingAccent = nil
                self.deactivateAudioSession()
            }
        }
    }

    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        Task { @MainActor in
            if !synthesizer.isSpeaking {
                self.playingWord = nil
                self.playingAccent = nil
                self.deactivateAudioSession()
            }
        }
    }

    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        Task { @MainActor in
            self.deactivateAudioSession()
        }
    }
}
