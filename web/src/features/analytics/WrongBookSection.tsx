import btnStyles from "../../components/Components.module.css";
import { SelectMenu, type SelectOption } from "../../components/SelectMenu.tsx";
import type { WrongQuestionItem } from "../../core/band.ts";
import { ERROR_TAGS, ERROR_TAG_META, KIND_LABELS } from "../../core/instructions.ts";
import type { ErrorTag, QuestionKind } from "../../types/domain.ts";
import styles from "./AnalyticsPage.module.css";

export function WrongBookSection({
  items,
  kindFilter,
  tagFilter,
  kindFilterOptions,
  tagFilterOptions,
  onKindFilterChange,
  onTagFilterChange,
  onJumpReview,
  onToggleTag,
}: {
  items: WrongQuestionItem[];
  kindFilter: "all" | QuestionKind;
  tagFilter: "all" | "untagged" | ErrorTag;
  kindFilterOptions: SelectOption<"all" | QuestionKind>[];
  tagFilterOptions: SelectOption<"all" | "untagged" | ErrorTag>[];
  onKindFilterChange: (next: "all" | QuestionKind) => void;
  onTagFilterChange: (next: "all" | "untagged" | ErrorTag) => void;
  onJumpReview: (passageId: string, questionNumber: number) => void;
  onToggleTag: (item: WrongQuestionItem, tag: ErrorTag) => void;
}) {
  return (
    <section className={styles.panel}>
      <div className={styles.panelHead}>
        <h2 className={styles.panelTitle}>个人错题本 ({items.length})</h2>
        <div className={styles.filterBar}>
          <SelectMenu
            ariaLabel="按题型筛选错题"
            prefix="题型"
            align="right"
            value={kindFilter}
            options={kindFilterOptions}
            onChange={onKindFilterChange}
          />
          <SelectMenu
            ariaLabel="按错因筛选错题"
            prefix="错因"
            align="right"
            value={tagFilter}
            options={tagFilterOptions}
            onChange={onTagFilterChange}
          />
        </div>
      </div>

      {items.length === 0 ? (
        <p style={{ color: "var(--text-muted)", fontSize: 13 }}>当前筛选条件下没有错题。</p>
      ) : (
        <div className={styles.wrongList}>
          {items.map((item) => (
            <article key={`${item.passageId}-${item.attemptId}-${item.questionNumber}`} className={styles.wrongItem}>
              <div className={styles.wrongTop}>
                <div className={styles.wrongMeta}>
                  <span className={`${styles.qBadge} tabular`}>Q{item.questionNumber}</span>
                  <strong>{item.passageTitleZh}</strong>
                  <span>· {KIND_LABELS[item.kind].zh}</span>
                  {item.locateParagraph ? <span>· {item.locateParagraph} 段</span> : null}
                </div>
                <button
                  type="button"
                  className={btnStyles.btnSecondary}
                  style={{ padding: "4px 10px", fontSize: 12 }}
                  onClick={() => onJumpReview(item.passageId, item.questionNumber)}
                >
                  去精讲定位 →
                </button>
              </div>

              <p className={styles.wrongStem}>{item.stemEn}</p>

              <div className={styles.wrongBottom}>
                <div>
                  <span style={{ color: "var(--danger)", textDecoration: "line-through", marginRight: 12 }}>
                    你的答案：{item.userAnswer || "未作答"}
                  </span>
                  <span style={{ color: "var(--success)", fontWeight: 600 }}>
                    正确答案：{item.correctAnswer}
                  </span>
                </div>

                <div className={styles.tagSelectRow}>
                  {ERROR_TAGS.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      className={item.errorTag === tag ? `${styles.tagChip} ${styles.tagChipActive}` : styles.tagChip}
                      onClick={() => onToggleTag(item, tag)}
                    >
                      {ERROR_TAG_META[tag].label}
                    </button>
                  ))}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
