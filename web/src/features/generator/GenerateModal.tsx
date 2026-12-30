import { useState } from "react";
import btnStyles from "../../components/Components.module.css";
import { Modal } from "../../components/Modal.tsx";
import { passageName } from "../../core/format.ts";
import { KIND_LABELS, QUESTION_KINDS } from "../../core/instructions.ts";
import type { GenerateOptions } from "../../services/aiClient.ts";
import { resolveAIRoute } from "../../services/cloudSync.ts";
import { useStore } from "../../store/useStore.ts";
import type { Difficulty, QuestionKind } from "../../types/domain.ts";
import styles from "./ModalForm.module.css";
import type { GenerateJobState } from "./useGenerateJob.ts";

const TOPIC_PRESETS = ["自然科学", "心理学与认知", "历史与考古", "城市与环境", "语言与文化", "科技发展"];

export function GenerateModal({
  open,
  initialFocusKinds = [],
  job,
  onStart,
  onCancel,
  onReset,
  onClose,
  onOpenSettings,
  onOpenExam,
}: {
  open: boolean;
  initialFocusKinds?: QuestionKind[];
  job: GenerateJobState;
  onStart: (options: GenerateOptions) => void;
  onCancel: () => void;
  onReset: () => void;
  onClose: () => void;
  onOpenSettings: () => void;
  onOpenExam: (id: string) => void;
}) {
  const { doc, cloudConfig, dispatch } = useStore();
  const [difficulty, setDifficulty] = useState<"auto" | Difficulty>("auto");
  const [topic, setTopic] = useState("");
  const [focusKinds, setFocusKinds] = useState<QuestionKind[]>(initialFocusKinds);

  const isRunning = job.status === "running";
  const draft = job.status === "done" ? job.draft : null;
  const route = resolveAIRoute(cloudConfig, doc.settings);
  const missingKey = !route.viaCloud && !doc.settings.apiKey.trim();
  const blockedByCloud = Boolean(route.blockedReason);

  function toggleKind(kind: QuestionKind) {
    setFocusKinds((prev) =>
      prev.includes(kind) ? prev.filter((k) => k !== kind) : prev.length < 3 ? [...prev, kind] : prev,
    );
  }

  function handleGenerate() {
    onStart({
      difficulty: difficulty === "auto" ? undefined : difficulty,
      topic: topic.trim() || undefined,
      focusKinds: focusKinds.length ? focusKinds : undefined,
    });
  }

  function handleClose() {
    if (job.status === "done" || job.status === "error") {
      onReset();
    }
    onClose();
  }

  function renderFooter() {
    if (draft) {
      return (
        <>
          <button type="button" className={btnStyles.btnSecondary} onClick={handleClose}>
            稍后作答
          </button>
          <button
            type="button"
            className={btnStyles.btnPrimary}
            onClick={() => {
              const target = draft;
              dispatch({ type: "beginGenerated", passage: target });
              onReset();
              onClose();
              onOpenExam(target.id);
            }}
          >
            立即开始作答
          </button>
        </>
      );
    }
    if (isRunning) {
      return (
        <>
          <button type="button" className={btnStyles.btnSecondary} onClick={onCancel}>
            取消生成
          </button>
          <button type="button" className={btnStyles.btnPrimary} onClick={handleClose}>
            后台运行 ({job.seconds}s)
          </button>
        </>
      );
    }
    return (
      <>
        <button type="button" className={btnStyles.btnSecondary} onClick={handleClose}>
          关闭
        </button>
        <button
          type="button"
          className={btnStyles.btnPrimary}
          disabled={missingKey || blockedByCloud}
          onClick={handleGenerate}
        >
          {route.viaCloud ? "云端生成" : "本地直连生成"}
        </button>
      </>
    );
  }

  return (
    <Modal open={open} title="AI 定制出题" onClose={handleClose} footer={renderFooter()}>
      {missingKey || blockedByCloud ? (
        <div className={styles.alert}>
          <span>{blockedByCloud ? route.blockedReason : "当前为本地直连且未配置 API Key，无法调用模型出题。"}</span>
          <button
            type="button"
            className={btnStyles.btnSecondary}
            onClick={() => {
              handleClose();
              onOpenSettings();
            }}
          >
            去设置
          </button>
        </div>
      ) : null}

      {isRunning ? (
        <div className={styles.runningBanner}>
          <span className={styles.pulseDot} aria-hidden="true" />
          <div className={styles.runningText}>
            <strong className="tabular">正在生成（{job.seconds}s）· 可关闭弹窗在后台继续</strong>
          </div>
        </div>
      ) : null}

      {job.status === "error" && job.errorMsg ? <div className={styles.errorBox}>{job.errorMsg}</div> : null}

      {draft ? (
        <div className={styles.previewCard}>
          <h3 className={styles.previewTitle}>{draft.titleEn}</h3>
          <div className={styles.previewMeta} style={{ marginTop: 8 }}>
            <span>{passageName(draft.difficulty)}</span>
            <span>· 已入库</span>
          </div>
        </div>
      ) : (
        <>
          <div className={styles.formGroup}>
            <span className={styles.label}>目标难度</span>
            <div className={styles.chipRow}>
              {(
                [
                  ["auto", "随机"],
                  ["passage-1", "Passage 1 (基础)"],
                  ["passage-2", "Passage 2 (中等)"],
                  ["passage-3", "Passage 3 (进阶)"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  disabled={isRunning}
                  className={difficulty === key ? `${styles.chip} ${styles.chipActive}` : styles.chip}
                  onClick={() => setDifficulty(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className={styles.formGroup}>
            <label className={styles.label} htmlFor="gen-topic">
              文章话题（可选）
            </label>
            <input
              id="gen-topic"
              className={styles.input}
              placeholder="输入任意主题，例如：深海热液生态 / 古文字破译"
              value={topic}
              disabled={isRunning}
              onChange={(e) => setTopic(e.target.value)}
            />
            <div className={styles.chipRow}>
              {TOPIC_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  disabled={isRunning}
                  className={topic === preset ? `${styles.chip} ${styles.chipActive}` : styles.chip}
                  onClick={() => setTopic((prev) => (prev === preset ? "" : preset))}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <div className={styles.formGroup}>
            <span className={styles.label}>侧重题型（最多选 3 个，可不选）</span>
            <div className={styles.chipRow}>
              {QUESTION_KINDS.map((kind) => (
                <button
                  key={kind}
                  type="button"
                  disabled={isRunning}
                  className={focusKinds.includes(kind) ? `${styles.chip} ${styles.chipActive}` : styles.chip}
                  onClick={() => toggleKind(kind)}
                >
                  {KIND_LABELS[kind].zh}
                </button>
              ))}
            </div>
            <span className={styles.hint}>
              当前模型：{doc.settings.model || "未填写"}（{doc.settings.apiBase}）
            </span>
          </div>
        </>
      )}
    </Modal>
  );
}
