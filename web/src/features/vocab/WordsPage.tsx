import { useCallback, useEffect, useMemo, useState } from "react";
import btnStyles from "../../components/Components.module.css";
import { RotateCcwIcon } from "../../components/Icons.tsx";
import { SelectMenu, type SelectOption } from "../../components/SelectMenu.tsx";
import { countDue, drawSession, matchWord, poolOf, type PoolVocab, type VocabRating } from "../../core/srs.ts";
import { useStore } from "../../store/useStore.ts";
import type { VocabSrsState } from "../../types/domain.ts";
import { VocabFlashcard, type StudyMode } from "./VocabFlashcard.tsx";
import { VocabLexiconTab, type LexFilter } from "./VocabLexiconTab.tsx";
import { VocabSessionSummary } from "./VocabSessionSummary.tsx";
import styles from "./WordsPage.module.css";

type ViewTab = "study" | "lexicon";

const MODE_OPTIONS: SelectOption<StudyMode>[] = [
  { value: "en-zh", label: "看英忆中" },
  { value: "zh-en", label: "看中忆英" },
  { value: "spell", label: "拼写听写" },
];

const SESSION_SIZES = [10, 15, 20] as const;

const SIZE_OPTIONS: SelectOption<string>[] = SESSION_SIZES.map((n) => ({
  value: String(n),
  label: `${n} 词`,
}));

function filterPoolByScope(
  pool: PoolVocab[],
  vocabSrs: Record<string, VocabSrsState>,
  scopeKey: string,
): PoolVocab[] {
  if (scopeKey === "starred") {
    return pool.filter((item) => vocabSrs[item.word.toLowerCase()]?.starred === true);
  }
  if (scopeKey.startsWith("source:")) {
    const sourceId = scopeKey.slice(7);
    return pool.filter((item) => item.sourceIds.includes(sourceId));
  }
  return pool;
}

export function WordsPage({
  initialScope = "all",
  initialSourceId,
  onGoLibrary,
}: {
  initialScope?: "all" | "starred";
  initialSourceId?: string;
  onGoLibrary: () => void;
}) {
  const { doc, passages, dispatch } = useStore();
  const pool = useMemo(
    () => poolOf(passages, doc.progress, doc.vocabSrs),
    [passages, doc.progress, doc.vocabSrs],
  );

  const initialScopeKey = initialSourceId
    ? `source:${initialSourceId}`
    : initialScope === "starred"
      ? "starred"
      : "all";

  const [view, setView] = useState<ViewTab>("study");
  const [mountNow] = useState(() => Date.now());
  const [studyMode, setStudyMode] = useState<StudyMode>("en-zh");
  const [studyScope, setStudyScope] = useState<string>(initialScopeKey);

  const scopedPool = useMemo(
    () => filterPoolByScope(pool, doc.vocabSrs, studyScope),
    [pool, doc.vocabSrs, studyScope],
  );

  const effectiveSessionSize = SESSION_SIZES.includes(doc.sessionSize as (typeof SESSION_SIZES)[number])
    ? doc.sessionSize
    : 10;

  const [cards, setCards] = useState<PoolVocab[]>(() => {
    const initialPool = filterPoolByScope(pool, doc.vocabSrs, initialScopeKey);
    return drawSession(initialPool, doc.vocabSrs, effectiveSessionSize, Math.random, Date.now());
  });
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [typed, setTyped] = useState("");
  const [hintShown, setHintShown] = useState(false);
  const [spellHit, setSpellHit] = useState<boolean | null>(null);
  const [sessionMissed, setSessionMissed] = useState<PoolVocab[]>([]);
  const [sessionGoodCount, setSessionGoodCount] = useState(0);

  const [lexQuery, setLexQuery] = useState("");
  const [lexFilter, setLexFilter] = useState<LexFilter>(initialScope === "starred" ? "starred" : "all");
  const [sourceFilter, setSourceFilter] = useState(initialSourceId ?? "all");

  const startNewSession = useCallback(
    (opts?: { customPool?: PoolVocab[]; scope?: string; size?: number }) => {
      const source = opts?.customPool ?? filterPoolByScope(pool, doc.vocabSrs, opts?.scope ?? studyScope);
      const count = opts?.customPool ? source.length : (opts?.size ?? effectiveSessionSize);
      const drawn = drawSession(source, doc.vocabSrs, count, Math.random, Date.now());
      setCards(drawn);
      setIndex(0);
      setRevealed(false);
      setTyped("");
      setHintShown(false);
      setSpellHit(null);
      setSessionMissed([]);
      setSessionGoodCount(0);
    },
    [pool, doc.vocabSrs, studyScope, effectiveSessionSize],
  );

  const card = cards[index];
  const finished = cards.length > 0 && index >= cards.length;

  const advanceCard = useCallback(() => {
    setIndex((i) => i + 1);
    setRevealed(false);
    setTyped("");
    setHintShown(false);
    setSpellHit(null);
  }, []);

  const recordOutcome = useCallback((target: PoolVocab, isGood: boolean) => {
    if (isGood) {
      setSessionGoodCount((c) => c + 1);
      return;
    }
    setSessionMissed((prev) =>
      prev.some((x) => x.word.toLowerCase() === target.word.toLowerCase()) ? prev : [...prev, target],
    );
  }, []);

  const rateFlashcard = useCallback(
    (rating: VocabRating) => {
      if (!card) return;
      dispatch({ type: "reviewVocab", word: card.word, rating });
      recordOutcome(card, rating !== "again");
      advanceCard();
    },
    [card, dispatch, recordOutcome, advanceCard],
  );

  function submitSpell() {
    if (!card || revealed) return;
    const hit = matchWord(typed, card.word);
    setSpellHit(hit);
    setRevealed(true);
    dispatch({ type: "reviewVocab", word: card.word, rating: hit ? "good" : "again" });
    recordOutcome(card, hit);
  }

  const toggleStar = useCallback((word: string) => {
    dispatch({ type: "toggleStarVocab", word });
  }, [dispatch]);

  useEffect(() => {
    if (view !== "study" || !card) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput = target?.tagName === "INPUT" || target?.tagName === "TEXTAREA";
      if (studyMode === "spell") {
        if (revealed && e.key === "Enter") {
          e.preventDefault();
          advanceCard();
        }
        return;
      }
      if (!revealed) {
        if ((e.code === "Space" || e.key === "Enter") && !isInput) {
          e.preventDefault();
          setRevealed(true);
        }
        return;
      }
      if (e.key === "1") rateFlashcard("again");
      else if (e.key === "2") rateFlashcard("hard");
      else if (e.key === "3") rateFlashcard("good");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view, card, studyMode, revealed, rateFlashcard, advanceCard]);

  const dueCount = useMemo(() => countDue(pool, doc.vocabSrs, mountNow), [pool, doc.vocabSrs, mountNow]);

  const sourceOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of pool) {
      item.sourceIds.forEach((id, idx) => {
        if (!map.has(id)) map.set(id, item.sourceTitles[idx] ?? id);
      });
    }
    return [...map.entries()];
  }, [pool]);

  const sourceMenuOptions = useMemo<SelectOption<string>[]>(
    () => [
      { value: "all", label: "全部来源文章" },
      ...sourceOptions.map(([id, title]) => ({ value: id, label: title })),
    ],
    [sourceOptions],
  );

  const starredCount = useMemo(
    () => pool.filter((item) => doc.vocabSrs[item.word.toLowerCase()]?.starred === true).length,
    [pool, doc.vocabSrs],
  );

  const scopeOptions = useMemo<SelectOption<string>[]>(
    () => [
      { value: "all", label: `全部词库 (${pool.length})` },
      { value: "starred", label: `仅已收藏 (${starredCount})` },
      ...sourceOptions.map(([id, title]) => ({ value: `source:${id}`, label: title })),
    ],
    [pool.length, starredCount, sourceOptions],
  );

  const filteredLexicon = useMemo(() => {
    const q = lexQuery.trim().toLowerCase();
    return [...pool]
      .filter((item) => {
        const s = doc.vocabSrs[item.word.toLowerCase()];
        const level = s?.level ?? 0;
        if (lexFilter === "starred" && !s?.starred) return false;
        if (lexFilter === "lv0" && level !== 0) return false;
        if (lexFilter === "lv12" && level !== 1 && level !== 2) return false;
        if (lexFilter === "lv3" && level !== 3) return false;
        if (sourceFilter !== "all" && !item.sourceIds.includes(sourceFilter)) return false;
        if (q) return item.word.toLowerCase().includes(q) || item.glossZh.toLowerCase().includes(q);
        return true;
      })
      .sort((a, b) => a.word.localeCompare(b.word));
  }, [pool, doc.vocabSrs, lexQuery, lexFilter, sourceFilter]);

  if (pool.length === 0) {
    return (
      <div className={styles.page}>
        <div className={btnStyles.errorCard}>
          <h2 className={btnStyles.errorTitle}>词库暂无可复习词汇</h2>
          <p className={btnStyles.errorMsg}>完成任意一篇阅读作答，或在精讲中收藏重点词汇后，它们会自动加入间隔重复词库。</p>
          <button type="button" className={btnStyles.btnPrimary} onClick={onGoLibrary}>
            前往题库刷题
          </button>
        </div>
      </div>
    );
  }

  function renderStudyContent() {
    if (scopedPool.length === 0) {
      return (
        <div className={styles.summaryCard}>
          <h2 style={{ margin: "0 0 10px", fontSize: 18 }}>当前范围暂无词汇</h2>
          <p style={{ margin: "0 0 18px", color: "var(--text-secondary)", fontSize: 14 }}>
            {studyScope === "starred" ? "还没有收藏任何词汇，可在词库或精讲中点星标加入。" : "该范围内暂无可复习词汇。"}
          </p>
          <button
            type="button"
            className={btnStyles.btnPrimary}
            onClick={() => {
              setStudyScope("all");
              startNewSession({ scope: "all" });
            }}
          >
            切换为全部词库
          </button>
        </div>
      );
    }

    if (finished) {
      return (
        <VocabSessionSummary
          totalCount={cards.length}
          goodCount={sessionGoodCount}
          missed={sessionMissed}
          vocabSrs={doc.vocabSrs}
          onToggleStar={toggleStar}
          onRetryMissed={() => startNewSession({ customPool: sessionMissed })}
          onStartNew={() => startNewSession()}
        />
      );
    }

    if (!card) return null;
    const srs = doc.vocabSrs[card.word.toLowerCase()];

    return (
      <>
        <div className={styles.progressRow}>
          <span className="tabular">
            进度 <strong>{index + 1}</strong> / {cards.length}
          </span>
          <span className="tabular">
            已记住 {sessionGoodCount} · 需加强 {sessionMissed.length}
          </span>
        </div>
        <div className={styles.progressTrack}>
          <div
            className={styles.progressFill}
            style={{ width: `${Math.round(((index + 1) / cards.length) * 100)}%` }}
          />
        </div>
        <VocabFlashcard
          card={card}
          level={srs?.level ?? 0}
          starred={srs?.starred === true}
          studyMode={studyMode}
          revealed={revealed}
          typed={typed}
          hintShown={hintShown}
          spellHit={spellHit}
          onToggleStar={() => toggleStar(card.word)}
          onTypedChange={setTyped}
          onShowHint={() => setHintShown(true)}
          onSubmitSpell={submitSpell}
          onReveal={() => setRevealed(true)}
          onRate={rateFlashcard}
          onAdvance={advanceCard}
        />
      </>
    );
  }

  return (
    <div className={styles.page}>
      <div className={styles.topBar}>
        <div className={styles.segmented} role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={view === "study"}
            className={view === "study" ? `${styles.segBtn} ${styles.segBtnActive}` : styles.segBtn}
            onClick={() => setView("study")}
          >
            SRS 复习（待复习 {dueCount}）
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === "lexicon"}
            className={view === "lexicon" ? `${styles.segBtn} ${styles.segBtnActive}` : styles.segBtn}
            onClick={() => setView("lexicon")}
          >
            全部词库 ({pool.length})
          </button>
        </div>

        {view === "study" ? (
          <div className={styles.controls}>
            <SelectMenu
              ariaLabel="抽词范围"
              prefix="范围"
              maxWidth={220}
              value={studyScope}
              options={scopeOptions}
              onChange={(nextScope) => {
                setStudyScope(nextScope);
                startNewSession({ scope: nextScope });
              }}
            />

            <SelectMenu
              ariaLabel="复习模式"
              prefix="模式"
              value={studyMode}
              options={MODE_OPTIONS}
              onChange={(next) => {
                setStudyMode(next);
                setRevealed(false);
                setTyped("");
                setSpellHit(null);
              }}
            />

            <SelectMenu
              ariaLabel="每轮词数"
              prefix="每轮"
              value={String(effectiveSessionSize)}
              options={SIZE_OPTIONS}
              onChange={(raw) => {
                const next = Number(raw);
                dispatch({ type: "setSessionSize", size: next });
                startNewSession({ size: next });
              }}
            />

            <button type="button" className={btnStyles.btnSecondary} onClick={() => startNewSession()}>
              <RotateCcwIcon size={14} />
              重新抽卡
            </button>
          </div>
        ) : null}
      </div>

      {view === "study" ? (
        <div className={styles.studyWrap}>{renderStudyContent()}</div>
      ) : (
        <VocabLexiconTab
          items={filteredLexicon}
          vocabSrs={doc.vocabSrs}
          lexQuery={lexQuery}
          lexFilter={lexFilter}
          sourceFilter={sourceFilter}
          sourceMenuOptions={sourceMenuOptions}
          onQueryChange={setLexQuery}
          onFilterChange={setLexFilter}
          onSourceChange={setSourceFilter}
          onToggleStar={toggleStar}
          onStudyBatch={() => {
            if (lexFilter === "starred" && sourceFilter === "all" && !lexQuery.trim()) {
              setStudyScope("starred");
            } else if (sourceFilter !== "all" && lexFilter === "all" && !lexQuery.trim()) {
              setStudyScope(`source:${sourceFilter}`);
            }
            setView("study");
            startNewSession({ customPool: filteredLexicon });
          }}
        />
      )}
    </div>
  );
}
