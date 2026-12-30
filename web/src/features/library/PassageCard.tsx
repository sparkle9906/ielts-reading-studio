import { TrashIcon } from "../../components/Icons.tsx";
import { formatPercent, passageShort } from "../../core/format.ts";
import { KIND_LABELS } from "../../core/instructions.ts";
import type { Passage, PassageProgress } from "../../types/domain.ts";
import styles from "./LibraryPage.module.css";

function passageQuestionCount(passage: Passage): number {
  return passage.groups.reduce((sum, g) => sum + g.questions.length, 0);
}

export function PassageCard({
  passage,
  entry,
  onDelete,
  onStartRetake,
  onOpenExam,
  onOpenReview,
}: {
  passage: Passage;
  entry?: PassageProgress;
  onDelete: () => void;
  onStartRetake: () => void;
  onOpenExam: () => void;
  onOpenReview: () => void;
}) {
  const active = entry?.active;
  const attempts = entry?.attempts ?? [];
  const latest = attempts[attempts.length - 1];
  const prev = attempts.length > 1 ? attempts[attempts.length - 2] : undefined;
  const qCount = passageQuestionCount(passage);
  const isAi = passage.id.startsWith("g-");
  const answeredCount = active
    ? Object.values(active.answers).filter((v) => v.trim().length > 0).length
    : 0;

  function renderStatus() {
    if (active) {
      return (
        <span className={`${styles.scoreBadgeActive} tabular`}>
          {latest ? `进行中 · ${answeredCount}/${qCount}` : `进行中 · 已答 ${answeredCount} 题`}
        </span>
      );
    }
    if (latest) {
      return (
        <>
          <span className={`${styles.scoreBadge} tabular`}>
            {latest.correct}/{latest.total} · {formatPercent(latest.correct, latest.total)}%
          </span>
          {attempts.length > 1 && prev ? (
            <span className={styles.subMeta}>
              第 {attempts.length} 轮 ({prev.correct}→{latest.correct})
            </span>
          ) : null}
        </>
      );
    }
    return <span className={styles.scoreBadgeUnread}>未作答</span>;
  }

  function renderActions() {
    if (active) {
      return (
        <button type="button" className={styles.actionPrimary} onClick={onOpenExam}>
          继续作答
        </button>
      );
    }
    if (latest) {
      return (
        <>
          <button type="button" className={styles.actionGhost} onClick={onStartRetake}>
            重刷
          </button>
          <button type="button" className={styles.actionReview} onClick={onOpenReview}>
            精讲
          </button>
        </>
      );
    }
    return (
      <button type="button" className={styles.actionPrimary} onClick={onStartRetake}>
        开始作答
      </button>
    );
  }

  return (
    <article className={styles.card}>
      <div className={styles.cardTop}>
        <div className={styles.badges}>
          <span className={styles.diffBadge}>{passageShort(passage.difficulty)}</span>
          {isAi ? <span className={styles.aiBadge}>AI 生成</span> : null}
          <span className={`${styles.dateText} tabular`}>{passage.date}</span>
        </div>
        <button
          type="button"
          className={styles.deleteBtn}
          aria-label={`删除 ${passage.titleEn}`}
          title="从题库删除此文章"
          onClick={onDelete}
        >
          <TrashIcon size={14} />
        </button>
      </div>

      <h3 className={styles.titleEn}>{passage.titleEn}</h3>
      {latest ? (
        <>
          <p className={styles.titleZh}>{passage.titleZh}</p>
          <div className={styles.kindRow}>
            <span className={`${styles.kindTag} tabular`}>
              {qCount} 题 · {passage.suggestedMinutes}m
            </span>
            {passage.groups.map((g, idx) => (
              <span key={`${g.kind}-${idx}`} className={styles.kindTag}>
                {KIND_LABELS[g.kind].zh.split(" ")[0]}
              </span>
            ))}
          </div>
        </>
      ) : null}

      <div className={styles.cardFooter}>
        <div className={styles.statusInfo}>{renderStatus()}</div>
        <div className={styles.cardActions}>{renderActions()}</div>
      </div>
    </article>
  );
}
