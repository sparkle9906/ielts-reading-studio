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
import { formatTime, passageShort } from "../../core/format.ts";
import type { HighlightColor, Passage, Settings } from "../../types/domain.ts";
import styles from "./ExamPage.module.css";

const FONT_SIZE_BUTTONS: readonly [Settings["fontSize"], string][] = [
  ["sm", "A-"],
  ["md", "A"],
  ["lg", "A+"],
];

export function ExamTopBar({
  passage,
  fontSize,
  highlightsCount,
  highlighter,
  overTime,
  showTimer,
  countdown,
  displaySec,
  paused,
  onBack,
  onAbandonClick,
  onChangeHighlighter,
  onClearHighlights,
  onChangeFontSize,
  onToggleCountdown,
  onTogglePaused,
  onToggleShowTimer,
}: {
  passage: Passage;
  fontSize: Settings["fontSize"];
  highlightsCount: number;
  highlighter: HighlightColor | null;
  overTime: boolean;
  showTimer: boolean;
  countdown: boolean;
  displaySec: number;
  paused: boolean;
  onBack: () => void;
  onAbandonClick: () => void;
  onChangeHighlighter: (color: HighlightColor | null) => void;
  onClearHighlights: () => void;
  onChangeFontSize: (size: Settings["fontSize"]) => void;
  onToggleCountdown: () => void;
  onTogglePaused: () => void;
  onToggleShowTimer: () => void;
}) {
  return (
    <header className={styles.topBar}>
      <div className={styles.topLeft}>
        <button type="button" className={styles.backBtn} onClick={onBack}>
          <ChevronLeftIcon size={16} />
          题库
        </button>
        <button type="button" className={styles.abandonBtn} onClick={onAbandonClick}>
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
            onClick={() => onChangeHighlighter(null)}
            title="关闭划词高亮"
          >
            <HighlighterIcon size={13} />
            关闭
          </button>
          <button
            type="button"
            className={highlighter === "yellow" ? `${styles.toolBtn} ${styles.toolBtnActive}` : styles.toolBtn}
            onClick={() => onChangeHighlighter("yellow")}
            title="黄色荧光笔"
          >
            <span className={styles.swatchYellow} />
            黄标
          </button>
          <button
            type="button"
            className={highlighter === "cyan" ? `${styles.toolBtn} ${styles.toolBtnActive}` : styles.toolBtn}
            onClick={() => onChangeHighlighter("cyan")}
            title="青色荧光笔"
          >
            <span className={styles.swatchCyan} />
            青标
          </button>
          {highlightsCount > 0 ? (
            <button type="button" className={styles.toolBtn} title="清空本文全部高亮" onClick={onClearHighlights}>
              <TrashIcon size={13} />
            </button>
          ) : null}
        </div>

        <div className={styles.toolGroup} role="group" aria-label="文章字号">
          {FONT_SIZE_BUTTONS.map(([sz, label]) => (
            <button
              key={sz}
              type="button"
              className={fontSize === sz ? `${styles.toolBtn} ${styles.toolBtnActive}` : styles.toolBtn}
              onClick={() => onChangeFontSize(sz)}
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
              onClick={onToggleCountdown}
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
            onClick={onTogglePaused}
          >
            {paused ? <PlayIcon size={13} /> : <PauseIcon size={13} />}
          </button>
          <button
            type="button"
            className={styles.timerAction}
            aria-label={showTimer ? "隐藏时间" : "显示时间"}
            onClick={onToggleShowTimer}
          >
            {showTimer ? <EyeOffIcon size={13} /> : <EyeIcon size={13} />}
          </button>
        </div>
      </div>
    </header>
  );
}
