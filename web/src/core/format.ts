import type { Difficulty } from "../types/domain.ts";

export function formatTime(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;
  return `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

export function passageName(difficulty: Difficulty): string {
  if (difficulty === "passage-1") return "Passage 1";
  if (difficulty === "passage-2") return "Passage 2";
  return "Passage 3";
}

export function passageShort(difficulty: Difficulty): string {
  if (difficulty === "passage-1") return "P1";
  if (difficulty === "passage-2") return "P2";
  return "P3";
}

export function monthLabel(date: string): string {
  return `${date.slice(0, 4)}.${date.slice(5, 7)}`;
}

export function formatPercent(correct: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((correct / total) * 100);
}

export function formatDateShort(isoOrDate: string): string {
  if (!isoOrDate) return "";
  return isoOrDate.slice(0, 10);
}

export function today(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}
