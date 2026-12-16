import { findQuoteRanges } from "../../core/quoteMatch.ts";
import { buildTextSegments } from "../../core/textSegments.ts";
import type { Passage, PassageHighlight, Vocab } from "../../types/domain.ts";
import styles from "./ReviewPage.module.css";

export function ReviewPassagePane({
  passage,
  highlights,
  showTranslation,
  showVocab,
  activeLocateParagraph,
  activeLocateQuote,
  onPickVocab,
}: {
  passage: Passage;
  highlights: PassageHighlight[];
  showTranslation: boolean;
  showVocab: boolean;
  activeLocateParagraph?: string;
  activeLocateQuote?: string;
  onPickVocab: (vocab: Vocab, rect: DOMRect) => void;
}) {
  const vocabByLower = new Map<string, Vocab>();
  for (const item of passage.vocab) {
    vocabByLower.set(item.word.toLowerCase(), item);
  }

  return (
    <div className={styles.passagePane}>
      <h1 className={styles.passageTitle}>{passage.titleEn}</h1>
      <p className={styles.passageSubTitle}>{passage.titleZh}</p>

      {passage.paragraphs.map((paragraph) => {
        const paraHighlights = highlights.filter((h) => h.paragraphLabel === paragraph.label);
        const matchEvidence =
          activeLocateQuote && (!activeLocateParagraph || activeLocateParagraph === paragraph.label)
            ? findQuoteRanges(paragraph.en, activeLocateQuote)
            : [];
        const segments = buildTextSegments(
          paragraph.en,
          paraHighlights,
          matchEvidence,
          showVocab ? passage.vocab : [],
        );

        return (
          <div className={styles.paraRow} key={paragraph.label} id={`review-p-${paragraph.label}`}>
            <span className={styles.paraLabel}>{paragraph.label}</span>
            <div>
              <p className={styles.paraEn}>
                {segments.map((seg) => {
                  const classNames: string[] = [];
                  if (seg.isEvidence) classNames.push("evidence-mark");
                  else if (seg.highlight?.color === "yellow") classNames.push("hl-yellow");
                  else if (seg.highlight?.color === "cyan") classNames.push("hl-cyan");

                  const vocab = seg.vocabWord ? vocabByLower.get(seg.vocabWord.toLowerCase()) : undefined;
                  if (vocab) {
                    return (
                      <button
                        key={seg.start}
                        type="button"
                        className={[...classNames, styles.vocabTerm].filter(Boolean).join(" ")}
                        onClick={(e) => onPickVocab(vocab, e.currentTarget.getBoundingClientRect())}
                      >
                        {seg.text}
                      </button>
                    );
                  }
                  if (classNames.length) {
                    return (
                      <span key={seg.start} className={classNames.join(" ")}>
                        {seg.text}
                      </span>
                    );
                  }
                  return <span key={seg.start}>{seg.text}</span>;
                })}
              </p>
              {showTranslation && paragraph.zh ? <p className={styles.paraZh}>{paragraph.zh}</p> : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
