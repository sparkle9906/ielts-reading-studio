import { useMemo, useState } from "react";
import btnStyles from "../../components/Components.module.css";
import { SparklesIcon } from "../../components/Icons.tsx";
import type { SelectOption } from "../../components/SelectMenu.tsx";
import { computeAnalytics } from "../../core/band.ts";
import { ERROR_TAGS, ERROR_TAG_META, KIND_LABELS, QUESTION_KINDS } from "../../core/instructions.ts";
import { useStore } from "../../store/useStore.ts";
import type { ErrorTag, QuestionKind } from "../../types/domain.ts";
import { AccuracyTrendChart } from "./AccuracyTrendChart.tsx";
import styles from "./AnalyticsPage.module.css";
import { WrongBookSection } from "./WrongBookSection.tsx";

const KIND_FILTER_OPTIONS: SelectOption<"all" | QuestionKind>[] = [
  { value: "all", label: "全部题型" },
  ...QUESTION_KINDS.map((k) => ({ value: k, label: KIND_LABELS[k].zh })),
];

export function AnalyticsPage({
  onJumpReview,
  onPracticeWeakKinds,
}: {
  onJumpReview: (passageId: string, questionNumber: number) => void;
  onPracticeWeakKinds: (kinds: QuestionKind[]) => void;
}) {
  const { doc, passages, dispatch } = useStore();
  const analytics = useMemo(() => computeAnalytics(passages, doc.progress), [passages, doc.progress]);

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

  const tagFilterOptions = useMemo<SelectOption<"all" | "untagged" | ErrorTag>[]>(
    () => [
      { value: "all", label: "全部错因" },
      { value: "untagged", label: `未归因错题 (${analytics.untaggedWrongCount})` },
      ...ERROR_TAGS.map((tag) => ({ value: tag, label: ERROR_TAG_META[tag].label })),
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
              let barCls = `${styles.barFill} ${styles.barFillGood}`;
              if (item.accuracy < 65) barCls = `${styles.barFill} ${styles.barFillWeak}`;
              else if (item.accuracy < 80) barCls = `${styles.barFill} ${styles.barFillMid}`;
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

      <AccuracyTrendChart points={chartPoints} />

      <WrongBookSection
        items={filteredWrong}
        kindFilter={kindFilter}
        tagFilter={tagFilter}
        kindFilterOptions={KIND_FILTER_OPTIONS}
        tagFilterOptions={tagFilterOptions}
        onKindFilterChange={setKindFilter}
        onTagFilterChange={setTagFilter}
        onJumpReview={onJumpReview}
        onToggleTag={(item, tag) =>
          dispatch({
            type: "setErrorTag",
            passageId: item.passageId,
            attemptId: item.attemptId,
            questionNumber: item.questionNumber,
            tag: item.errorTag === tag ? null : tag,
          })
        }
      />
    </div>
  );
}
