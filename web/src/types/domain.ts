export type Difficulty = "passage-1" | "passage-2" | "passage-3";

export type QuestionKind =
  | "headings"
  | "information"
  | "features"
  | "yes-no"
  | "true-false"
  | "choice"
  | "completion";

export type Option = { id: string; en: string; zh: string };

export type Question = {
  number: number;
  stemEn: string;
  stemZh: string;
  options?: Option[];
  answer: string;
  alternates?: string[];
  locateParagraph?: string;
  locateQuote?: string;
  explanation: string;
};

export type QuestionGroup = {
  kind: QuestionKind;
  reuse: boolean;
  wordLimit?: number;
  options?: Option[];
  questions: Question[];
};

export type Paragraph = { label: string; en: string; zh: string };

export type Vocab = {
  word: string;
  ipa: string;
  pos: string;
  glossZh: string;
  otherSenses: string;
  collocations: string;
  usage: string;
  exampleEn: string;
  exampleZh: string;
};

export type Pattern = { structure: string; usage: string; quote: string };

export type Passage = {
  id: string;
  date: string;
  titleEn: string;
  titleZh: string;
  suggestedMinutes: number;
  difficulty: Difficulty;
  paragraphs: Paragraph[];
  groups: QuestionGroup[];
  vocab: Vocab[];
  patterns: Pattern[];
};

export type ErrorTag = "locate" | "paraphrase" | "vocab" | "overinfer" | "trap" | "time";

export type AttemptRecord = {
  id: string;
  completedAt: string;
  answers: Record<number, string>;
  elapsedSec: number | null;
  correct: number;
  total: number;
  errorTags: Record<number, ErrorTag>;
};

export type ActiveAttempt = {
  answers: Record<number, string>;
  flags: number[];
  elapsedSec: number;
  startedAt: string;
};

export type PassageProgress = {
  active: ActiveAttempt | null;
  attempts: AttemptRecord[];
  activeClearedAt?: string;
};

export type HighlightColor = "yellow" | "cyan";

export type PassageHighlight = {
  id: string;
  paragraphLabel: string;
  start: number;
  end: number;
  color: HighlightColor;
};

export type VocabSrsState = {
  level: 0 | 1 | 2 | 3;
  correctStreak: number;
  misses: number;
  nextDueAt: number;
  lastReviewedAt: number;
  starred: boolean;
};

export type ApiMode = "auto" | "chat" | "responses";

export type ReasoningEffort = "auto" | "none" | "low" | "medium" | "high";

export type AIProvider = "gemini" | "openai" | "anthropic" | "custom";

export type AIRouteMode = "auto" | "direct" | "cloud";

export type AIProviderProfile = {
  apiBase: string;
  model: string;
  apiKey: string;
  apiMode: ApiMode;
  reasoningEffort: ReasoningEffort;
};

export type Accent = "uk" | "us";

export type BotSettings = {
  enabled: boolean;
  pushTime: string; // "HH:mm"
  timezone: string;
  chatId: string;
};

export type Settings = {
  apiBase: string;
  model: string;
  apiKey: string;
  apiMode: ApiMode;
  reasoningEffort: ReasoningEffort;
  aiProvider?: AIProvider;
  aiRoute?: AIRouteMode;
  providerProfiles?: Partial<Record<AIProvider, AIProviderProfile>>;
  fontSize: "sm" | "md" | "lg";
  showTimer: boolean;
  accent: Accent;
  bot: BotSettings;
};

export type Doc = {
  schemaVersion: 2;
  progress: Record<string, PassageProgress>;
  highlights: Record<string, PassageHighlight[]>;
  vocabSrs: Record<string, VocabSrsState>;
  sessionSize: number;
  settings: Settings;
  settingsUpdatedAt: number;
  passages: Passage[];
  deletedPassages: Record<string, number>;
};
