export type AILogFn = (event: string, detail: Record<string, unknown>) => void;

export type AILogEntry = {
  ts: string;
  level: "info" | "error";
  event: string;
  detail: Record<string, unknown>;
};

export function previewSnippet(text: string, headLen = 280, tailLen = 180): string {
  const compact = text.replace(/\s+/g, " ").trim();
  if (compact.length <= headLen + tailLen + 10) return compact;
  return `${compact.slice(0, headLen)} ... ${compact.slice(-tailLen)}`;
}

export function createAILogger(prefix = "[AI]", maxEntries = 80) {
  const entries: AILogEntry[] = [];
  const listeners = new Set<() => void>();

  const notify = () => {
    for (const fn of listeners) fn();
  };

  return {
    record(level: "info" | "error", event: string, detail: Record<string, unknown>) {
      const entry: AILogEntry = {
        ts: new Date().toISOString(),
        level,
        event,
        detail,
      };
      entries.push(entry);
      if (entries.length > maxEntries) entries.shift();
      const line = `${prefix} ${event} ${JSON.stringify(detail)}`;
      if (level === "error") console.error(line);
      else console.log(line);
      notify();
    },
    getLogs(): AILogEntry[] {
      return [...entries];
    },
    clear() {
      entries.length = 0;
      notify();
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
