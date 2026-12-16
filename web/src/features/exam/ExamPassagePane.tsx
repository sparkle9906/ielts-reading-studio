import { buildTextSegments } from "../../core/textSegments.ts";
import type { HighlightColor, Passage, PassageHighlight } from "../../types/domain.ts";
import styles from "./ExamPage.module.css";

function selectionOffsets(paraEl: HTMLElement): { start: number; end: number } | null {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!paraEl.contains(range.startContainer) || !paraEl.contains(range.endContainer)) {
    return null;
  }
  const pre = document.createRange();
  pre.selectNodeContents(paraEl);
  pre.setEnd(range.startContainer, range.startOffset);
  const start = pre.toString().length;
  const length = range.toString().length;
  if (length <= 0) return null;
  return { start, end: start + length };
}

export function ExamPassagePane({
  passage,
  fontSize,
  highlights,
  activeHighlighter,
  onAddHighlight,
  onRemoveHighlight,
}: {
  passage: Passage;
  fontSize: "sm" | "md" | "lg";
  highlights: PassageHighlight[];
  activeHighlighter: HighlightColor | null;
  onAddHighlight: (paragraphLabel: string, start: number, end: number, color: HighlightColor) => void;
  onRemoveHighlight: (highlightId: string) => void;
}) {
  const fontClass =
    fontSize === "sm" ? styles.fontSm : fontSize === "lg" ? styles.fontLg : styles.fontMd;

  function handleMouseUp(label: string, el: HTMLParagraphElement) {
    if (!activeHighlighter) return;
    const offsets = selectionOffsets(el);
    if (!offsets) return;
    onAddHighlight(label, offsets.start, offsets.end, activeHighlighter);
    window.getSelection()?.removeAllRanges();
  }

  return (
    <div className={styles.paneInner}>
      <h1 className={styles.passageTitle}>{passage.titleEn}</h1>
      {passage.paragraphs.map((paragraph) => {
        const paraHighlights = highlights.filter((h) => h.paragraphLabel === paragraph.label);
        const segments = buildTextSegments(paragraph.en, paraHighlights, [], []);

        return (
          <div className={styles.paraRow} key={paragraph.label} id={`exam-p-${paragraph.label}`}>
            <span className={styles.paraLabel}>{paragraph.label}</span>
            <p
              className={`${styles.paraBody} ${fontClass}`}
              onMouseUp={(e) => handleMouseUp(paragraph.label, e.currentTarget)}
            >
              {segments.map((seg) => {
                if (!seg.highlight) {
                  return <span key={seg.start}>{seg.text}</span>;
                }
                const hl = seg.highlight;
                const cls = hl.color === "yellow" ? "hl-yellow" : "hl-cyan";
                return (
                  <span
                    key={`${seg.start}-${hl.id}`}
                    className={`${cls} ${styles.hlClickable}`}
                    title="点击移除高亮"
                    onClick={() => {
                      const sel = window.getSelection();
                      if (sel && !sel.isCollapsed) return;
                      onRemoveHighlight(hl.id);
                    }}
                  >
                    {seg.text}
                  </span>
                );
              })}
            </p>
          </div>
        );
      })}
    </div>
  );
}
