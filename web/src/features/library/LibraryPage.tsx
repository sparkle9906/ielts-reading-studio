import { useMemo, useState } from "react";
import { computeAnalytics } from "../../core/band.ts";
import { formatPercent, passageShort } from "../../core/format.ts";
import { KIND_LABELS } from "../../core/instructions.ts";
import { countDue, poolOf } from "../../core/srs.ts";
import btnStyles from "../../components/Components.module.css";
import { SearchIcon, SparklesIcon, TrashIcon, UploadIcon } from "../../components/Icons.tsx";
import { SelectMenu, type SelectOption } from "../../components/SelectMenu.tsx";
import { useStore } from "../../store/useStore.ts";
import type { Difficulty, Passage, QuestionKind } from "../../types/domain.ts";
import styles from "./LibraryPage.module.css";

type StatusFilter = "all" | "unread" | "active" | "completed";
type SortMode = "date-desc" | "date-asc" | "acc-asc";

const ALL_KINDS: QuestionKind[] = [
  "true-false",
  "yes-no",
  "headings",
  "information",
  "features",
  "choice",
  "completion",
];

const KIND_FILTER_OPTIONS: SelectOption<"all" | QuestionKind>[] = [
  { value: "all", label: "全部题型" },
  ...ALL_KINDS.map((k) => ({ value: k, label: KIND_LABELS[k].zh })),
];

const SORT_OPTIONS: SelectOption<SortMode>[] = [
  { value: "date-desc", label: "最新优先" },
  { value: "date-asc", label: "最早优先" },
  { value: "acc-asc", label: "正确率由低到高" },
];

function passageQuestionCount(passage: Passage): number {
  return passage.groups.reduce((sum, g) => sum + g.questions.length, 0);
}

export function LibraryPage({
  onOpenExam,
  onOpenReview,
  onOpenWords,
  onOpenAnalytics,
  onOpenImport,
  onOpenGenerate,
  onToast,
}: {
  onOpenExam: (id: string) => void;
  onOpenReview: (id: string) => void;
  onOpenWords: () => void;
  onOpenAnalytics: () => void;
  onOpenImport: () => void;
  onOpenGenerate: () => void;
  onToast: (text: string, tone?: "neutral" | "success" | "error") => void;
}) {
  const { doc, passages, dispatch } = useStore();
  const [mountNow] = useState(() => Date.now());
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [diffFilter, setDiffFilter] = useState<"all" | Difficulty>("all");
  const [kindFilter, setKindFilter] = useState<"all" | QuestionKind>("all");
  const [query, setQuery] = useState("");
  const [sortMode, setSortMode] = useState<SortMode>("date-desc");

  const analytics = useMemo(
    () => computeAnalytics(passages, doc.progress),
    [passages, doc.progress],
  );

  const vocabStats = useMemo(() => {
    const pool = poolOf(passages, doc.progress, doc.vocabSrs);
    const due = countDue(pool, doc.vocabSrs, mountNow);
    return { total: pool.length, due };
  }, [passages, doc.progress, doc.vocabSrs, mountNow]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = passages.filter((passage) => {
      const entry = doc.progress[passage.id];
      const hasActive = Boolean(entry?.active);
      const hasCompleted = (entry?.attempts.length ?? 0) > 0;

      if (statusFilter === "unread" && (hasActive || hasCompleted)) return false;
      if (statusFilter === "active" && !hasActive) return false;
      if (statusFilter === "completed" && !hasCompleted) return false;
      if (diffFilter !== "all" && passage.difficulty !== diffFilter) return false;
      if (kindFilter !== "all" && !passage.groups.some((g) => g.kind === kindFilter)) return false;
      if (q) {
        const hit =
          passage.titleEn.toLowerCase().includes(q) ||
          passage.titleZh.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortMode === "date-asc") {
        return a.date.localeCompare(b.date) || a.id.localeCompare(b.id);
      }
      if (sortMode === "acc-asc") {
        const aAtt = doc.progress[a.id]?.attempts;
        const bAtt = doc.progress[b.id]?.attempts;
        const aLatest = aAtt?.[aAtt.length - 1];
        const bLatest = bAtt?.[bAtt.length - 1];
        const aAcc = aLatest ? formatPercent(aLatest.correct, aLatest.total) : 999;
        const bAcc = bLatest ? formatPercent(bLatest.correct, bLatest.total) : 999;
        return aAcc - bAcc || b.date.localeCompare(a.date);
      }
      const aGen = Number(a.id.startsWith("g-"));
      const bGen = Number(b.id.startsWith("g-"));
      return bGen - aGen || b.date.localeCompare(a.date) || b.id.localeCompare(a.id);
    });
  }, [passages, doc.progress, statusFilter, diffFilter, kindFilter, query, sortMode]);

  function startRetake(id: string) {
    dispatch({ type: "startAttempt", id });
    onOpenExam(id);
  }

  return (
    <div className={styles.page}>
      <section className={styles.kpiStrip} aria-label="学习概览">
        <div className={styles.kpiCard}>
          <span className={styles.kpiLabel}>已完成篇目</span>
          <span className={`${styles.kpiValue} tabular`}>
            {analytics.completedPassages}
            <span className={styles.kpiSub}> / {analytics.totalPassages}</span>
          </span>
          <span className={styles.kpiSub}>{analytics.totalAttempts} 轮作答</span>
        </div>

        <button
          type="button"
          className={`${styles.kpiCard} ${styles.kpiCardClickable}`}
          onClick={onOpenAnalytics}
        >
          <span className={styles.kpiLabel}>估算 Band</span>
          <span className={`${styles.kpiValue} tabular`}>
            {analytics.estimatedBand != null ? analytics.estimatedBand.toFixed(1) : "—"}
          </span>
          <span className={styles.kpiSub}>正确率 {analytics.overallAccuracy}%</span>
        </button>

        <button
          type="button"
          className={`${styles.kpiCard} ${styles.kpiCardClickable}`}
          onClick={onOpenAnalytics}
        >
          <span className={styles.kpiLabel}>错题归因</span>
          <span className={`${styles.kpiValue} tabular`}>
            {analytics.totalWrongCount - analytics.untaggedWrongCount}
            <span className={styles.kpiSub}> / {analytics.totalWrongCount}</span>
          </span>
          <span className={styles.kpiSub}>
            {analytics.untaggedWrongCount > 0 ? `${analytics.untaggedWrongCount} 待标注` : "已全部标注"}
          </span>
        </button>

        <button
          type="button"
          className={`${styles.kpiCard} ${styles.kpiCardClickable}`}
          onClick={onOpenWords}
        >
          <span className={styles.kpiLabel}>待复习词汇</span>
          <span className={`${styles.kpiValue} tabular`}>
            {vocabStats.due}
            <span className={styles.kpiSub}> / {vocabStats.total}</span>
          </span>
          <span className={styles.kpiSub}>SRS 词库</span>
        </button>
      </section>

      <div className={styles.toolbar}>
        <div className={styles.segmented} role="group" aria-label="完成状态筛选">
          {(
            [
              ["all", "全部"],
              ["unread", "未做"],
              ["active", "进行中"],
              ["completed", "已做"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={statusFilter === key ? `${styles.segBtn} ${styles.segBtnActive}` : styles.segBtn}
              onClick={() => setStatusFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className={styles.segmented} role="group" aria-label="难度筛选">
          {(
            [
              ["all", "全部"],
              ["passage-1", "P1"],
              ["passage-2", "P2"],
              ["passage-3", "P3"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={diffFilter === key ? `${styles.segBtn} ${styles.segBtnActive}` : styles.segBtn}
              onClick={() => setDiffFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>

        <SelectMenu
          ariaLabel="题型筛选"
          prefix="题型"
          value={kindFilter}
          options={KIND_FILTER_OPTIONS}
          onChange={setKindFilter}
        />

        <SelectMenu
          ariaLabel="排序方式"
          prefix="排序"
          value={sortMode}
          options={SORT_OPTIONS}
          onChange={setSortMode}
        />

        <div className={styles.searchWrap}>
          <SearchIcon size={14} className={styles.searchIcon} />
          <input
            type="search"
            className={styles.searchInput}
            placeholder="搜索文章中英文标题…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      {passages.length === 0 ? (
        <div className={styles.emptyState}>
          <p className={styles.emptyTitle}>题库为空</p>
          <div className={styles.emptyActions}>
            <button type="button" className={btnStyles.btnPrimary} onClick={onOpenImport}>
              <UploadIcon size={15} />
              导入数据包 (JSON)
            </button>
            <button type="button" className={btnStyles.btnSecondary} onClick={onOpenGenerate}>
              <SparklesIcon size={15} />
              AI 出题
            </button>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className={styles.emptyState}>
          没有符合当前筛选条件的文章。你可以调整筛选条件，或使用右上角「AI 出题」生成新篇目。
        </div>
      ) : (
        <div className={styles.grid}>
          {filtered.map((passage) => {
            const entry = doc.progress[passage.id];
            const active = entry?.active;
            const attempts = entry?.attempts ?? [];
            const latest = attempts[attempts.length - 1];
            const prev = attempts.length > 1 ? attempts[attempts.length - 2] : undefined;
            const qCount = passageQuestionCount(passage);
            const isAi = passage.id.startsWith("g-");
            const answeredCount = active
              ? Object.values(active.answers).filter((v) => v.trim().length > 0).length
              : 0;

            return (
              <article key={passage.id} className={styles.card}>
                <div className={styles.cardTop}>
                  <div className={styles.badges}>
                    <span className={styles.diffBadge}>{passageShort(passage.difficulty)}</span>
                    {isAi ? <span className={styles.aiBadge}>AI 生成</span> : null}
                    <span className={`${styles.dateText} tabular`}>{passage.date}</span>
                  </div>
                  <button
                    type="button"
                    className={styles.deleteBtn}
                    aria-label={`删除 ${passage.titleEn}`}
                    title="从题库删除此文章"
                    onClick={() => {
                      dispatch({ type: "deleteGenerated", id: passage.id });
                      onToast("已从题库删除该文章");
                    }}
                  >
                    <TrashIcon size={14} />
                  </button>
                </div>

                <h3 className={styles.titleEn}>{passage.titleEn}</h3>
                {latest ? (
                  <>
                    <p className={styles.titleZh}>{passage.titleZh}</p>
                    <div className={styles.kindRow}>
                      <span className={`${styles.kindTag} tabular`}>{qCount} 题 · {passage.suggestedMinutes}m</span>
                      {passage.groups.map((g, idx) => (
                        <span key={`${g.kind}-${idx}`} className={styles.kindTag}>
                          {KIND_LABELS[g.kind].zh.split(" ")[0]}
                        </span>
                      ))}
                    </div>
                  </>
                ) : null}

                <div className={styles.cardFooter}>
                  <div className={styles.statusInfo}>
                    {active ? (
                      <span className={`${styles.scoreBadgeActive} tabular`}>
                        {latest ? `进行中 · ${answeredCount}/${qCount}` : `进行中 · 已答 ${answeredCount} 题`}
                      </span>
                    ) : latest ? (
                      <>
                        <span className={`${styles.scoreBadge} tabular`}>
                          {latest.correct}/{latest.total} · {formatPercent(latest.correct, latest.total)}%
                        </span>
                        {attempts.length > 1 && prev ? (
                          <span className={styles.subMeta}>
                            第 {attempts.length} 轮 ({prev.correct}→{latest.correct})
                          </span>
                        ) : null}
                      </>
                    ) : (
                      <span className={styles.scoreBadgeUnread}>未作答</span>
                    )}
                  </div>

                  <div className={styles.cardActions}>
                    {active ? (
                      <button
                        type="button"
                        className={styles.actionPrimary}
                        onClick={() => onOpenExam(passage.id)}
                      >
                        继续作答
                      </button>
                    ) : latest ? (
                      <>
                        <button
                          type="button"
                          className={styles.actionGhost}
                          onClick={() => startRetake(passage.id)}
                        >
                          重刷
                        </button>
                        <button
                          type="button"
                          className={styles.actionReview}
                          onClick={() => onOpenReview(passage.id)}
                        >
                          精讲
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className={styles.actionPrimary}
                        onClick={() => startRetake(passage.id)}
                      >
                        开始作答
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
