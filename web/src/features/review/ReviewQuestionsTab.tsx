import { acceptableAnswers, isAnswerCorrect } from "../../core/grade.ts";
import { ERROR_TAGS, ERROR_TAG_META, KIND_LABELS } from "../../core/instructions.ts";
import { TargetIcon } from "../../components/Icons.tsx";
import type { AttemptRecord, ErrorTag, Option, Question, QuestionGroup } from "../../types/domain.ts";
import styles from "./ReviewPage.module.css";

export type ReviewQuestionRow = {
  question: Question;
  group: QuestionGroup;
};

function formatOptionLabel(options: Option[] | undefined, id: string): string {
  if (!id) return "未作答";
  const found = options?.find((o) => o.id.toLowerCase() === id.toLowerCase());
  if (!found) return id;
  const en = found.en.trim();
  const zh = found.zh?.trim();
  if (!en || en.toLowerCase() === found.id.trim().toLowerCase()) return found.id;
  return zh ? `${found.id} · ${en}（${zh}）` : `${found.id} · ${en}`;
}

export function ReviewQuestionsTab({
  rows,
  currentAttempt,
  onlyWrong,
  activeQ,
  onSetOnlyWrong,
  onLocateQuestion,
  onTagToggle,
}: {
  rows: ReviewQuestionRow[];
  currentAttempt: AttemptRecord;
  onlyWrong: boolean;
  activeQ: number | null;
  onSetOnlyWrong: (only: boolean) => void;
  onLocateQuestion: (num: number, paragraph?: string, quote?: string, scrollQuestion?: boolean) => void;
  onTagToggle: (qNum: number, tag: ErrorTag) => void;
}) {
  const wrongRows = rows.filter(
    ({ question, group }) => !isAnswerCorrect(question, group, currentAttempt.answers[question.number]),
  );
  const visibleRows = onlyWrong ? wrongRows : rows;

  const firstNumByGroup = new Map<QuestionGroup, number>();
  for (const r of visibleRows) {
    if (!firstNumByGroup.has(r.group)) {
      firstNumByGroup.set(r.group, r.question.number);
    }
  }

  return (
    <>
      <div className={styles.filterRow}>
        <div className={styles.filterPills}>
          <button
            type="button"
            className={!onlyWrong ? `${styles.filterPill} ${styles.filterPillActive}` : styles.filterPill}
            onClick={() => onSetOnlyWrong(false)}
          >
            全部 ({rows.length})
          </button>
          <button
            type="button"
            className={onlyWrong ? `${styles.filterPill} ${styles.filterPillActive}` : styles.filterPill}
            onClick={() => onSetOnlyWrong(true)}
          >
            仅看错题 ({wrongRows.length})
          </button>
        </div>

        <div className={styles.jumpStrip}>
          {rows.map(({ question, group }) => {
            const right = isAnswerCorrect(question, group, currentAttempt.answers[question.number]);
            const cls = [
              styles.jumpChip,
              "tabular",
              right ? styles.jumpChipRight : styles.jumpChipWrong,
              activeQ === question.number ? styles.jumpChipActive : "",
            ]
              .filter(Boolean)
              .join(" ");
            return (
              <button
                key={question.number}
                type="button"
                className={cls}
                title={`Q${question.number}（← / → 快速切题）`}
                onClick={() => {
                  if (onlyWrong && right) onSetOnlyWrong(false);
                  onLocateQuestion(question.number, question.locateParagraph, question.locateQuote, true);
                }}
              >
                {question.number}
              </button>
            );
          })}
        </div>
      </div>

      {visibleRows.length === 0 ? (
        <div className={styles.vocabCard} style={{ textAlign: "center", color: "var(--success)" }}>
          本轮作答全对，没有错题！
        </div>
      ) : (
        visibleRows.map(({ question, group }) => {
          const given = currentAttempt.answers[question.number] ?? "";
          const right = isAnswerCorrect(question, group, given);
          const options = question.options ?? group.options;
          const validAnswers = acceptableAnswers(question);
          const currentTag = currentAttempt.errorTags[question.number];
          const showHeadingsRef =
            group.kind === "headings" &&
            Boolean(group.options?.length) &&
            firstNumByGroup.get(group) === question.number;

          return (
            <div key={question.number}>
              {showHeadingsRef && group.options ? (
                <section className={styles.headingsRefCard}>
                  <h3 className={styles.headingsRefTitle}>段落小标题对照</h3>
                  <ul className={styles.headingsRefList}>
                    {group.options.map((opt) => (
                      <li key={opt.id} className={styles.headingsRefItem}>
                        <span className={styles.headingsRefId}>{opt.id}</span>
                        <div className={styles.headingsRefBody}>
                          <span className={styles.headingsRefEn}>{opt.en}</span>
                          {opt.zh?.trim() ? <span className={styles.headingsRefZh}>{opt.zh}</span> : null}
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}

              <article
                id={`review-q-${question.number}`}
                className={activeQ === question.number ? `${styles.qCard} ${styles.qCardActive}` : styles.qCard}
              >
                <div className={styles.qCardTop}>
                  <div className={styles.qMetaLeft}>
                    <span className={`${styles.qNum} tabular`}>Q{question.number}</span>
                    <span className={right ? styles.statusRight : styles.statusWrong}>
                      {right ? "正确" : "错误"}
                    </span>
                    <span className={styles.kindText}>{KIND_LABELS[group.kind].zh}</span>
                  </div>

                  {question.locateParagraph || question.locateQuote ? (
                    <button
                      type="button"
                      className={styles.locateBtn}
                      onClick={() =>
                        onLocateQuestion(question.number, question.locateParagraph, question.locateQuote, false)
                      }
                    >
                      <TargetIcon size={13} />
                      {question.locateParagraph ? `定位 ${question.locateParagraph} 段` : "定位原文"}
                    </button>
                  ) : null}
                </div>

                <p className={styles.stemEn}>{question.stemEn}</p>
                {question.stemZh ? <p className={styles.stemZh}>{question.stemZh}</p> : null}

                {question.options && question.options.length > 0 ? (
                  <div className={styles.choiceOptionsList}>
                    {question.options.map((opt) => {
                      const isRightOpt = validAnswers.some(
                        (a) => a.toLowerCase() === opt.id.toLowerCase(),
                      );
                      const isWrongPicked =
                        Boolean(given) && given.toLowerCase() === opt.id.toLowerCase() && !isRightOpt;
                      const optCls = isRightOpt
                        ? `${styles.choiceOptItem} ${styles.choiceOptRight}`
                        : isWrongPicked
                          ? `${styles.choiceOptItem} ${styles.choiceOptWrong}`
                          : styles.choiceOptItem;
                      return (
                        <div key={opt.id} className={optCls}>
                          <span className={styles.choiceOptBadge}>{opt.id}</span>
                          <div className={styles.choiceOptBody}>
                            <span className={styles.choiceOptEn}>{opt.en}</span>
                            {opt.zh?.trim() ? <span className={styles.choiceOptZh}>{opt.zh}</span> : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : null}

                <div className={styles.answerBox}>
                  {!right ? (
                    <span>
                      你的答案：
                      <span className={styles.ansWrong}>{formatOptionLabel(options, given)}</span>
                    </span>
                  ) : null}
                  <span>
                    正确答案：
                    <span className={styles.ansRight}>
                      {validAnswers.map((a) => formatOptionLabel(options, a)).join(" / ")}
                    </span>
                  </span>
                </div>

                {question.explanation ? <p className={styles.explanation}>{question.explanation}</p> : null}

                {!right ? (
                  <div className={styles.tagRow}>
                    <span className={styles.tagLabel}>错因归类：</span>
                    {ERROR_TAGS.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        className={currentTag === tag ? `${styles.tagBtn} ${styles.tagBtnActive}` : styles.tagBtn}
                        title={ERROR_TAG_META[tag].tip}
                        onClick={() => onTagToggle(question.number, tag)}
                      >
                        {ERROR_TAG_META[tag].label}
                      </button>
                    ))}
                  </div>
                ) : null}
              </article>
            </div>
          );
        })
      )}
    </>
  );
}
