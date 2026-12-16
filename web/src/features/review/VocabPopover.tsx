import { useEffect } from "react";
import { CloseIcon, ExternalLinkIcon, StarIcon } from "../../components/Icons.tsx";
import { PronounceButtons } from "../../components/PronounceButtons.tsx";
import { dictionaryUrl } from "../../core/srs.ts";
import type { Vocab } from "../../types/domain.ts";
import styles from "./ReviewPage.module.css";

export function VocabPopover({
  vocab,
  anchorRect,
  starred,
  onToggleStar,
  onClose,
}: {
  vocab: Vocab;
  anchorRect: { top: number; left: number; bottom: number };
  starred: boolean;
  onToggleStar: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const width = 380;
  const left = Math.max(12, Math.min(anchorRect.left, window.innerWidth - width - 12));
  const preferBelow = anchorRect.bottom + 240 < window.innerHeight;
  const top = preferBelow
    ? anchorRect.bottom + 8
    : Math.max(12, anchorRect.top - 240);

  return (
    <div
      className={styles.popover}
      style={{ top, left, width: `min(${width}px, calc(100vw - 24px))` }}
      role="dialog"
      aria-label={`词汇 ${vocab.word}`}
    >
      <div className={styles.vocabHead}>
        <div className={styles.vocabWordRow}>
          <span className={styles.vocabWord}>{vocab.word}</span>
          {vocab.ipa ? <span className={styles.vocabIpa}>{vocab.ipa}</span> : null}
          {vocab.pos ? <span className={styles.vocabPos}>{vocab.pos}</span> : null}
        </div>
        <div className={styles.vocabActions}>
          <button
            type="button"
            className={starred ? `${styles.iconAction} ${styles.iconActionStar}` : styles.iconAction}
            aria-label={starred ? "取消重点收藏" : "收藏到重点复习"}
            onClick={onToggleStar}
          >
            <StarIcon size={15} filled={starred} />
          </button>
          <button type="button" className={styles.iconAction} aria-label="关闭词卡" onClick={onClose}>
            <CloseIcon size={15} />
          </button>
        </div>
      </div>

      <div style={{ marginBottom: 8 }}>
        <PronounceButtons word={vocab.word} size="sm" />
      </div>

      <p className={styles.vocabDetail}>
        <strong>释义：</strong>
        {vocab.glossZh || "—"}
      </p>
      {vocab.otherSenses ? (
        <p className={styles.vocabDetail}>其他义项：{vocab.otherSenses}</p>
      ) : null}
      {vocab.collocations ? (
        <p className={styles.vocabDetail}>搭配：{vocab.collocations}</p>
      ) : null}
      {vocab.exampleEn ? (
        <p className={styles.vocabDetail} style={{ marginTop: 8 }}>
          <span className="serif">{vocab.exampleEn}</span>
          {vocab.exampleZh ? <><br />{vocab.exampleZh}</> : null}
        </p>
      ) : null}

      <div className={styles.popoverFoot}>
        <button type="button" onClick={onToggleStar} style={{ color: starred ? "var(--warning)" : "var(--text-secondary)", fontWeight: 500 }}>
          {starred ? "★ 已加入重点词本" : "☆ 加入重点词本"}
        </button>
        <a
          href={dictionaryUrl(vocab.word)}
          target="_blank"
          rel="noreferrer"
          style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
        >
          剑桥词典 <ExternalLinkIcon size={12} />
        </a>
      </div>
    </div>
  );
}
