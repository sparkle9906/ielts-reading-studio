import { useMemo } from "react";
import { clearLocalAILogs, type AILogEntry } from "../../services/aiClient.ts";
import styles from "../generator/ModalForm.module.css";

function formatLogsText(logs: AILogEntry[]): string {
  return logs
    .map((entry) => `[${entry.ts}] [${entry.level.toUpperCase()}] ${entry.event} ${JSON.stringify(entry.detail)}`)
    .join("\n");
}

export function AILogPanel({
  logSource,
  localLogs,
  cloudLogs,
  loadingCloudLogs,
  cloudLogsError,
  onSelectSource,
  onRefreshCloud,
  onToast,
}: {
  logSource: "local" | "cloud";
  localLogs: AILogEntry[];
  cloudLogs: AILogEntry[];
  loadingCloudLogs: boolean;
  cloudLogsError: string | null;
  onSelectSource: (source: "local" | "cloud") => void;
  onRefreshCloud: () => void;
  onToast: (text: string, tone?: "neutral" | "success" | "error") => void;
}) {
  const activeLogs = logSource === "cloud" ? cloudLogs : localLogs;
  const displayedLogs = useMemo(() => [...activeLogs].reverse(), [activeLogs]);

  async function handleCopyLogs() {
    if (activeLogs.length === 0) return;
    try {
      await navigator.clipboard.writeText(formatLogsText(activeLogs));
      onToast("已复制诊断日志", "success");
    } catch {
      onToast("复制失败", "error");
    }
  }

  function renderBody() {
    if (logSource === "cloud" && cloudLogsError) {
      return <div className={styles.statusErr}>{cloudLogsError}</div>;
    }
    if (displayedLogs.length === 0) {
      return (
        <div className={styles.hint} style={{ padding: "6px 0" }}>
          暂无{logSource === "cloud" ? "云端转发" : "本地直连"}请求日志
        </div>
      );
    }
    return (
      <div className={styles.logList}>
        {displayedLogs.map((entry, idx) => (
          <div
            key={`${entry.ts}-${entry.event}-${idx}`}
            className={entry.level === "error" ? `${styles.logItem} ${styles.logItemErr}` : styles.logItem}
          >
            <div className={styles.logHead}>
              <span>{entry.event}</span>
              <span className={styles.hint}>{entry.ts.slice(11, 19)}</span>
            </div>
            <div className={styles.logDetail}>{JSON.stringify(entry.detail)}</div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className={styles.logPanel}>
      <div className={styles.rowBetween}>
        <div className={styles.segmented} style={{ flex: 1 }}>
          <button
            type="button"
            className={logSource === "local" ? `${styles.segmentBtn} ${styles.segmentBtnActive}` : styles.segmentBtn}
            onClick={() => onSelectSource("local")}
          >
            本地直连 ({localLogs.length})
          </button>
          <button
            type="button"
            className={logSource === "cloud" ? `${styles.segmentBtn} ${styles.segmentBtnActive}` : styles.segmentBtn}
            onClick={() => {
              onSelectSource("cloud");
              onRefreshCloud();
            }}
          >
            云端转发 ({cloudLogs.length})
          </button>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {logSource === "cloud" ? (
            <button
              type="button"
              className={styles.ghostLinkBtn}
              disabled={loadingCloudLogs}
              onClick={onRefreshCloud}
            >
              {loadingCloudLogs ? "加载…" : "刷新"}
            </button>
          ) : (
            <button
              type="button"
              className={styles.ghostLinkBtn}
              disabled={localLogs.length === 0}
              onClick={() => clearLocalAILogs()}
            >
              清空
            </button>
          )}
          <button
            type="button"
            className={styles.ghostLinkBtn}
            disabled={activeLogs.length === 0}
            onClick={() => void handleCopyLogs()}
          >
            复制
          </button>
        </div>
      </div>

      {renderBody()}
    </div>
  );
}
