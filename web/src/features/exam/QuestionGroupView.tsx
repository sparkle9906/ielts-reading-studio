import { FlagIcon } from "../../components/Icons.tsx";
import { wordCount } from "../../core/grade.ts";
import { groupInstruction } from "../../core/instructions.ts";
import type { Option, Question, QuestionGroup } from "../../types/domain.ts";
import styles from "./ExamPage.module.css";

const TFNG_OPTIONS: Option[] = [
  { id: "TRUE", en: "TRUE", zh: "" },
  { id: "FALSE", en: "FALSE", zh: "" },
  { id: "NOT GIVEN", en: "NOT GIVEN", zh: "" },
];

const YNNG_OPTIONS: Option[] = [
  { id: "YES", en: "YES", zh: "" },
  { id: "NO", en: "NO", zh: "" },
  { id: "NOT GIVEN", en: "NOT GIVEN", zh: "" },
];

function choicesFor(group: QuestionGroup, own?: Option[]): Option[] {
  if (own && own.length > 0) return own;
  if (group.kind === "true-false") return TFNG_OPTIONS;
  if (group.kind === "yes-no") return YNNG_OPTIONS;
  return group.options ?? [];
}

function hasDistinctText(opt: Option): boolean {
  const en = opt.en.trim();
  const id = opt.id.trim();
  return Boolean(en) && en.toLowerCase() !== id.toLowerCase();
}

const MATCH_KINDS = new Set(["headings", "information", "features"]);

function QuestionRow({
  group,
  question,
  picked,
  isCurrent,
  isFlagged,
  trackUsed,
  usedByMap,
  onSelectCurrent,
  onAnswer,
  onToggleFlag,
}: {
  group: QuestionGroup;
  question: Question;
  picked: string;
  isCurrent: boolean;
  isFlagged: boolean;
  trackUsed: boolean;
  usedByMap: Map<string, number>;
  onSelectCurrent: (num: number) => void;
  onAnswer: (num: number, value: string) => void;
  onToggleFlag: (num: number) => void;
}) {
  const own = question.options;
  const options = choicesFor(group, own);
  const words = group.kind === "completion" ? wordCount(picked) : 0;
  const overLimit = group.kind === "completion" && group.wordLimit != null && words > group.wordLimit;

  function renderInput() {
    if (group.kind === "completion") {
      return (
        <div className={styles.completionWrap}>
          <input
            type="text"
            className={styles.completionInput}
            placeholder="输入原文词..."
            value={picked}
            onFocus={() => onSelectCurrent(question.number)}
            onChange={(e) => onAnswer(question.number, e.target.value)}
          />
          {group.wordLimit != null ? (
            <span className={`${overLimit ? styles.wordCountOver : styles.wordCountBadge} tabular`}>
              {words} / {group.wordLimit} {group.wordLimit === 1 ? "word" : "words"}
              {overLimit ? " · 超出词数限制" : ""}
            </span>
          ) : null}
        </div>
      );
    }

    if (own && own.some(hasDistinctText)) {
      return (
        <div className={styles.choiceList}>
          {options.map((opt) => {
            const active = picked === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                className={active ? `${styles.choiceBtn} ${styles.choiceBtnPicked}` : styles.choiceBtn}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectCurrent(question.number);
                  onAnswer(question.number, active ? "" : opt.id);
                }}
              >
                <span className={styles.choiceLetter}>{opt.id}</span>
                <span>{opt.en}</span>
              </button>
            );
          })}
        </div>
      );
    }

    return (
      <div className={styles.pillOptions}>
        {options.map((opt) => {
          const active = picked === opt.id;
          const usedQ = trackUsed ? usedByMap.get(opt.id.trim().toLowerCase()) : undefined;
          const usedElsewhere = usedQ != null && usedQ !== question.number ? usedQ : undefined;
          let cls = styles.optBtn;
          if (active) cls = `${styles.optBtn} ${styles.optBtnPicked}`;
          else if (usedElsewhere != null) cls = `${styles.optBtn} ${styles.optBtnUsed}`;

          return (
            <button
              key={opt.id}
              type="button"
              className={cls}
              title={usedElsewhere != null ? `已在第 ${usedElsewhere} 题使用` : undefined}
              onClick={(e) => {
                e.stopPropagation();
                onSelectCurrent(question.number);
                onAnswer(question.number, active ? "" : opt.id);
              }}
            >
              {opt.id}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <article
      id={`exam-q-${question.number}`}
      className={isCurrent ? `${styles.qItem} ${styles.qItemCurrent}` : styles.qItem}
      onClick={() => onSelectCurrent(question.number)}
    >
      <div className={styles.qTop}>
        <p className={styles.qStem}>
          <span className={`${styles.qNumBadge} tabular`}>{question.number}</span>
          {question.stemEn}
        </p>
        <button
          type="button"
          aria-label={isFlagged ? `取消标记第 ${question.number} 题` : `标记第 ${question.number} 题存疑`}
          title="标记/取消标记 (F)"
          className={isFlagged ? `${styles.flagBtn} ${styles.flagBtnActive}` : styles.flagBtn}
          onClick={(e) => {
            e.stopPropagation();
            onToggleFlag(question.number);
          }}
        >
          <FlagIcon size={13} filled={isFlagged} />
          {isFlagged ? "已标" : "标记"}
        </button>
      </div>
      {renderInput()}
    </article>
  );
}

export function QuestionGroupView({
  group,
  answers,
  flags,
  currentQuestion,
  onSelectCurrent,
  onAnswer,
  onToggleFlag,
}: {
  group: QuestionGroup;
  answers: Record<number, string>;
  flags: number[];
  currentQuestion: number;
  onSelectCurrent: (num: number) => void;
  onAnswer: (num: number, value: string) => void;
  onToggleFlag: (num: number) => void;
}) {
  const instruction = groupInstruction(group);
  const sharedOptions = (group.options ?? []).filter(hasDistinctText);

  const trackUsed = !group.reuse && MATCH_KINDS.has(group.kind);
  const usedByMap = new Map<string, number>();
  if (trackUsed) {
    for (const q of group.questions) {
      const val = (answers[q.number] ?? "").trim().toLowerCase();
      if (val && !usedByMap.has(val)) {
        usedByMap.set(val, q.number);
      }
    }
  }

  return (
    <section className={styles.groupCard}>
      <div className={styles.groupHeader}>
        <h2 className={styles.groupTitle}>{instruction.title}</h2>
        <p className={styles.groupSubtitle}>{instruction.subtitle}</p>
        {instruction.note ? <p className={styles.groupNote}>{instruction.note}</p> : null}
      </div>

      {sharedOptions.length > 0 ? (
        <ul className={styles.sharedBox}>
          {sharedOptions.map((opt) => {
            const usedQ = trackUsed ? usedByMap.get(opt.id.trim().toLowerCase()) : undefined;
            return (
              <li key={opt.id} className={styles.sharedItem}>
                <span className={usedQ != null ? `${styles.sharedId} ${styles.sharedIdUsed}` : styles.sharedId}>
                  {opt.id}
                </span>
                <span className={usedQ != null ? `${styles.sharedText} ${styles.sharedTextUsed}` : styles.sharedText}>
                  {opt.en}
                  {usedQ != null ? <span className={`${styles.sharedUsedTag} tabular`}>Q{usedQ}</span> : null}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}

      {group.questions.map((question) => (
        <QuestionRow
          key={question.number}
          group={group}
          question={question}
          picked={answers[question.number] ?? ""}
          isCurrent={currentQuestion === question.number}
          isFlagged={flags.includes(question.number)}
          trackUsed={trackUsed}
          usedByMap={usedByMap}
          onSelectCurrent={onSelectCurrent}
          onAnswer={onAnswer}
          onToggleFlag={onToggleFlag}
        />
      ))}
    </section>
  );
}
