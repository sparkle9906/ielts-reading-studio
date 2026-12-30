import btnStyles from "../../components/Components.module.css";
import { Modal } from "../../components/Modal.tsx";
import { formatTime } from "../../core/format.ts";
import styles from "./ExamPage.module.css";

export function ExamModals({
  submitOpen,
  abandonOpen,
  answeredCount,
  totalCount,
  elapsedSec,
  unanswered,
  onCloseSubmit,
  onConfirmSubmit,
  onJumpUnanswered,
  onCloseAbandon,
  onConfirmAbandon,
}: {
  submitOpen: boolean;
  abandonOpen: boolean;
  answeredCount: number;
  totalCount: number;
  elapsedSec: number;
  unanswered: number[];
  onCloseSubmit: () => void;
  onConfirmSubmit: () => void;
  onJumpUnanswered: (num: number) => void;
  onCloseAbandon: () => void;
  onConfirmAbandon: () => void;
}) {
  return (
    <>
      <Modal
        open={submitOpen}
        title="确认提交答卷"
        onClose={onCloseSubmit}
        footer={
          <>
            <button type="button" className={btnStyles.btnSecondary} onClick={onCloseSubmit}>
              继续检查
            </button>
            <button type="button" className={btnStyles.btnPrimary} onClick={onConfirmSubmit}>
              确认交卷
            </button>
          </>
        }
      >
        <p className={styles.modalSummary}>
          当前已完成{" "}
          <strong className="tabular">
            {answeredCount} / {totalCount}
          </strong>{" "}
          题，用时 <strong className="tabular">{formatTime(elapsedSec)}</strong>。
          {unanswered.length > 0 ? "以下题号尚未作答，点击可跳回补答：" : "全部题目均已填写，可以交卷查看精讲。"}
        </p>
        {unanswered.length > 0 ? (
          <div className={styles.unansweredGrid}>
            {unanswered.map((num) => (
              <button
                key={num}
                type="button"
                className={`${styles.qPill} tabular`}
                onClick={() => onJumpUnanswered(num)}
              >
                {num}
              </button>
            ))}
          </div>
        ) : null}
      </Modal>

      <Modal
        open={abandonOpen}
        title="放弃本轮作答？"
        onClose={onCloseAbandon}
        footer={
          <>
            <button type="button" className={btnStyles.btnSecondary} onClick={onCloseAbandon}>
              继续作答
            </button>
            <button type="button" className={btnStyles.btnDanger} onClick={onConfirmAbandon}>
              确认放弃
            </button>
          </>
        }
      >
        <p className={styles.modalSummary} style={{ marginBottom: 0 }}>
          本轮未提交的作答与计时将被清除，不会计入历史成绩。
        </p>
      </Modal>
    </>
  );
}
