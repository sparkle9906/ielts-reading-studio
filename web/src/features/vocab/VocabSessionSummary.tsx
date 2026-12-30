import btnStyles from "../../components/Components.module.css";
import { PronounceButtons } from "../../components/PronounceButtons.tsx";
import type { PoolVocab } from "../../core/srs.ts";
import type { VocabSrsState } from "../../types/domain.ts";
import { StarButton } from "./vocabShared.tsx";
import styles from "./WordsPage.module.css";

export function VocabSessionSummary({
  totalCount,
  goodCount,
  missed,
  vocabSrs,
  onToggleStar,
  onRetryMissed,
  onStartNew,
}: {
  totalCount: number;
  goodCount: number;
  missed: PoolVocab[];
  vocabSrs: Record<string, VocabSrsState>;
  onToggleStar: (word: string) => void;
  onRetryMissed: () => void;
  onStartNew: () => void;
}) {
  return (
    <div className={styles.summaryCard}>
      <h2 style={{ margin: "0 0 14px", fontSize: 20 }}>本轮复习完成</h2>

      <div className={styles.summaryStats}>
        <div className={styles.statBox}>
          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>本轮总数</div>
          <div className="tabular" style={{ fontSize: 22, fontWeight: 600 }}>
            {totalCount}
          </div>
        </div>
        <div className={styles.statBox}>
          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>记住 / 掌握</div>
          <div className="tabular" style={{ fontSize: 22, fontWeight: 600, color: "var(--success)" }}>
            {goodCount}
          </div>
        </div>
        <div className={styles.statBox}>
          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>需加强</div>
          <div className="tabular" style={{ fontSize: 22, fontWeight: 600, color: "var(--danger)" }}>
            {missed.length}
          </div>
        </div>
      </div>

      {missed.length > 0 ? (
        <>
          <h3 style={{ margin: "0 0 10px", fontSize: 14 }}>本轮薄弱词清单</h3>
          <div className={styles.missList}>
            {missed.map((item) => {
              const starred = vocabSrs[item.word.toLowerCase()]?.starred === true;
              return (
                <div key={item.word} className={styles.missItem}>
                  <div>
                    <strong>{item.word}</strong>{" "}
                    <span style={{ color: "var(--text-muted)", fontSize: 13 }}>{item.ipa}</span>
                    <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>{item.glossZh}</div>
                  </div>
                  <div className={styles.cardTools}>
                    <PronounceButtons word={item.word} size="sm" />
                    <StarButton starred={starred} onClick={() => onToggleStar(item.word)} />
                  </div>
                </div>
              );
            })}
          </div>
        </>
      ) : null}

      <div className={styles.controls}>
        {missed.length > 0 ? (
          <button type="button" className={btnStyles.btnSecondary} onClick={onRetryMissed}>
            仅重练本轮错词 ({missed.length})
          </button>
        ) : null}
        <button type="button" className={btnStyles.btnPrimary} onClick={onStartNew}>
          开始新一轮
        </button>
      </div>
    </div>
  );
}
