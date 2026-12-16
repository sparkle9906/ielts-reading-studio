import btnStyles from "../../components/Components.module.css";
import { ChevronLeftIcon, ChevronRightIcon } from "../../components/Icons.tsx";
import styles from "./ExamPage.module.css";

export function ExamFooterBar({
  numbers,
  answers,
  flags,
  current,
  onJump,
  onSubmitClick,
}: {
  numbers: number[];
  answers: Record<number, string>;
  flags: number[];
  current: number;
  onJump: (num: number) => void;
  onSubmitClick: () => void;
}) {
  const currentIdx = numbers.indexOf(current);
  const prevNum = currentIdx > 0 ? numbers[currentIdx - 1] : null;
  const nextNum = currentIdx >= 0 && currentIdx + 1 < numbers.length ? numbers[currentIdx + 1] : null;

  return (
    <footer className={styles.footerBar}>
      <div className={styles.qStrip} aria-label="答题卡">
        {numbers.map((num) => {
          const answered = (answers[num] ?? "").trim().length > 0;
          const isCurr = current === num;
          const flagged = flags.includes(num);
          const classes = [
            styles.qPill,
            "tabular",
            answered ? styles.qPillAnswered : "",
            isCurr ? styles.qPillCurrent : "",
          ]
            .filter(Boolean)
            .join(" ");

          return (
            <button
              key={num}
              type="button"
              className={classes}
              aria-current={isCurr ? "true" : undefined}
              onClick={() => onJump(num)}
            >
              {num}
              {flagged ? <span className={styles.flagDot} aria-label="已标记" /> : null}
            </button>
          );
        })}
      </div>

      <div className={styles.footerActions}>
        <button
          type="button"
          className={btnStyles.btnSecondary}
          disabled={prevNum === null}
          aria-label="上一题"
          title="上一题 (← 或 [)"
          onClick={() => prevNum !== null && onJump(prevNum)}
        >
          <ChevronLeftIcon size={15} />
          上一题
        </button>
        <button
          type="button"
          className={btnStyles.btnSecondary}
          disabled={nextNum === null}
          aria-label="下一题"
          title="下一题 (→ 或 ])"
          onClick={() => nextNum !== null && onJump(nextNum)}
        >
          下一题
          <ChevronRightIcon size={15} />
        </button>
        <button type="button" className={btnStyles.btnPrimary} onClick={onSubmitClick}>
          提交答卷
        </button>
      </div>
    </footer>
  );
}
