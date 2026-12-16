import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import btnStyles from "../../components/Components.module.css";
import {
  ChevronLeftIcon,
  ClockIcon,
  EyeIcon,
  EyeOffIcon,
  HighlighterIcon,
  PauseIcon,
  PlayIcon,
  TrashIcon,
} from "../../components/Icons.tsx";
import { Modal } from "../../components/Modal.tsx";
import { SplitPane } from "../../components/SplitPane.tsx";
import { formatTime, passageName, passageShort } from "../../core/format.ts";
import { useStore } from "../../store/useStore.ts";
import type { ActiveAttempt, HighlightColor, Passage } from "../../types/domain.ts";
import { ExamFooterBar } from "./ExamFooterBar.tsx";
import styles from "./ExamPage.module.css";
import { ExamPassagePane } from "./ExamPassagePane.tsx";
import { QuestionGroupView } from "./QuestionGroupView.tsx";

function LiveExam({
  passage,
  active,
  onBack,
  onSubmitted,
  onAbandoned,
}: {
  passage: Passage;
  active: ActiveAttempt;
  onBack: () => void;
  onSubmitted: () => void;
  onAbandoned: () => void;
}) {
  const { doc, dispatch } = useStore();
  const numbers = useMemo(
    () => passage.groups.flatMap((g) => g.questions.map((q) => q.number)),
    [passage],
  );
  const [answers, setAnswers] = useState<Record<number, string>>(active.answers);
  const [flags, setFlags] = useState<number[]>(active.flags);
  const [elapsedSec, setElapsedSec] = useState(active.elapsedSec);
  const [paused, setPaused] = useState(false);
  const [countdown, setCountdown] = useState(false);
  const [showTimer, setShowTimer] = useState(doc.settings.showTimer);
  const [highlighter, setHighlighter] = useState<HighlightColor | null>("yellow");
  const [current, setCurrent] = useState<number>(numbers[0] ?? 1);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [abandonOpen, setAbandonOpen] = useState(false);

  const settledRef = useRef(false);
  const latestDraftRef = useRef({ answers, flags, elapsedSec });
  const lastSavedSecRef = useRef(active.elapsedSec);

  useEffect(() => {
    latestDraftRef.current = { answers, flags, elapsedSec };
  }, [answers, flags, elapsedSec]);

  const flushDraft = useCallback(() => {
    if (settledRef.current) return;
    const draft = latestDraftRef.current;
    lastSavedSecRef.current = draft.elapsedSec;
    dispatch({
      type: "saveAttempt",
      id: passage.id,
      answers: draft.answers,
      flags: draft.flags,
      elapsedSec: draft.elapsedSec,
    });
  }, [dispatch, passage.id]);

  useEffect(() => {
    if (paused) return;
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => {
        const next = prev + 1;
        if (next - lastSavedSecRef.current >= 15) {
          lastSavedSecRef.current = next;
          dispatch({
            type: "saveAttempt",
            id: passage.id,
            answers: latestDraftRef.current.answers,
            flags: latestDraftRef.current.flags,
            elapsedSec: next,
          });
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [paused, dispatch, passage.id]);

  const didMountRef = useRef(false);
  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    flushDraft();
  }, [answers, flags, paused, flushDraft]);

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") flushDraft();
    };
    window.addEventListener("beforeunload", flushDraft);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("beforeunload", flushDraft);
      document.removeEventListener("visibilitychange", onHide);
      flushDraft();
    };
  }, [flushDraft]);

  const jumpToQuestion = useCallback((num: number) => {
    setCurrent(num);
    document.getElementById(`exam-q-${num}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, []);

  function handleAnswer(num: number, value: string) {
    setAnswers((prev) => ({ ...prev, [num]: value }));
  }

  const handleToggleFlag = useCallback((num: number) => {
    setFlags((prev) => (prev.includes(num) ? prev.filter((x) => x !== num) : [...prev, num]));
  }, []);

  useEffect(() => {
    if (submitOpen || abandonOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) {
        return;
      }
      if (e.key === "ArrowLeft" || e.key === "[") {
        const idx = numbers.indexOf(current);
        if (idx > 0) {
          e.preventDefault();
          jumpToQuestion(numbers[idx - 1]);
        }
      } else if (e.key === "ArrowRight" || e.key === "]") {
        const idx = numbers.indexOf(current);
        if (idx >= 0 && idx + 1 < numbers.length) {
          e.preventDefault();
          jumpToQuestion(numbers[idx + 1]);
        }
      } else if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        handleToggleFlag(current);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [submitOpen, abandonOpen, numbers, current, jumpToQuestion, handleToggleFlag]);

  function handleAddHighlight(paragraphLabel: string, start: number, end: number, color: HighlightColor) {
    dispatch({
      type: "addHighlight",
      passageId: passage.id,
      highlight: {
        id: `hl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        paragraphLabel,
        start,
        end,
        color,
      },
    });
  }

  function handleConfirmSubmit() {
    settledRef.current = true;
    dispatch({ type: "completeAttempt", id: passage.id, passage, answers, elapsedSec });
    setSubmitOpen(false);
    onSubmitted();
  }

  function handleConfirmAbandon() {
    settledRef.current = true;
    dispatch({ type: "abandonAttempt", id: passage.id });
    setAbandonOpen(false);
    onAbandoned();
  }

  const highlights = doc.highlights[passage.id] ?? [];
  const suggestedSec = passage.suggestedMinutes * 60;
  const overTime = elapsedSec > suggestedSec;
  const displaySec = countdown ? Math.max(0, suggestedSec - elapsedSec) : elapsedSec;
  const unanswered = numbers.filter((n) => !(answers[n] ?? "").trim());
  const answeredCount = numbers.length - unanswered.length;

  return (
    <div className={styles.shell}>
      <header className={styles.topBar}>
        <div className={styles.topLeft}>
          <button type="button" className={styles.backBtn} onClick={onBack}>
            <ChevronLeftIcon size={16} />
            题库
          </button>
          <button type="button" className={styles.abandonBtn} onClick={() => setAbandonOpen(true)}>
            放弃本轮
          </button>
          <span className={styles.diffPill}>{passageShort(passage.difficulty)}</span>
          <h2 className={styles.topTitle}>{passage.titleEn}</h2>
        </div>

        <div className={styles.topTools}>
          <div className={styles.toolGroup} role="group" aria-label="荧光笔">
            <button
              type="button"
              className={highlighter === null ? `${styles.toolBtn} ${styles.toolBtnActive}` : styles.toolBtn}
              onClick={() => setHighlighter(null)}
              title="关闭划词高亮"
            >
              <HighlighterIcon size={13} />
              关闭
            </button>
            <button
              type="button"
              className={highlighter === "yellow" ? `${styles.toolBtn} ${styles.toolBtnActive}` : styles.toolBtn}
              onClick={() => setHighlighter("yellow")}
              title="黄色荧光笔"
            >
              <span className={styles.swatchYellow} />
              黄标
            </button>
            <button
              type="button"
              className={highlighter === "cyan" ? `${styles.toolBtn} ${styles.toolBtnActive}` : styles.toolBtn}
              onClick={() => setHighlighter("cyan")}
              title="青色荧光笔"
            >
              <span className={styles.swatchCyan} />
              青标
            </button>
            {highlights.length > 0 ? (
              <button
                type="button"
                className={styles.toolBtn}
                title="清空本文全部高亮"
                onClick={() => dispatch({ type: "clearHighlights", passageId: passage.id })}
              >
                <TrashIcon size={13} />
              </button>
            ) : null}
          </div>

          <div className={styles.toolGroup} role="group" aria-label="文章字号">
            {(
              [
                ["sm", "A-"],
                ["md", "A"],
                ["lg", "A+"],
              ] as const
            ).map(([sz, label]) => (
              <button
                key={sz}
                type="button"
                className={doc.settings.fontSize === sz ? `${styles.toolBtn} ${styles.toolBtnActive}` : styles.toolBtn}
                onClick={() => dispatch({ type: "updateSettings", patch: { fontSize: sz } })}
              >
                {label}
              </button>
            ))}
          </div>

          <div className={overTime ? `${styles.timerBox} ${styles.timerOver}` : styles.timerBox}>
            <ClockIcon size={14} />
            {showTimer ? (
              <button
                type="button"
                className="tabular"
                title="点击切换正计时 / 倒计时"
                onClick={() => setCountdown((c) => !c)}
              >
                {countdown ? `-${formatTime(displaySec)}` : formatTime(displaySec)}
              </button>
            ) : (
              <span>已隐藏</span>
            )}
            <button
              type="button"
              className={styles.timerAction}
              aria-label={paused ? "继续计时" : "暂停计时"}
              onClick={() => setPaused((p) => !p)}
            >
              {paused ? <PlayIcon size={13} /> : <PauseIcon size={13} />}
            </button>
            <button
              type="button"
              className={styles.timerAction}
              aria-label={showTimer ? "隐藏时间" : "显示时间"}
              onClick={() => setShowTimer((s) => !s)}
            >
              {showTimer ? <EyeOffIcon size={13} /> : <EyeIcon size={13} />}
            </button>
          </div>
        </div>
      </header>

      <SplitPane
        initialRatio={0.52}
        storageKey="ielts-split-exam"
        left={
          <ExamPassagePane
            passage={passage}
            fontSize={doc.settings.fontSize}
            highlights={highlights}
            activeHighlighter={highlighter}
            onAddHighlight={handleAddHighlight}
            onRemoveHighlight={(hlId) =>
              dispatch({ type: "removeHighlight", passageId: passage.id, highlightId: hlId })
            }
          />
        }
        right={
          <div className={styles.questionsPane}>
            {passage.groups.map((group, idx) => (
              <QuestionGroupView
                key={`${group.kind}-${idx}`}
                group={group}
                answers={answers}
                flags={flags}
                currentQuestion={current}
                onSelectCurrent={setCurrent}
                onAnswer={handleAnswer}
                onToggleFlag={handleToggleFlag}
              />
            ))}
          </div>
        }
      />

      <ExamFooterBar
        numbers={numbers}
        answers={answers}
        flags={flags}
        current={current}
        onJump={jumpToQuestion}
        onSubmitClick={() => setSubmitOpen(true)}
      />

      <Modal
        open={submitOpen}
        title="确认提交答卷"
        onClose={() => setSubmitOpen(false)}
        footer={
          <>
            <button type="button" className={btnStyles.btnSecondary} onClick={() => setSubmitOpen(false)}>
              继续检查
            </button>
            <button type="button" className={btnStyles.btnPrimary} onClick={handleConfirmSubmit}>
              确认交卷
            </button>
          </>
        }
      >
        <p className={styles.modalSummary}>
          当前已完成 <strong className="tabular">{answeredCount} / {numbers.length}</strong> 题，
          用时 <strong className="tabular">{formatTime(elapsedSec)}</strong>。
          {unanswered.length > 0 ? "以下题号尚未作答，点击可跳回补答：" : "全部题目均已填写，可以交卷查看精讲。"}
        </p>
        {unanswered.length > 0 ? (
          <div className={styles.unansweredGrid}>
            {unanswered.map((num) => (
              <button
                key={num}
                type="button"
                className={`${styles.qPill} tabular`}
                onClick={() => {
                  setSubmitOpen(false);
                  jumpToQuestion(num);
                }}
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
        onClose={() => setAbandonOpen(false)}
        footer={
          <>
            <button type="button" className={btnStyles.btnSecondary} onClick={() => setAbandonOpen(false)}>
              继续作答
            </button>
            <button type="button" className={btnStyles.btnDanger} onClick={handleConfirmAbandon}>
              确认放弃
            </button>
          </>
        }
      >
        <p className={styles.modalSummary} style={{ marginBottom: 0 }}>
          本轮未提交的作答与计时将被清除，不会计入历史成绩。
        </p>
      </Modal>
    </div>
  );
}

export function ExamPage({
  passage,
  onBack,
  onSubmitted,
  onAbandoned,
  onOpenReview,
}: {
  passage: Passage;
  onBack: () => void;
  onSubmitted: () => void;
  onAbandoned: (hasHistory: boolean) => void;
  onOpenReview: () => void;
}) {
  const { doc, dispatch } = useStore();
  const entry = doc.progress[passage.id];
  const active = entry?.active;

  const hasCompleted = (entry?.attempts.length ?? 0) > 0;

  if (!active) {
    const qTotal = passage.groups.reduce((s, g) => s + g.questions.length, 0);
    return (
      <div className={styles.shell}>
        <div className={styles.startCard}>
          <span className={styles.diffPill}>{passageName(passage.difficulty)}</span>
          <h1 className={styles.passageTitle} style={{ marginTop: 12, marginBottom: 6 }}>
            {passage.titleEn}
          </h1>
          <p className={styles.modalSummary}>
            {hasCompleted
              ? `${passage.titleZh} · 共 ${qTotal} 题 · 建议用时 ${passage.suggestedMinutes} 分钟`
              : `建议用时 ${passage.suggestedMinutes} 分钟`}
          </p>
          <div className={styles.footerActions}>
            <button
              type="button"
              className={btnStyles.btnPrimary}
              onClick={() => dispatch({ type: "startAttempt", id: passage.id })}
            >
              开始模拟作答
            </button>
            {hasCompleted ? (
              <button type="button" className={btnStyles.btnSecondary} onClick={onOpenReview}>
                查看已有精讲
              </button>
            ) : null}
            <button type="button" className={btnStyles.btnSecondary} onClick={onBack}>
              返回题库
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <LiveExam
      key={`${passage.id}-${active.startedAt}`}
      passage={passage}
      active={active}
      onBack={onBack}
      onSubmitted={onSubmitted}
      onAbandoned={() => onAbandoned(hasCompleted)}
    />
  );
}
