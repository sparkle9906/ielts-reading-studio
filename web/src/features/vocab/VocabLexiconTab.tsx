import btnStyles from "../../components/Components.module.css";
import { SearchIcon } from "../../components/Icons.tsx";
import { PronounceButtons } from "../../components/PronounceButtons.tsx";
import { SelectMenu, type SelectOption } from "../../components/SelectMenu.tsx";
import { dictionaryUrl, type PoolVocab } from "../../core/srs.ts";
import type { VocabSrsState } from "../../types/domain.ts";
import { LEVEL_NAMES } from "./vocabLevels.ts";
import { StarButton } from "./vocabShared.tsx";
import styles from "./WordsPage.module.css";

export type LexFilter = "all" | "starred" | "lv0" | "lv12" | "lv3";

const LEX_FILTER_TABS: readonly [LexFilter, string][] = [
  ["all", "全部"],
  ["starred", "已收藏"],
  ["lv0", "待加强"],
  ["lv12", "学习中"],
  ["lv3", "已掌握"],
];

export function VocabLexiconTab({
  items,
  vocabSrs,
  lexQuery,
  lexFilter,
  sourceFilter,
  sourceMenuOptions,
  onQueryChange,
  onFilterChange,
  onSourceChange,
  onToggleStar,
  onStudyBatch,
}: {
  items: PoolVocab[];
  vocabSrs: Record<string, VocabSrsState>;
  lexQuery: string;
  lexFilter: LexFilter;
  sourceFilter: string;
  sourceMenuOptions: SelectOption<string>[];
  onQueryChange: (value: string) => void;
  onFilterChange: (value: LexFilter) => void;
  onSourceChange: (value: string) => void;
  onToggleStar: (word: string) => void;
  onStudyBatch: () => void;
}) {
  const hasActiveFilter = lexFilter !== "all" || sourceFilter !== "all" || Boolean(lexQuery.trim());

  return (
    <div>
      <div className={styles.lexToolbar}>
        <div className={styles.searchWrap}>
          <SearchIcon size={14} className={styles.searchIcon} />
          <input
            type="search"
            className={styles.searchInput}
            placeholder="搜索英文词汇或中文释义…"
            value={lexQuery}
            onChange={(e) => onQueryChange(e.target.value)}
          />
        </div>

        <div className={styles.segmented}>
          {LEX_FILTER_TABS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={lexFilter === key ? `${styles.segBtn} ${styles.segBtnActive}` : styles.segBtn}
              onClick={() => onFilterChange(key)}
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
          onChange={onSourceChange}
        />

        {hasActiveFilter && items.length > 0 ? (
          <button
            type="button"
            className={btnStyles.btnPrimary}
            style={{ padding: "6px 12px", fontSize: 13 }}
            onClick={onStudyBatch}
          >
            复习这批词汇 ({items.length})
          </button>
        ) : null}
      </div>

      <div className={styles.lexGrid}>
        {items.map((item) => {
          const srs = vocabSrs[item.word.toLowerCase()];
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
                  <StarButton starred={starred} size={13} small onClick={() => onToggleStar(item.word)} />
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
  );
}
