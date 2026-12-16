import { useRef, useState } from "react";
import btnStyles from "../../components/Components.module.css";
import { DownloadIcon, UploadIcon } from "../../components/Icons.tsx";
import { mergeDoc, summarizeDoc, type DocImportMode, type DocImportSummary } from "../../core/merge.ts";
import { exportDocJson, parseImportJson, serializeDocJson } from "../../services/storage.ts";
import type { Action } from "../../store/reducer.ts";
import type { Doc } from "../../types/domain.ts";
import styles from "../generator/ModalForm.module.css";

export function DataBackupSection({
  doc,
  cloudEnabled,
  dispatch,
  resetAllData,
  onToast,
}: {
  doc: Doc;
  cloudEnabled: boolean;
  dispatch: (action: Action) => void;
  resetAllData: (opts?: { clearCloud?: boolean }) => Promise<void>;
  onToast: (text: string, tone?: "neutral" | "success" | "error") => void;
}) {
  const [confirmReset, setConfirmReset] = useState(false);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [pendingImport, setPendingImport] = useState<{
    doc: Doc;
    summary: DocImportSummary;
    source: string;
  } | null>(null);
  const [importMode, setImportMode] = useState<DocImportMode>("merge");

  const fileRef = useRef<HTMLInputElement>(null);

  function prepareImport(text: string, source: string) {
    try {
      const parsed = parseImportJson(text);
      const summary = summarizeDoc(parsed);
      setPendingImport({ doc: parsed, summary, source });
      setShowPasteBox(false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "导入失败", "error");
    }
  }

  function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    void file.text().then((text) => {
      prepareImport(text, file.name);
    });
  }

  function handleConfirmImport() {
    if (!pendingImport) return;
    let base: Doc;
    if (importMode === "merge") {
      const cleanedDeleted = { ...doc.deletedPassages };
      for (const p of pendingImport.doc.passages) {
        delete cleanedDeleted[p.id];
      }
      base = mergeDoc({ ...doc, deletedPassages: cleanedDeleted }, pendingImport.doc);
    } else {
      base = pendingImport.doc;
    }
    dispatch({ type: "replaceDoc", doc: base });
    setPendingImport(null);
    setPasteText("");
    onToast(importMode === "merge" ? "已合并导入" : "已覆盖导入", "success");
  }

  async function handleCopyJson() {
    try {
      await navigator.clipboard.writeText(serializeDocJson(doc));
      onToast("已复制 JSON", "success");
    } catch {
      onToast("复制失败", "error");
    }
  }

  async function handleReset(clearCloud: boolean) {
    await resetAllData({ clearCloud });
    setConfirmReset(false);
    onToast(clearCloud ? "本地与云端已清空" : "本地数据已清空");
  }

  return (
    <section className={styles.section}>
      <h3 className={styles.sectionTitle}>数据</h3>

      <div className={styles.btnStack}>
        <button
          type="button"
          className={btnStyles.btnSecondary}
          onClick={() => fileRef.current?.click()}
        >
          <UploadIcon size={15} />
          导入文件
        </button>

        <button
          type="button"
          className={btnStyles.btnSecondary}
          onClick={() => setShowPasteBox((v) => !v)}
        >
          {showPasteBox ? "收起粘贴" : "粘贴导入"}
        </button>

        <button
          type="button"
          className={btnStyles.btnSecondary}
          onClick={() => {
            exportDocJson(doc);
            onToast("已导出 JSON", "success");
          }}
        >
          <DownloadIcon size={15} />
          导出
        </button>

        <button type="button" className={btnStyles.btnSecondary} onClick={() => void handleCopyJson()}>
          复制
        </button>

        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={handleImportFile}
        />
      </div>

      {showPasteBox ? (
        <div>
          <textarea
            className={styles.pasteArea}
            placeholder="粘贴备份 JSON…"
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
          />
          <div className={styles.btnStack} style={{ marginTop: 8 }}>
            <button
              type="button"
              className={btnStyles.btnPrimary}
              disabled={!pasteText.trim()}
              onClick={() => prepareImport(pasteText, "剪贴板文本")}
            >
              解析预览
            </button>
            <button
              type="button"
              className={btnStyles.btnSecondary}
              onClick={() => {
                setShowPasteBox(false);
                setPasteText("");
              }}
            >
              取消
            </button>
          </div>
        </div>
      ) : null}

      {pendingImport ? (
        <div className={styles.importPreview}>
          <div className={styles.rowBetween}>
            <strong style={{ fontSize: 13 }}>导入预览（{pendingImport.source}）</strong>
            <button type="button" className={styles.hint} onClick={() => setPendingImport(null)}>
              取消
            </button>
          </div>

          <div className={styles.importStats}>
            <span>
              有进度文章：<span className={styles.importStatVal}>{pendingImport.summary.passageWithProgressCount} 篇</span>
            </span>
            <span>
              作答轮次：<span className={styles.importStatVal}>{pendingImport.summary.totalAttemptsCount} 次</span>
            </span>
            <span>
              文章数：<span className={styles.importStatVal}>{pendingImport.summary.passagesCount} 篇</span>
            </span>
            <span>
              荧光标注：<span className={styles.importStatVal}>{pendingImport.summary.highlightCount} 条</span>
            </span>
          </div>

          <div className={styles.chipRow}>
            <button
              type="button"
              className={importMode === "merge" ? `${styles.chip} ${styles.chipActive}` : styles.chip}
              onClick={() => setImportMode("merge")}
            >
              智能合并
            </button>
            <button
              type="button"
              className={importMode === "replace" ? `${styles.chip} ${styles.chipActive}` : styles.chip}
              onClick={() => setImportMode("replace")}
            >
              完全覆盖
            </button>
          </div>

          <button type="button" className={btnStyles.btnPrimary} onClick={handleConfirmImport}>
            确认导入
          </button>
        </div>
      ) : null}

      <div style={{ marginTop: 12 }}>
        {!confirmReset ? (
          <button type="button" className={btnStyles.btnDanger} onClick={() => setConfirmReset(true)}>
            清空数据
          </button>
        ) : (
          <div className={styles.btnStack}>
            <button type="button" className={btnStyles.btnDanger} onClick={() => void handleReset(false)}>
              {cloudEnabled ? "仅清空本地" : "确认清空"}
            </button>
            {cloudEnabled ? (
              <button type="button" className={btnStyles.btnDanger} onClick={() => void handleReset(true)}>
                清空本地与云端
              </button>
            ) : null}
            <button type="button" className={btnStyles.btnSecondary} onClick={() => setConfirmReset(false)}>
              取消
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
