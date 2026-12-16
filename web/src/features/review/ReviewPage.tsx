import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import btnStyles from "../../components/Components.module.css";
import { ChevronLeftIcon, RotateCcwIcon } from "../../components/Icons.tsx";
import { SelectMenu } from "../../components/SelectMenu.tsx";
import { SplitPane } from "../../components/SplitPane.tsx";
import { estimateBand } from "../../core/band.ts";
import { formatDateShort, formatPercent, formatTime, passageShort } from "../../core/format.ts";
import { isAnswerCorrect, questionsIn } from "../../core/grade.ts";
import { useStore } from "../../store/useStore.ts";
import type { AttemptRecord, ErrorTag, Passage, Vocab } from "../../types/domain.ts";
import styles from "./ReviewPage.module.css";
import { ReviewPassagePane } from "./ReviewPassagePane.tsx";
import { ReviewPatternsTab } from "./ReviewPatternsTab.tsx";
import { ReviewQuestionsTab } from "./ReviewQuestionsTab.tsx";
import { ReviewVocabTab } from "./ReviewVocabTab.tsx";
import { VocabPopover } from "./VocabPopover.tsx";

type ReviewTab = "questions" | "vocab" | "patterns";

export function ReviewPage({
  passage,
  initialQuestion,
  onBack,
  onRetake,
  onPracticeVocab,
}: {
  passage: Passage;
  initialQuestion?: number;
  onBack: () => void;
  onRetake: () => void;
  onPracticeVocab: () => void;
}) {
  const { doc, dispatch } = useStore();
  const attempts = doc.progress[passage.id]?.attempts ?? [];
  const [selectedAttemptId, setSelectedAttemptId] = useState<string | null>(null);
  const currentAttempt: AttemptRecord | undefined =
    attempts.find((a) => a.id === selectedAttemptId) ?? attempts[attempts.length - 1];

  const rows = useMemo(() => questionsIn(passage), [passage]);
  const initialRow = initialQuestion ? rows.find((r) => r.question.number === initialQuestion) : undefined;

  const [tab, setTab] = useState<ReviewTab>("questions");
  const [onlyWrong, setOnlyWrong] = useState(false);
  const [showTranslation, setShowTranslation] = useState(true);
  const [showVocab, setShowVocab] = useState(true);
  const [activeQ, setActiveQ] = useState<number | null>(initialRow?.question.number ?? null);
  const [locateTarget, setLocateTarget] = useState<{
    paragraph?: string;
    quote?: string;
    key: number;
  }>(() =>
    initialRow
      ? {
          paragraph: initialRow.question.locateParagraph,
          quote: initialRow.question.locateQuote,
          key: 1,
        }
      : { key: 0 },
  );
  const [popover, setPopover] = useState<{ vocab: Vocab; rect: DOMRect } | null>(null);
  const leftPaneRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!locateTarget.paragraph && !locateTarget.quote) return;
    const timer = window.setTimeout(() => {
      const container = leftPaneRef.current;
      const evidenceEl = container?.querySelector(".evidence-mark") ?? document.querySelector(".evidence-mark");
      if (evidenceEl) {
        evidenceEl.scrollIntoView({ behavior: "smooth", block: "center" });
      } else if (locateTarget.paragraph) {
        document
          .getElementById(`review-p-${locateTarget.paragraph}`)
          ?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }, 40);
    return () => window.clearTimeout(timer);
  }, [locateTarget]);

  useEffect(() => {
    if (!initialQuestion) return;
    const timer = window.setTimeout(() => {
      document
        .getElementById(`review-q-${initialQuestion}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [initialQuestion]);

  const locateQuestion = useCallback(
    (num: number, paragraph?: string, quote?: string, scrollQuestion = false) => {
      setActiveQ(num);
      setLocateTarget((prev) => ({ paragraph, quote, key: prev.key + 1 }));
      if (scrollQuestion) {
        window.setTimeout(() => {
          document
            .getElementById(`review-q-${num}`)
            ?.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 30);
      }
    },
    [],
  );

  const visibleNavRows = useMemo(() => {
    if (!currentAttempt) return [];
    if (!onlyWrong) return rows;
    return rows.filter(
      ({ question, group }) => !isAnswerCorrect(question, group, currentAttempt.answers[question.number]),
    );
  }, [rows, currentAttempt, onlyWrong]);

  useEffect(() => {
    if (tab !== "questions" || popover || visibleNavRows.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) {
        return;
      }
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "[" && e.key !== "]") {
        return;
      }
      e.preventDefault();
      const forward = e.key === "ArrowRight" || e.key === "]";
      const curIdx = activeQ != null ? visibleNavRows.findIndex((r) => r.question.number === activeQ) : -1;
      const nextIdx =
        curIdx < 0
          ? forward
            ? 0
            : visibleNavRows.length - 1
          : Math.max(0, Math.min(visibleNavRows.length - 1, curIdx + (forward ? 1 : -1)));
      const nextRow = visibleNavRows[nextIdx];
      if (nextRow) {
        locateQuestion(
          nextRow.question.number,
          nextRow.question.locateParagraph,
          nextRow.question.locateQuote,
          true,
        );
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [tab, popover, visibleNavRows, activeQ, locateQuestion]);

  if (!currentAttempt) {
    return (
      <div className={styles.shell} style={{ padding: 48 }}>
        <div className={btnStyles.errorCard}>
          <h2 className={btnStyles.errorTitle}>暂无精讲记录</h2>
          <p className={btnStyles.errorMsg}>请先完成一次模拟作答后再查看逐题精讲。</p>
          <div style={{ display: "flex", gap: 10 }}>
            <button type="button" className={btnStyles.btnPrimary} onClick={onRetake}>
              开始作答
            </button>
            <button type="button" className={btnStyles.btnSecondary} onClick={onBack}>
              返回题库
            </button>
          </div>
        </div>
      </div>
    );
  }

  const pct = formatPercent(currentAttempt.correct, currentAttempt.total);
  const band = estimateBand(currentAttempt.total > 0 ? currentAttempt.correct / currentAttempt.total : 0);
  const highlights = doc.highlights[passage.id] ?? [];

  function handleTagToggle(qNum: number, tag: ErrorTag) {
    if (!currentAttempt) return;
    const existing = currentAttempt.errorTags[qNum];
    dispatch({
      type: "setErrorTag",
      passageId: passage.id,
      attemptId: currentAttempt.id,
      questionNumber: qNum,
      tag: existing === tag ? null : tag,
    });
  }

  return (
    <div className={styles.shell}>
      <header className={styles.topBar}>
        <div className={styles.topLeft}>
          <button type="button" className={styles.backBtn} onClick={onBack}>
            <ChevronLeftIcon size={16} />
            题库
          </button>
          <span className={`${styles.scorePill} tabular`}>
            {currentAttempt.correct}/{currentAttempt.total} · {pct}% · Band {band.toFixed(1)}
          </span>
          {currentAttempt.elapsedSec != null ? (
            <span className={`${styles.metaPill} tabular`}>用时 {formatTime(currentAttempt.elapsedSec)}</span>
          ) : null}
          <span className={styles.metaPill}>{passageShort(passage.difficulty)}</span>
          <h2 className={styles.topTitle}>{passage.titleEn}</h2>
        </div>

        <div className={styles.topRight}>
          {attempts.length > 1 ? (
            <SelectMenu
              ariaLabel="切换作答轮次"
              prefix="轮次"
              align="right"
              value={currentAttempt.id}
              options={attempts.map((att, idx) => ({
                value: att.id,
                label: `第 ${idx + 1} 次 (${att.correct}/${att.total})`,
                description: formatDateShort(att.completedAt),
              }))}
              onChange={(id) => setSelectedAttemptId(id)}
            />
          ) : null}

          <button
            type="button"
            className={showTranslation ? `${styles.toggleBtn} ${styles.toggleBtnActive}` : styles.toggleBtn}
            onClick={() => setShowTranslation((v) => !v)}
          >
            逐段译文
          </button>
          <button
            type="button"
            className={showVocab ? `${styles.toggleBtn} ${styles.toggleBtnActive}` : styles.toggleBtn}
            onClick={() => setShowVocab((v) => !v)}
          >
            词汇标记
          </button>
          <button
            type="button"
            className={btnStyles.btnPrimary}
            onClick={onRetake}
            style={{ padding: "5px 12px", fontSize: 13 }}
          >
            <RotateCcwIcon size={14} />
            再刷一次
          </button>
        </div>
      </header>

      <SplitPane
        initialRatio={0.5}
        storageKey="ielts-split-review"
        left={
          <div ref={leftPaneRef}>
            <ReviewPassagePane
              passage={passage}
              highlights={highlights}
              showTranslation={showTranslation}
              showVocab={showVocab}
              activeLocateParagraph={locateTarget.paragraph}
              activeLocateQuote={locateTarget.quote}
              onPickVocab={(vocab, rect) => setPopover({ vocab, rect })}
            />
          </div>
        }
        right={
          <div className={styles.rightPane}>
            <div className={styles.tabBar} role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={tab === "questions"}
                className={tab === "questions" ? `${styles.tabBtn} ${styles.tabBtnActive}` : styles.tabBtn}
                onClick={() => setTab("questions")}
              >
                逐题精讲 ({rows.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "vocab"}
                className={tab === "vocab" ? `${styles.tabBtn} ${styles.tabBtnActive}` : styles.tabBtn}
                onClick={() => setTab("vocab")}
              >
                核心词汇 ({passage.vocab.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "patterns"}
                className={tab === "patterns" ? `${styles.tabBtn} ${styles.tabBtnActive}` : styles.tabBtn}
                onClick={() => setTab("patterns")}
              >
                高级句型 ({passage.patterns.length})
              </button>
            </div>

            <div className={styles.tabBody}>
              {tab === "questions" ? (
                <ReviewQuestionsTab
                  rows={rows}
                  currentAttempt={currentAttempt}
                  onlyWrong={onlyWrong}
                  activeQ={activeQ}
                  onSetOnlyWrong={setOnlyWrong}
                  onLocateQuestion={locateQuestion}
                  onTagToggle={handleTagToggle}
                />
              ) : tab === "vocab" ? (
                <ReviewVocabTab
                  vocab={passage.vocab}
                  vocabSrs={doc.vocabSrs}
                  onToggleStar={(word) => dispatch({ type: "toggleStarVocab", word })}
                  onPracticeVocab={onPracticeVocab}
                />
              ) : (
                <ReviewPatternsTab patterns={passage.patterns} />
              )}
            </div>
          </div>
        }
      />

      {popover ? (
        <VocabPopover
          vocab={popover.vocab}
          anchorRect={popover.rect}
          starred={doc.vocabSrs[popover.vocab.word.toLowerCase()]?.starred === true}
          onToggleStar={() => dispatch({ type: "toggleStarVocab", word: popover.vocab.word })}
          onClose={() => setPopover(null)}
        />
      ) : null}
    </div>
  );
}
