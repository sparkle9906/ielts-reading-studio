import { useMemo, useState } from "react";
import btnStyles from "../../components/Components.module.css";
import { SearchIcon } from "../../components/Icons.tsx";
import { extractParaphrases, highlightExampleSegments } from "../../core/paraphrases.ts";
import { useStore } from "../../store/useStore.ts";
import styles from "./ParaphrasesPage.module.css";

export function ParaphrasesPage({
  onGoLibrary,
  onJumpReview,
}: {
  onGoLibrary: () => void;
  onJumpReview: (passageId: string, questionNumber: number) => void;
}) {
  const { doc, passages } = useStore();
  const allItems = useMemo(
    () => extractParaphrases(passages, doc.progress),
    [passages, doc.progress],
  );

  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allItems;
    return allItems.filter(
      (item) =>
        item.stemExpr.toLowerCase().includes(q) ||
        item.passageExpr.toLowerCase().includes(q) ||
        (item.note?.toLowerCase().includes(q) ?? false) ||
        (item.exampleEn?.toLowerCase().includes(q) ?? false) ||
        (item.exampleZh?.toLowerCase().includes(q) ?? false),
    );
  }, [allItems, query]);

  if (allItems.length === 0) {
    return (
      <div className={styles.page}>
        <div className={btnStyles.errorCard}>
          <h2 className={btnStyles.errorTitle}>暂无同义替换记录</h2>
          <p className={btnStyles.errorMsg}>完成阅读文章后，同义替换、原文例句与翻译会自动沉淀到这里。</p>
          <button type="button" className={btnStyles.btnPrimary} onClick={onGoLibrary}>
            前往题库刷题
          </button>
        </div>
      </div>
    );
  }

  const trimmedQuery = query.trim();

  return (
    <div className={styles.page}>
      <div className={styles.toolbar}>
        <div className={styles.searchWrap}>
          <SearchIcon size={14} className={styles.searchIcon} />
          <input
            type="search"
            className={styles.searchInput}
            placeholder="搜索替换表达、例句或中文翻译…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <span className={`${styles.countBadge} tabular`}>
          {trimmedQuery ? `${filtered.length} / ${allItems.length} 组` : `共 ${allItems.length} 组`}
        </span>
      </div>

      {filtered.length === 0 ? (
        <div className={styles.emptySearch}>没有找到与「{trimmedQuery}」相关的同义替换</div>
      ) : (
        <div className={styles.list}>
          {filtered.map((item) => {
            const segments = item.exampleEn
              ? highlightExampleSegments(item.exampleEn, item.passageExpr)
              : [];
            return (
              <article key={item.id} className={styles.itemCard}>
                <div className={styles.cardHead}>
                  <div className={styles.pairBlock}>
                    <div className={styles.pairLine}>
                      <span className={styles.stemExpr}>{item.stemExpr}</span>
                      <span className={styles.approxMark}>≈</span>
                      <span className={styles.passageExpr}>{item.passageExpr}</span>
                    </div>
                    {item.note ? <p className={styles.noteText}>{item.note}</p> : null}
                  </div>
                  <button
                    type="button"
                    className={styles.jumpLink}
                    onClick={() => onJumpReview(item.passageId, item.questionNumber)}
                  >
                    查看精讲 →
                  </button>
                </div>

                {item.exampleEn || item.exampleZh ? (
                  <div className={styles.exampleBox}>
                    {segments.length > 0 ? (
                      <p className={styles.exampleEn}>
                        {segments.map((seg, idx) =>
                          seg.hit ? (
                            <span key={idx} className={styles.exampleMark}>
                              {seg.text}
                            </span>
                          ) : (
                            <span key={idx}>{seg.text}</span>
                          ),
                        )}
                      </p>
                    ) : null}
                    {item.exampleZh ? <p className={styles.exampleZh}>{item.exampleZh}</p> : null}
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
