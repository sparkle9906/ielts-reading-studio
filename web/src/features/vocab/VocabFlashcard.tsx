import btnStyles from "../../components/Components.module.css";
import { ExternalLinkIcon } from "../../components/Icons.tsx";
import { PronounceButtons } from "../../components/PronounceButtons.tsx";
import { dictionaryUrl, type PoolVocab, type VocabRating } from "../../core/srs.ts";
import { LEVEL_NAMES } from "./vocabLevels.ts";
import { StarButton } from "./vocabShared.tsx";
import styles from "./WordsPage.module.css";

export type StudyMode = "en-zh" | "zh-en" | "spell";

export function VocabFlashcard({
  card,
  level,
  starred,
  studyMode,
  revealed,
  typed,
  hintShown,
  spellHit,
  onToggleStar,
  onTypedChange,
  onShowHint,
  onSubmitSpell,
  onReveal,
  onRate,
  onAdvance,
}: {
  card: PoolVocab;
  level: 0 | 1 | 2 | 3;
  starred: boolean;
  studyMode: StudyMode;
  revealed: boolean;
  typed: string;
  hintShown: boolean;
  spellHit: boolean | null;
  onToggleStar: () => void;
  onTypedChange: (value: string) => void;
  onShowHint: () => void;
  onSubmitSpell: () => void;
  onReveal: () => void;
  onRate: (rating: VocabRating) => void;
  onAdvance: () => void;
}) {
  const wordCountHint = card.word.trim().split(/\s+/).length;

  function renderActions() {
    if (studyMode === "spell") {
      if (!revealed) return null;
      return (
        <button type="button" className={styles.flipPromptBtn} onClick={onAdvance}>
          下一个 (Enter)
        </button>
      );
    }
    if (!revealed) {
      return (
        <button type="button" className={styles.flipPromptBtn} onClick={onReveal}>
          显示答案 (Space)
        </button>
      );
    }
    return (
      <div className={styles.ratingRow}>
        <button type="button" className={styles.rateAgain} onClick={() => onRate("again")}>
          1 · 不认识
        </button>
        <button type="button" className={styles.rateHard} onClick={() => onRate("hard")}>
          2 · 模糊 (1天后)
        </button>
        <button type="button" className={styles.rateGood} onClick={() => onRate("good")}>
          3 · 认识 (延长间隔)
        </button>
      </div>
    );
  }

  return (
    <article className={styles.card}>
      <div className={styles.cardHead}>
        <span className={styles.levelBadge}>{LEVEL_NAMES[level]}</span>
        <div className={styles.cardTools}>
          <PronounceButtons word={card.word} size="md" />
          <StarButton
            starred={starred}
            size={16}
            ariaLabel={starred ? "取消重点收藏" : "收藏到重点词本"}
            onClick={onToggleStar}
          />
        </div>
      </div>

      <div className={styles.promptBody}>
        {studyMode === "en-zh" ? (
          <>
            <h2 className={styles.bigWord}>{card.word}</h2>
            <p className={styles.metaLine}>
              {card.ipa ? `${card.ipa} · ` : ""}
              {card.pos}
            </p>
          </>
        ) : (
          <>
            <h2 className={styles.bigGloss}>{card.glossZh || card.word}</h2>
            <p className={styles.metaLine}>
              {card.pos}
              {wordCountHint > 1 ? ` · 短语 (${wordCountHint} 个词)` : ""}
              {hintShown ? ` · 首字母提示：${card.word.slice(0, 2)}…` : ""}
            </p>
          </>
        )}

        {studyMode === "spell" && !revealed ? (
          <div className={styles.spellRow}>
            <input
              type="text"
              autoFocus
              autoComplete="off"
              className={styles.spellInput}
              placeholder="输入英文拼写，按 Enter 检查…"
              value={typed}
              onChange={(e) => onTypedChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") onSubmitSpell();
              }}
            />
            <button type="button" className={btnStyles.btnSecondary} onClick={onShowHint}>
              提示
            </button>
            <button type="button" className={btnStyles.btnPrimary} onClick={onSubmitSpell}>
              核对
            </button>
          </div>
        ) : null}

        {revealed ? (
          <div className={styles.revealBox}>
            {studyMode === "spell" && spellHit !== null ? (
              spellHit ? (
                <p className={styles.typedHit}>✓ 拼写正确</p>
              ) : (
                <p className={styles.typedMiss}>你的拼写：{typed || "（空）"}</p>
              )
            ) : null}

            <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
              <strong className="serif" style={{ fontSize: 24 }}>
                {card.word}
              </strong>
              {card.ipa ? <span style={{ color: "var(--text-muted)", fontSize: 14 }}>{card.ipa}</span> : null}
              <a
                href={dictionaryUrl(card.word)}
                target="_blank"
                rel="noreferrer"
                style={{ fontSize: 12, display: "inline-flex", alignItems: "center", gap: 3 }}
              >
                剑桥词典 <ExternalLinkIcon size={12} />
              </a>
            </div>

            {studyMode === "en-zh" ? (
              <p className={styles.detailText} style={{ color: "var(--text-primary)", fontWeight: 600 }}>
                {card.glossZh}
              </p>
            ) : null}
            {card.otherSenses ? <p className={styles.detailText}>其他义项：{card.otherSenses}</p> : null}
            {card.collocations ? <p className={styles.detailText}>常见搭配：{card.collocations}</p> : null}
            {card.exampleEn ? (
              <p className={styles.detailText}>
                <span className="serif">{card.exampleEn}</span>
                {card.exampleZh ? (
                  <>
                    <br />
                    {card.exampleZh}
                  </>
                ) : null}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      {renderActions()}
    </article>
  );
}
