import { emptyDoc, parseDoc } from "../core/parse.ts";
import type { Doc } from "../types/domain.ts";

export const STORAGE_KEY = "ielts-reading";

export function loadDoc(): Doc {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyDoc();
    return parseDoc(JSON.parse(raw) as unknown);
  } catch {
    return emptyDoc();
  }
}

export function saveDoc(doc: Doc): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(doc));
    return true;
  } catch {
    return false;
  }
}

export function serializeDocJson(doc: Doc): string {
  return JSON.stringify(doc, null, 2);
}

export function exportDocJson(doc: Doc): void {
  const payload = serializeDocJson(doc);
  const blob = new Blob([payload], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `ielts-reading-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function parseImportJson(text: string): Doc {
  const raw = JSON.parse(text) as unknown;
  if (Array.isArray(raw)) {
    return parseDoc(raw);
  }
  if (typeof raw !== "object" || raw === null) {
    throw new Error("备份文件格式无效：根节点必须是 JSON 对象或题库数组");
  }
  const row = raw as Record<string, unknown>;
  const knownKeys = ["schemaVersion", "passages", "deletedPassages", "progress", "highlights", "vocabSrs", "misses", "generated", "settings", "settingsUpdatedAt", "sessionSize"];
  if (!knownKeys.some((key) => key in row)) {
    throw new Error("JSON 中未识别到有效的学习记录或题库配置");
  }
  return parseDoc(raw);
}

export function importDocJson(text: string): Doc {
  return parseImportJson(text);
}
