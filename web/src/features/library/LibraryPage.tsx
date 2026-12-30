import { useMemo, useState } from "react";
import btnStyles from "../../components/Components.module.css";
import { SearchIcon, SparklesIcon, UploadIcon } from "../../components/Icons.tsx";
import { SelectMenu, type SelectOption } from "../../components/SelectMenu.tsx";
import { computeAnalytics } from "../../core/band.ts";
import { formatPercent } from "../../core/format.ts";
import { KIND_LABELS, QUESTION_KINDS } from "../../core/instructions.ts";
import { countDue, poolOf } from "../../core/srs.ts";
import { useStore } from "../../store/useStore.ts";
import type { Difficulty, Passage, PassageProgress, QuestionKind } from "../../types/domain.ts";
import styles from "./LibraryPage.module.css";
import { PassageCard } from "./PassageCard.tsx";

type StatusFilter = "all" | "unread" | "active" | "completed";
type SortMode = "date-desc" | "date-asc" | "acc-asc";

const KIND_FILTER_OPTIONS: SelectOption<"all" | QuestionKind>[] = [
  { value: "all", label: "全部题型" },
  ...QUESTION_KINDS.map((k) => ({ value: k, label: KIND_LABELS[k].zh })),
];

const SORT_OPTIONS: SelectOption<SortMode>[] = [
  { value: "date-desc", label: "最新优先" },
  { value: "date-asc", label: "最早优先" },
  { value: "acc-asc", label: "正确率由低到高" },
];

const STATUS_TABS: readonly [StatusFilter, string][] = [
  ["all", "全部"],
  ["unread", "未做"],
  ["active", "进行中"],
  ["completed", "已做"],
];

const DIFF_TABS: readonly ["all" | Difficulty, string][] = [
  ["all", "全部"],
  ["passage-1", "P1"],
  ["passage-2", "P2"],
  ["passage-3", "P3"],
];

function filterAndSortPassages(
  passages: Passage[],
  progress: Record<string, PassageProgress>,
  filters: {
    status: StatusFilter;
    difficulty: "all" | Difficulty;
    kind: "all" | QuestionKind;
    query: string;
    sortMode: SortMode;
  },
): Passage[] {
  const q = filters.query.trim().toLowerCase();
  const list = passages.filter((passage) => {
    const entry = progress[passage.id];
    const hasActive = Boolean(entry?.active);
    const hasCompleted = (entry?.attempts.length ?? 0) > 0;

    if (filters.status === "unread" && (hasActive || hasCompleted)) return false;
    if (filters.status === "active" && !hasActive) return false;
    if (filters.status === "completed" && !hasCompleted) return false;
    if (filters.difficulty !== "all" && passage.difficulty !== filters.difficulty) return false;
    if (filters.kind !== "all" && !passage.groups.some((g) => g.kind === filters.kind)) return false;
    if (q && !passage.titleEn.toLowerCase().includes(q) && !passage.titleZh.toLowerCase().includes(q)) return false;
    return true;
  });

  return [...list].sort((a, b) => {
    if (filters.sortMode === "date-asc") {
      return a.date.localeCompare(b.date) || a.id.localeCompare(b.id);
    }
    if (filters.sortMode === "acc-asc") {
      const aAtt = progress[a.id]?.attempts;
      const bAtt = progress[b.id]?.attempts;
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

  const analytics = useMemo(() => computeAnalytics(passages, doc.progress), [passages, doc.progress]);

  const vocabStats = useMemo(() => {
    const pool = poolOf(passages, doc.progress, doc.vocabSrs);
    return { total: pool.length, due: countDue(pool, doc.vocabSrs, mountNow) };
  }, [passages, doc.progress, doc.vocabSrs, mountNow]);

  const filtered = useMemo(
    () =>
      filterAndSortPassages(passages, doc.progress, {
        status: statusFilter,
        difficulty: diffFilter,
        kind: kindFilter,
        query,
        sortMode,
      }),
    [passages, doc.progress, statusFilter, diffFilter, kindFilter, query, sortMode],
  );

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

        <button type="button" className={`${styles.kpiCard} ${styles.kpiCardClickable}`} onClick={onOpenAnalytics}>
          <span className={styles.kpiLabel}>估算 Band</span>
          <span className={`${styles.kpiValue} tabular`}>
            {analytics.estimatedBand != null ? analytics.estimatedBand.toFixed(1) : "—"}
          </span>
          <span className={styles.kpiSub}>正确率 {analytics.overallAccuracy}%</span>
        </button>

        <button type="button" className={`${styles.kpiCard} ${styles.kpiCardClickable}`} onClick={onOpenAnalytics}>
          <span className={styles.kpiLabel}>错题归因</span>
          <span className={`${styles.kpiValue} tabular`}>
            {analytics.totalWrongCount - analytics.untaggedWrongCount}
            <span className={styles.kpiSub}> / {analytics.totalWrongCount}</span>
          </span>
          <span className={styles.kpiSub}>
            {analytics.untaggedWrongCount > 0 ? `${analytics.untaggedWrongCount} 待标注` : "已全部标注"}
          </span>
        </button>

        <button type="button" className={`${styles.kpiCard} ${styles.kpiCardClickable}`} onClick={onOpenWords}>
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
          {STATUS_TABS.map(([key, label]) => (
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
          {DIFF_TABS.map(([key, label]) => (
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

        <SelectMenu ariaLabel="题型筛选" prefix="题型" value={kindFilter} options={KIND_FILTER_OPTIONS} onChange={setKindFilter} />

        <SelectMenu ariaLabel="排序方式" prefix="排序" value={sortMode} options={SORT_OPTIONS} onChange={setSortMode} />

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
          {filtered.map((passage) => (
            <PassageCard
              key={passage.id}
              passage={passage}
              entry={doc.progress[passage.id]}
              onDelete={() => {
                dispatch({ type: "deleteGenerated", id: passage.id });
                onToast("已从题库删除该文章");
              }}
              onStartRetake={() => startRetake(passage.id)}
              onOpenExam={() => onOpenExam(passage.id)}
              onOpenReview={() => onOpenReview(passage.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
