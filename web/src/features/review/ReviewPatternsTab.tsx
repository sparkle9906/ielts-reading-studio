import type { Pattern } from "../../types/domain.ts";
import styles from "./ReviewPage.module.css";

export function ReviewPatternsTab({ patterns }: { patterns: Pattern[] }) {
  if (patterns.length === 0) {
    return (
      <div className={styles.vocabCard} style={{ color: "var(--text-muted)" }}>
        本篇暂未收录高级句型。
      </div>
    );
  }

  return (
    <>
      {patterns.map((pat, idx) => (
        <article key={`${pat.structure}-${idx}`} className={styles.patternCard}>
          <p className={styles.patternStruct}>{pat.structure}</p>
          {pat.usage ? <p className={styles.vocabDetail}>{pat.usage}</p> : null}
          {pat.quote ? <blockquote className={styles.patternQuote}>{pat.quote}</blockquote> : null}
        </article>
      ))}
    </>
  );
}
