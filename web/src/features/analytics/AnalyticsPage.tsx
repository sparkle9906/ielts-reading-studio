import { useMemo, useState } from "react";
import btnStyles from "../../components/Components.module.css";
import { SparklesIcon } from "../../components/Icons.tsx";
import { SelectMenu, type SelectOption } from "../../components/SelectMenu.tsx";
import { computeAnalytics } from "../../core/band.ts";
import { formatDateShort } from "../../core/format.ts";
import { ERROR_TAGS, ERROR_TAG_META, KIND_LABELS } from "../../core/instructions.ts";
import { useStore } from "../../store/useStore.ts";
import type { ErrorTag, QuestionKind } from "../../types/domain.ts";
import styles from "./AnalyticsPage.module.css";

export function AnalyticsPage({
  onJumpReview,
  onPracticeWeakKinds,
}: {
  onJumpReview: (passageId: string, questionNumber: number) => void;
  onPracticeWeakKinds: (kinds: QuestionKind[]) => void;
}) {
  const { doc, passages, dispatch } = useStore();
  const analytics = useMemo(
    () => computeAnalytics(passages, doc.progress),
    [passages, doc.progress],
  );

  const [kindFilter, setKindFilter] = useState<"all" | QuestionKind>("all");
  const [tagFilter, setTagFilter] = useState<"all" | "untagged" | ErrorTag>("all");

  const weakestKinds = useMemo(
    () => analytics.kindStats.filter((k) => k.accuracy < 80).slice(0, 2).map((k) => k.kind),
    [analytics.kindStats],
  );

  const topErrorTag = analytics.errorTagStats[0];
  const maxTagCount = Math.max(1, ...analytics.errorTagStats.map((s) => s.count));

  const filteredWrong = useMemo(
    () =>
      analytics.wrongItems.filter((item) => {
        if (kindFilter !== "all" && item.kind !== kindFilter) return false;
        if (tagFilter === "untagged" && item.errorTag) return false;
        if (tagFilter !== "all" && tagFilter !== "untagged" && item.errorTag !== tagFilter) return false;
        return true;
      }),
    [analytics.wrongItems, kindFilter, tagFilter],
  );

  const kindFilterOptions = useMemo<SelectOption<"all" | QuestionKind>[]>(
    () => [
      { value: "all", label: "全部题型" },
      ...(Object.entries(KIND_LABELS) as [QuestionKind, { en: string; zh: string }][]).map(([k, meta]) => ({
        value: k,
        label: meta.zh,
      })),
    ],
    [],
  );

  const tagFilterOptions = useMemo<SelectOption<"all" | "untagged" | ErrorTag>[]>(
    () => [
      { value: "all", label: "全部错因" },
      { value: "untagged", label: `未归因错题 (${analytics.untaggedWrongCount})` },
      ...ERROR_TAGS.map((tag) => ({
        value: tag,
        label: ERROR_TAG_META[tag].label,
      })),
    ],
    [analytics.untaggedWrongCount],
  );

  const chartPoints = analytics.timeline.slice(-15);

  return (
    <div className={styles.page}>
      <section className={styles.kpiRow}>
        <div className={styles.kpiCard}>
          <div className={styles.kpiLabel}>估算 Band</div>
          <div className={`${styles.kpiVal} tabular`}>
            {analytics.estimatedBand != null ? analytics.estimatedBand.toFixed(1) : "—"}
          </div>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiLabel}>累计正确率</div>
          <div className={`${styles.kpiVal} tabular`}>{analytics.overallAccuracy}%</div>
          <div className={styles.kpiSub}>
            {analytics.totalCorrect} / {analytics.totalQuestions} 题
          </div>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiLabel}>已完成篇目</div>
          <div className={`${styles.kpiVal} tabular`}>
            {analytics.completedPassages} / {analytics.totalPassages}
          </div>
          <div className={styles.kpiSub}>{analytics.totalAttempts} 轮作答</div>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiLabel}>错因已归类</div>
          <div className={`${styles.kpiVal} tabular`}>
            {analytics.totalWrongCount - analytics.untaggedWrongCount} / {analytics.totalWrongCount}
          </div>
          <div className={styles.kpiSub}>
            {analytics.untaggedWrongCount > 0 ? `${analytics.untaggedWrongCount} 待标注` : "已全部标注"}
          </div>
        </div>
      </section>

      <div className={styles.twoCol}>
        <section className={styles.panel}>
          <div className={styles.panelHead}>
            <h2 className={styles.panelTitle}>7 大题型正确率排行</h2>
            {weakestKinds.length > 0 ? (
              <button
                type="button"
                className={btnStyles.btnSecondary}
                style={{ padding: "5px 10px", fontSize: 12 }}
                onClick={() => onPracticeWeakKinds(weakestKinds)}
              >
                <SparklesIcon size={13} />
                针对弱项 AI 出题
              </button>
            ) : null}
          </div>

          {analytics.kindStats.length === 0 ? (
            <p style={{ color: "var(--text-muted)", fontSize: 13 }}>完成至少一篇阅读后显示各题型表现。</p>
          ) : (
            analytics.kindStats.map((item) => {
              const barCls =
                item.accuracy < 65
                  ? `${styles.barFill} ${styles.barFillWeak}`
                  : item.accuracy < 80
                    ? `${styles.barFill} ${styles.barFillMid}`
                    : `${styles.barFill} ${styles.barFillGood}`;
              return (
                <div key={item.kind} className={styles.barRow}>
                  <span className={styles.barLabel} title={KIND_LABELS[item.kind].zh}>
                    {KIND_LABELS[item.kind].zh}
                  </span>
                  <div className={styles.barTrack}>
                    <div className={barCls} style={{ width: `${item.accuracy}%` }} />
                  </div>
                  <span className={`${styles.barVal} tabular`}>
                    {item.accuracy}% ({item.correct}/{item.total})
                  </span>
                </div>
              );
            })
          )}
        </section>

        <section className={styles.panel}>
          <div className={styles.panelHead}>
            <h2 className={styles.panelTitle}>错因分布统计</h2>
          </div>

          {analytics.errorTagStats.length === 0 ? (
            <div style={{ color: "var(--text-muted)", fontSize: 13 }}>暂无错因标签</div>
          ) : (
            <>
              {analytics.errorTagStats.map((stat) => (
                <div key={stat.tag} className={styles.barRow}>
                  <span className={styles.barLabel}>{ERROR_TAG_META[stat.tag].label}</span>
                  <div className={styles.barTrack}>
                    <div
                      className={`${styles.barFill} ${styles.barFillWeak}`}
                      style={{ width: `${Math.round((stat.count / maxTagCount) * 100)}%` }}
                    />
                  </div>
                  <span className={`${styles.barVal} tabular`}>{stat.count} 题</span>
                </div>
              ))}
              {topErrorTag ? (
                <div className={styles.tipBanner}>
                  <strong>首要提分建议（{ERROR_TAG_META[topErrorTag.tag].label}）：</strong>
                  {ERROR_TAG_META[topErrorTag.tag].tip}
                </div>
              ) : null}
            </>
          )}
        </section>
      </div>

      {chartPoints.length > 0 ? (
        <section className={styles.panel} style={{ marginBottom: 18 }}>
          <div className={styles.panelHead}>
            <h2 className={styles.panelTitle}>近期作答正确率走势（最近 {chartPoints.length} 轮）</h2>
          </div>
          <div className={styles.chartWrap}>
            <svg viewBox="0 0 820 190" width="100%" height="190" role="img" aria-label="近期作答正确率走势图">
              {[25, 50, 75, 100].map((pct) => {
                const y = 150 - (pct / 100) * 120;
                return (
                  <g key={pct}>
                    <line x1="40" y1={y} x2="800" y2={y} stroke="#e2e8f0" strokeDasharray="3 3" />
                    <text x="8" y={y + 4} fontSize="11" fill="#64748b">
                      {pct}%
                    </text>
                  </g>
                );
              })}

              {chartPoints.length > 1 ? (
                <polyline
                  fill="none"
                  stroke="#1d4ed8"
                  strokeWidth="2.5"
                  points={chartPoints
                    .map((pt, i) => {
                      const x = 60 + (i * 720) / Math.max(1, chartPoints.length - 1);
                      const y = 150 - (pt.accuracy / 100) * 120;
                      return `${x},${y}`;
                    })
                    .join(" ")}
                />
              ) : null}

              {chartPoints.map((pt, i) => {
                const x =
                  chartPoints.length === 1
                    ? 400
                    : 60 + (i * 720) / Math.max(1, chartPoints.length - 1);
                const y = 150 - (pt.accuracy / 100) * 120;
                return (
                  <g key={pt.attemptId}>
                    <circle cx={x} cy={y} r="5" fill="#1d4ed8" stroke="#ffffff" strokeWidth="2">
                      <title>{`${pt.titleZh} (${pt.correct}/${pt.total} · ${pt.accuracy}%)`}</title>
                    </circle>
                    <text x={x} y={y - 10} textAnchor="middle" fontSize="11" fontWeight="600" fill="#0f172a">
                      {pt.accuracy}%
                    </text>
                    <text x={x} y={175} textAnchor="middle" fontSize="10" fill="#64748b">
                      {formatDateShort(pt.completedAt).slice(5)}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </section>
      ) : null}

      <section className={styles.panel}>
        <div className={styles.panelHead}>
          <h2 className={styles.panelTitle}>个人错题本 ({filteredWrong.length})</h2>
          <div className={styles.filterBar}>
            <SelectMenu
              ariaLabel="按题型筛选错题"
              prefix="题型"
              align="right"
              value={kindFilter}
              options={kindFilterOptions}
              onChange={setKindFilter}
            />

            <SelectMenu
              ariaLabel="按错因筛选错题"
              prefix="错因"
              align="right"
              value={tagFilter}
              options={tagFilterOptions}
              onChange={setTagFilter}
            />
          </div>
        </div>

        {filteredWrong.length === 0 ? (
          <p style={{ color: "var(--text-muted)", fontSize: 13 }}>当前筛选条件下没有错题。</p>
        ) : (
          <div className={styles.wrongList}>
            {filteredWrong.map((item) => (
              <article key={`${item.passageId}-${item.attemptId}-${item.questionNumber}`} className={styles.wrongItem}>
                <div className={styles.wrongTop}>
                  <div className={styles.wrongMeta}>
                    <span className={`${styles.qBadge} tabular`}>Q{item.questionNumber}</span>
                    <strong>{item.passageTitleZh}</strong>
                    <span>· {KIND_LABELS[item.kind].zh}</span>
                    {item.locateParagraph ? <span>· {item.locateParagraph} 段</span> : null}
                  </div>
                  <button
                    type="button"
                    className={btnStyles.btnSecondary}
                    style={{ padding: "4px 10px", fontSize: 12 }}
                    onClick={() => onJumpReview(item.passageId, item.questionNumber)}
                  >
                    去精讲定位 →
                  </button>
                </div>

                <p className={styles.wrongStem}>{item.stemEn}</p>

                <div className={styles.wrongBottom}>
                  <div>
                    <span style={{ color: "var(--danger)", textDecoration: "line-through", marginRight: 12 }}>
                      你的答案：{item.userAnswer || "未作答"}
                    </span>
                    <span style={{ color: "var(--success)", fontWeight: 600 }}>
                      正确答案：{item.correctAnswer}
                    </span>
                  </div>

                  <div className={styles.tagSelectRow}>
                    {ERROR_TAGS.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        className={item.errorTag === tag ? `${styles.tagChip} ${styles.tagChipActive}` : styles.tagChip}
                        onClick={() =>
                          dispatch({
                            type: "setErrorTag",
                            passageId: item.passageId,
                            attemptId: item.attemptId,
                            questionNumber: item.questionNumber,
                            tag: item.errorTag === tag ? null : tag,
                          })
                        }
                      >
                        {ERROR_TAG_META[tag].label}
                      </button>
                    ))}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
