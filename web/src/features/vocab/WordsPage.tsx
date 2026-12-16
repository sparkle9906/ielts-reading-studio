import { useCallback, useEffect, useMemo, useState } from "react";
import btnStyles from "../../components/Components.module.css";
import {
  ExternalLinkIcon,
  RotateCcwIcon,
  SearchIcon,
  StarIcon,
} from "../../components/Icons.tsx";
import { PronounceButtons } from "../../components/PronounceButtons.tsx";
import { SelectMenu, type SelectOption } from "../../components/SelectMenu.tsx";
import { countDue, dictionaryUrl, drawSession, matchWord, poolOf, type PoolVocab, type VocabRating } from "../../core/srs.ts";
import { useStore } from "../../store/useStore.ts";
import styles from "./WordsPage.module.css";

type ViewTab = "study" | "lexicon";
type StudyMode = "en-zh" | "zh-en" | "spell";
type LexFilter = "all" | "starred" | "lv0" | "lv12" | "lv3";

const LEVEL_NAMES = ["新词/待加强", "初识 (1d)", "熟悉 (3-7d)", "已掌握 (14d)"] as const;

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

  const [view, setView] = useState<ViewTab>("study");
  const [mountNow] = useState(() => Date.now());
  const [studyMode, setStudyMode] = useState<StudyMode>("en-zh");
  const [studyScope, setStudyScope] = useState<string>(() =>
    initialSourceId ? `source:${initialSourceId}` : initialScope === "starred" ? "starred" : "all",
  );

  const filterByScope = useCallback(
    (scopeKey: string) => {
      if (scopeKey === "starred") {
        return pool.filter((item) => doc.vocabSrs[item.word.toLowerCase()]?.starred === true);
      }
      if (scopeKey.startsWith("source:")) {
        const sourceId = scopeKey.slice(7);
        return pool.filter((item) => item.sourceIds.includes(sourceId));
      }
      return pool;
    },
    [pool, doc.vocabSrs],
  );

  const scopedPool = useMemo(() => filterByScope(studyScope), [filterByScope, studyScope]);

  const effectiveSessionSize = SESSION_SIZES.includes(doc.sessionSize as (typeof SESSION_SIZES)[number])
    ? doc.sessionSize
    : 10;

  const [cards, setCards] = useState<PoolVocab[]>(() => {
    const initialPool = initialSourceId
      ? pool.filter((item) => item.sourceIds.includes(initialSourceId))
      : initialScope === "starred"
        ? pool.filter((item) => doc.vocabSrs[item.word.toLowerCase()]?.starred === true)
        : pool;
    return drawSession(initialPool, doc.vocabSrs, effectiveSessionSize, Math.random, Date.now());
  });
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [typed, setTyped] = useState("");
  const [hintShown, setHintShown] = useState(false);
  const [spellHit, setSpellHit] = useState<boolean | null>(null);
  const [sessionMissed, setSessionMissed] = useState<PoolVocab[]>([]);
  const [sessionGoodCount, setSessionGoodCount] = useState(0);

  // Lexicon filters
  const [lexQuery, setLexQuery] = useState("");
  const [lexFilter, setLexFilter] = useState<LexFilter>(initialScope === "starred" ? "starred" : "all");
  const [sourceFilter, setSourceFilter] = useState(initialSourceId ?? "all");

  const startNewSession = useCallback(
    (customPool?: PoolVocab[], targetScope?: string) => {
      const source = customPool ?? filterByScope(targetScope ?? studyScope);
      const drawn = drawSession(source, doc.vocabSrs, customPool ? source.length : effectiveSessionSize, Math.random, Date.now());
      setCards(drawn);
      setIndex(0);
      setRevealed(false);
      setTyped("");
      setHintShown(false);
      setSpellHit(null);
      setSessionMissed([]);
      setSessionGoodCount(0);
    },
    [filterByScope, studyScope, doc.vocabSrs, effectiveSessionSize],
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

  const rateFlashcard = useCallback(
    (rating: VocabRating) => {
      if (!card) return;
      dispatch({ type: "reviewVocab", word: card.word, rating });
      if (rating === "again") {
        setSessionMissed((prev) =>
          prev.some((x) => x.word.toLowerCase() === card.word.toLowerCase()) ? prev : [...prev, card],
        );
      } else {
        setSessionGoodCount((c) => c + 1);
      }
      advanceCard();
    },
    [card, dispatch, advanceCard],
  );

  function submitSpell() {
    if (!card || revealed) return;
    const hit = matchWord(typed, card.word);
    setSpellHit(hit);
    setRevealed(true);
    dispatch({ type: "reviewVocab", word: card.word, rating: hit ? "good" : "again" });
    if (hit) {
      setSessionGoodCount((c) => c + 1);
    } else {
      setSessionMissed((prev) =>
        prev.some((x) => x.word.toLowerCase() === card.word.toLowerCase()) ? prev : [...prev, card],
      );
    }
  }

  useEffect(() => {
    if (view !== "study" || !card) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput = target?.tagName === "INPUT" || target?.tagName === "TEXTAREA";
      if (studyMode !== "spell") {
        if (!revealed && (e.code === "Space" || e.key === "Enter") && !isInput) {
          e.preventDefault();
          setRevealed(true);
          return;
        }
        if (revealed) {
          if (e.key === "1") rateFlashcard("again");
          else if (e.key === "2") rateFlashcard("hard");
          else if (e.key === "3") rateFlashcard("good");
        }
      } else if (revealed && e.key === "Enter") {
        e.preventDefault();
        advanceCard();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view, card, studyMode, revealed, rateFlashcard, advanceCard]);

  const dueCount = useMemo(
    () => countDue(pool, doc.vocabSrs, mountNow),
    [pool, doc.vocabSrs, mountNow],
  );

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
        if (q) {
          return item.word.toLowerCase().includes(q) || item.glossZh.toLowerCase().includes(q);
        }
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
                startNewSession(undefined, nextScope);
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
                const drawn = drawSession(scopedPool, doc.vocabSrs, next, Math.random, Date.now());
                setCards(drawn);
                setIndex(0);
                setRevealed(false);
                setTyped("");
                setSpellHit(null);
                setSessionMissed([]);
                setSessionGoodCount(0);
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
        <div className={styles.studyWrap}>
          {scopedPool.length === 0 ? (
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
                  startNewSession(undefined, "all");
                }}
              >
                切换为全部词库
              </button>
            </div>
          ) : finished ? (
            <div className={styles.summaryCard}>
              <h2 style={{ margin: "0 0 14px", fontSize: 20 }}>本轮复习完成</h2>

              <div className={styles.summaryStats}>
                <div className={styles.statBox}>
                  <div style={{ fontSize: 12, color: "var(--text-muted)" }}>本轮总数</div>
                  <div className="tabular" style={{ fontSize: 22, fontWeight: 600 }}>{cards.length}</div>
                </div>
                <div className={styles.statBox}>
                  <div style={{ fontSize: 12, color: "var(--text-muted)" }}>记住 / 掌握</div>
                  <div className="tabular" style={{ fontSize: 22, fontWeight: 600, color: "var(--success)" }}>
                    {sessionGoodCount}
                  </div>
                </div>
                <div className={styles.statBox}>
                  <div style={{ fontSize: 12, color: "var(--text-muted)" }}>需加强</div>
                  <div className="tabular" style={{ fontSize: 22, fontWeight: 600, color: "var(--danger)" }}>
                    {sessionMissed.length}
                  </div>
                </div>
              </div>

              {sessionMissed.length > 0 ? (
                <>
                  <h3 style={{ margin: "0 0 10px", fontSize: 14 }}>本轮薄弱词清单</h3>
                  <div className={styles.missList}>
                    {sessionMissed.map((m) => {
                      const starred = doc.vocabSrs[m.word.toLowerCase()]?.starred === true;
                      return (
                        <div key={m.word} className={styles.missItem}>
                          <div>
                            <strong>{m.word}</strong>{" "}
                            <span style={{ color: "var(--text-muted)", fontSize: 13 }}>{m.ipa}</span>
                            <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>{m.glossZh}</div>
                          </div>
                          <div className={styles.cardTools}>
                            <PronounceButtons word={m.word} size="sm" />
                            <button
                              type="button"
                              className={starred ? `${styles.iconBtn} ${styles.iconBtnStar}` : styles.iconBtn}
                              aria-label="收藏"
                              onClick={() => dispatch({ type: "toggleStarVocab", word: m.word })}
                            >
                              <StarIcon size={15} filled={starred} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : null}

              <div className={styles.controls}>
                {sessionMissed.length > 0 ? (
                  <button
                    type="button"
                    className={btnStyles.btnSecondary}
                    onClick={() => startNewSession(sessionMissed)}
                  >
                    仅重练本轮错词 ({sessionMissed.length})
                  </button>
                ) : null}
                <button type="button" className={btnStyles.btnPrimary} onClick={() => startNewSession()}>
                  开始新一轮
                </button>
              </div>
            </div>
          ) : card ? (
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

              <article className={styles.card}>
                {(() => {
                  const srs = doc.vocabSrs[card.word.toLowerCase()];
                  const level = srs?.level ?? 0;
                  const starred = srs?.starred === true;
                  const wordCountHint = card.word.trim().split(/\s+/).length;

                  return (
                    <>
                      <div className={styles.cardHead}>
                        <span className={styles.levelBadge}>{LEVEL_NAMES[level]}</span>
                        <div className={styles.cardTools}>
                          <PronounceButtons word={card.word} size="md" />
                          <button
                            type="button"
                            className={starred ? `${styles.iconBtn} ${styles.iconBtnStar}` : styles.iconBtn}
                            aria-label={starred ? "取消重点收藏" : "收藏到重点词本"}
                            onClick={() => dispatch({ type: "toggleStarVocab", word: card.word })}
                          >
                            <StarIcon size={16} filled={starred} />
                          </button>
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
                              onChange={(e) => setTyped(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") submitSpell();
                              }}
                            />
                            <button
                              type="button"
                              className={btnStyles.btnSecondary}
                              onClick={() => setHintShown(true)}
                            >
                              提示
                            </button>
                            <button type="button" className={btnStyles.btnPrimary} onClick={submitSpell}>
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
                            {card.otherSenses ? (
                              <p className={styles.detailText}>其他义项：{card.otherSenses}</p>
                            ) : null}
                            {card.collocations ? (
                              <p className={styles.detailText}>常见搭配：{card.collocations}</p>
                            ) : null}
                            {card.exampleEn ? (
                              <p className={styles.detailText}>
                                <span className="serif">{card.exampleEn}</span>
                                {card.exampleZh ? <><br />{card.exampleZh}</> : null}
                              </p>
                            ) : null}
                          </div>
                        ) : null}
                      </div>

                      {studyMode !== "spell" ? (
                        !revealed ? (
                          <button
                            type="button"
                            className={styles.flipPromptBtn}
                            onClick={() => setRevealed(true)}
                          >
                            显示答案 (Space)
                          </button>
                        ) : (
                          <div className={styles.ratingRow}>
                            <button type="button" className={styles.rateAgain} onClick={() => rateFlashcard("again")}>
                              1 · 不认识
                            </button>
                            <button type="button" className={styles.rateHard} onClick={() => rateFlashcard("hard")}>
                              2 · 模糊 (1天后)
                            </button>
                            <button type="button" className={styles.rateGood} onClick={() => rateFlashcard("good")}>
                              3 · 认识 (延长间隔)
                            </button>
                          </div>
                        )
                      ) : revealed ? (
                        <button type="button" className={styles.flipPromptBtn} onClick={advanceCard}>
                          下一个 (Enter)
                        </button>
                      ) : null}
                    </>
                  );
                })()}
              </article>
            </>
          ) : null}
        </div>
      ) : (
        <div>
          <div className={styles.lexToolbar}>
            <div className={styles.searchWrap}>
              <SearchIcon size={14} className={styles.searchIcon} />
              <input
                type="search"
                className={styles.searchInput}
                placeholder="搜索英文词汇或中文释义…"
                value={lexQuery}
                onChange={(e) => setLexQuery(e.target.value)}
              />
            </div>

            <div className={styles.segmented}>
              {(
                [
                  ["all", "全部"],
                  ["starred", "已收藏"],
                  ["lv0", "待加强"],
                  ["lv12", "学习中"],
                  ["lv3", "已掌握"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={lexFilter === key ? `${styles.segBtn} ${styles.segBtnActive}` : styles.segBtn}
                  onClick={() => setLexFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            <SelectMenu
              ariaLabel="按来源文章筛选"
              prefix="来源"
              align="right"
              maxWidth={260}
              value={sourceFilter}
              options={sourceMenuOptions}
              onChange={setSourceFilter}
            />

            {(lexFilter !== "all" || sourceFilter !== "all" || lexQuery.trim()) && filteredLexicon.length > 0 ? (
              <button
                type="button"
                className={btnStyles.btnPrimary}
                style={{ padding: "6px 12px", fontSize: 13 }}
                onClick={() => {
                  if (lexFilter === "starred" && sourceFilter === "all" && !lexQuery.trim()) {
                    setStudyScope("starred");
                  } else if (sourceFilter !== "all" && lexFilter === "all" && !lexQuery.trim()) {
                    setStudyScope(`source:${sourceFilter}`);
                  }
                  setView("study");
                  startNewSession(filteredLexicon);
                }}
              >
                复习这批词汇 ({filteredLexicon.length})
              </button>
            ) : null}
          </div>

          <div className={styles.lexGrid}>
            {filteredLexicon.map((item) => {
              const srs = doc.vocabSrs[item.word.toLowerCase()];
              const level = srs?.level ?? 0;
              const starred = srs?.starred === true;
              return (
                <article key={item.word} className={styles.lexCard}>
                  <div className={styles.lexHead}>
                    <a href={dictionaryUrl(item.word)} target="_blank" rel="noreferrer" className={styles.lexWord}>
                      {item.word}
                    </a>
                    <div className={styles.cardTools}>
                      <PronounceButtons word={item.word} size="sm" />
                      <button
                        type="button"
                        className={starred ? `${styles.iconBtn} ${styles.iconBtnStar}` : styles.iconBtn}
                        style={{ width: 26, height: 26 }}
                        aria-label="收藏"
                        onClick={() => dispatch({ type: "toggleStarVocab", word: item.word })}
                      >
                        <StarIcon size={13} filled={starred} />
                      </button>
                    </div>
                  </div>
                  <p className={styles.lexGloss}>{item.glossZh}</p>
                  <p className={styles.lexMeta}>
                    {item.pos} {item.ipa ? `· ${item.ipa}` : ""} · {LEVEL_NAMES[level]}
                  </p>
                </article>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
