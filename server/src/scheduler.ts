import type { Passage, Settings } from "../../web/src/types/domain.ts";
import { generateRandomPassage } from "./ai.ts";
import type { CloudStore } from "./store.ts";

export type ScheduledPassageGenerator = (
  settings: Settings,
  existingPassages: Passage[],
) => Promise<Passage>;

function nowInTimezone(tz: string): { dateStr: string; hhmm: string } {
  const now = new Date();
  let safeTz = tz || "Asia/Shanghai";
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: safeTz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(now);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
    const hour = get("hour") === "24" ? "00" : get("hour");
    return {
      dateStr: `${get("year")}-${get("month")}-${get("day")}`,
      hhmm: `${hour}:${get("minute")}`,
    };
  } catch {
    safeTz = "Asia/Shanghai";
    return nowInTimezone(safeTz);
  }
}

export class PushScheduler {
  private readonly store: CloudStore;
  private readonly generator: ScheduledPassageGenerator;
  private timer: NodeJS.Timeout | null = null;
  private pushing = false;
  private lastAttemptDate = "";
  private failCountToday = 0;
  private nextRetryAtMs = 0;
  private lastSeenSettingsUpdatedAt = -1;

  constructor(store: CloudStore, generator: ScheduledPassageGenerator = generateRandomPassage) {
    this.store = store;
    this.generator = generator;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, 30_000);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async tick(nowMs = Date.now()): Promise<void> {
    if (this.pushing) return;
    const state = this.store.getSnapshot();
    const bot = state.doc.settings.bot;
    if (!bot.enabled) return;

    const { dateStr, hhmm } = nowInTimezone(bot.timezone);
    if (state.lastAutoPushDate === dateStr) return;
    if (hhmm < bot.pushTime) return;

    if (
      state.doc.settingsUpdatedAt !== this.lastSeenSettingsUpdatedAt ||
      dateStr !== this.lastAttemptDate
    ) {
      this.lastSeenSettingsUpdatedAt = state.doc.settingsUpdatedAt;
      this.lastAttemptDate = dateStr;
      this.failCountToday = 0;
      this.nextRetryAtMs = 0;
    }

    if (this.failCountToday >= 2 || nowMs < this.nextRetryAtMs) return;

    this.pushing = true;
    try {
      const latest = this.store.getSnapshot();
      const passage = await this.generator(latest.doc.settings, latest.doc.passages);
      await this.store.mutateState((cur) => {
        const nextDeleted = { ...cur.doc.deletedPassages };
        delete nextDeleted[passage.id];
        return {
          ...cur,
          lastAutoPushDate: dateStr,
          doc: {
            ...cur.doc,
            passages: [passage, ...cur.doc.passages.filter((p) => p.id !== passage.id)],
            deletedPassages: nextDeleted,
          },
        };
      });
      this.failCountToday = 0;
      this.nextRetryAtMs = 0;
      console.log(`[Scheduler] Daily passage generated and saved at ${dateStr} ${hhmm} (${passage.id})`);
    } catch (err) {
      this.failCountToday += 1;
      this.nextRetryAtMs = nowMs + 30 * 60_000;
      const rawMsg = err instanceof Error ? err.message : String(err);
      console.error(`[Scheduler] Daily generation failed (${this.failCountToday}/2):`, rawMsg);
    } finally {
      this.pushing = false;
    }
  }
}
