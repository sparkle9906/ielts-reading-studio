import audioManifest from "../data/audio-manifest.json" with { type: "json" };
import type { Accent } from "../types/domain.ts";

const MANIFEST_SETS: Record<Accent, Set<string>> = {
  uk: new Set(audioManifest.uk),
  us: new Set(audioManifest.us),
};

let activeAudio: HTMLAudioElement | null = null;

export function wordAudioSlug(word: string): string {
  return word
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function hasLocalAudio(word: string, accent: Accent): boolean {
  const slug = wordAudioSlug(word);
  return Boolean(slug) && MANIFEST_SETS[accent].has(slug);
}

export function canSpeak(): boolean {
  return (
    typeof window !== "undefined" &&
    "speechSynthesis" in window &&
    typeof SpeechSynthesisUtterance !== "undefined"
  );
}

function stopCurrentPlayback(): void {
  if (activeAudio) {
    activeAudio.onended = null;
    activeAudio.onerror = null;
    activeAudio.pause();
    activeAudio.src = "";
    activeAudio = null;
  }
  if (canSpeak()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore synthesis cancel errors
    }
  }
}

function voiceScore(voice: SpeechSynthesisVoice, accent: Accent): number {
  const lang = voice.lang.toLowerCase();
  const targetPrefix = accent === "uk" ? "en-gb" : "en-us";
  if (!lang.startsWith("en")) return -1;

  let score = lang === targetPrefix ? 40 : lang.startsWith(targetPrefix) ? 30 : 10;
  const name = voice.name.toLowerCase();
  if (name.includes("natural") || name.includes("neural")) score += 50;
  if (name.includes("premium") || name.includes("enhanced")) score += 40;
  if (name.includes("google")) score += 25;
  if (accent === "uk" && (name.includes("ryan") || name.includes("daniel") || name.includes("oliver"))) score += 15;
  if (accent === "us" && (name.includes("guy") || name.includes("alex") || name.includes("matthew"))) score += 15;
  return score;
}

function speakWithSynthesis(text: string, accent: Accent): void {
  if (!canSpeak() || !text.trim()) return;
  try {
    const synth = window.speechSynthesis;
    const utterance = new SpeechSynthesisUtterance(text.trim());
    const voices = synth.getVoices();
    const ranked = voices
      .map((voice) => ({ voice, score: voiceScore(voice, accent) }))
      .filter((item) => item.score >= 0)
      .sort((a, b) => b.score - a.score);
    const preferred = ranked[0]?.voice;
    if (preferred) utterance.voice = preferred;
    utterance.lang = preferred?.lang ?? (accent === "uk" ? "en-GB" : "en-US");
    utterance.rate = 0.95;
    synth.speak(utterance);
  } catch {
    // Ignore browser speech synthesis failures
  }
}

function playUrl(url: string, onFallback: () => void): void {
  const audio = new Audio(url);
  activeAudio = audio;
  let settled = false;

  const triggerFallback = () => {
    if (settled) return;
    settled = true;
    if (activeAudio === audio) activeAudio = null;
    onFallback();
  };

  audio.onended = () => {
    settled = true;
    if (activeAudio === audio) activeAudio = null;
  };
  audio.onerror = triggerFallback;

  void audio.play().catch(triggerFallback);
}

export function speakEnglish(text: string, accent: Accent = "uk"): void {
  const cleaned = text.trim();
  if (!cleaned || typeof window === "undefined") return;

  stopCurrentPlayback();

  const slug = wordAudioSlug(cleaned);
  const youdaoUrl = `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(cleaned)}&type=${accent === "uk" ? 1 : 2}`;

  if (slug && MANIFEST_SETS[accent].has(slug)) {
    playUrl(`/audio/${accent}/${slug}.mp3`, () => {
      playUrl(youdaoUrl, () => speakWithSynthesis(cleaned, accent));
    });
    return;
  }

  playUrl(youdaoUrl, () => speakWithSynthesis(cleaned, accent));
}
