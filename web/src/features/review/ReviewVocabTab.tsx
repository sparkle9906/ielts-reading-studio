import btnStyles from "../../components/Components.module.css";
import { ExternalLinkIcon, StarIcon } from "../../components/Icons.tsx";
import { PronounceButtons } from "../../components/PronounceButtons.tsx";
import { dictionaryUrl } from "../../core/srs.ts";
import type { Vocab, VocabSrsState } from "../../types/domain.ts";
import styles from "./ReviewPage.module.css";

export function ReviewVocabTab({
  vocab,
  vocabSrs,
  onToggleStar,
  onPracticeVocab,
}: {
  vocab: Vocab[];
  vocabSrs: Record<string, VocabSrsState>;
  onToggleStar: (word: string) => void;
  onPracticeVocab: () => void;
}) {
  return (
    <>
      {vocab.length > 0 ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 12,
          }}
        >
          <span style={{ fontSize: 13, color: "var(--text-secondary)" }}>共 {vocab.length} 词</span>
          <button
            type="button"
            className={btnStyles.btnSecondary}
            style={{ padding: "5px 11px", fontSize: 12.5 }}
            onClick={onPracticeVocab}
          >
            测一测本篇词汇 →
          </button>
        </div>
      ) : null}
      {vocab.map((item) => {
        const starred = vocabSrs[item.word.toLowerCase()]?.starred === true;
        return (
          <article key={item.word} className={styles.vocabCard}>
            <div className={styles.vocabHead}>
              <div className={styles.vocabWordRow}>
                <span className={styles.vocabWord}>{item.word}</span>
                {item.ipa ? <span className={styles.vocabIpa}>{item.ipa}</span> : null}
                {item.pos ? <span className={styles.vocabPos}>{item.pos}</span> : null}
              </div>
              <div className={styles.vocabActions}>
                <PronounceButtons word={item.word} size="sm" />
                <button
                  type="button"
                  className={starred ? `${styles.iconAction} ${styles.iconActionStar}` : styles.iconAction}
                  aria-label="收藏"
                  onClick={() => onToggleStar(item.word)}
                >
                  <StarIcon size={15} filled={starred} />
                </button>
                <a
                  href={dictionaryUrl(item.word)}
                  target="_blank"
                  rel="noreferrer"
                  className={styles.iconAction}
                  aria-label="剑桥词典"
                >
                  <ExternalLinkIcon size={14} />
                </a>
              </div>
            </div>
            <p className={styles.vocabDetail}>
              <strong>{item.glossZh}</strong>
              {item.otherSenses ? `（其他：${item.otherSenses}）` : ""}
            </p>
            {item.collocations ? <p className={styles.vocabDetail}>搭配：{item.collocations}</p> : null}
            {item.usage ? <p className={styles.vocabDetail}>用法：{item.usage}</p> : null}
            {item.exampleEn ? (
              <p className={styles.vocabDetail}>
                <span className="serif">{item.exampleEn}</span>
                {item.exampleZh ? ` — ${item.exampleZh}` : ""}
              </p>
            ) : null}
          </article>
        );
      })}
    </>
  );
}
