import { useCallback, useEffect, useState } from "react";
import btnStyles from "./components/Components.module.css";
import { ErrorBoundary } from "./components/ErrorBoundary.tsx";
import {
  ArrowLeftRightIcon,
  BarChartIcon,
  BookOpenIcon,
  CardsIcon,
  SettingsIcon,
  SparklesIcon,
} from "./components/Icons.tsx";
import { ToastList, type ToastItem } from "./components/Toast.tsx";
import { AnalyticsPage } from "./features/analytics/AnalyticsPage.tsx";
import { ExamPage } from "./features/exam/ExamPage.tsx";
import { GenerateModal } from "./features/generator/GenerateModal.tsx";
import { useGenerateJob } from "./features/generator/useGenerateJob.ts";
import { LibraryPage } from "./features/library/LibraryPage.tsx";
import { ParaphrasesPage } from "./features/paraphrases/ParaphrasesPage.tsx";
import { ReviewPage } from "./features/review/ReviewPage.tsx";
import { SettingsDrawer } from "./features/settings/SettingsDrawer.tsx";
import { WordsPage } from "./features/vocab/WordsPage.tsx";
import { StoreProvider } from "./store/StoreContext.tsx";
import { useStore } from "./store/useStore.ts";
import type { QuestionKind } from "./types/domain.ts";
import styles from "./App.module.css";

type Route =
  | { name: "library" }
  | { name: "words"; scope?: "all" | "starred"; source?: string }
  | { name: "paraphrases" }
  | { name: "analytics" }
  | { name: "passage"; id: string; mode?: "exam" | "review"; question?: number };

function readRoute(): Route {
  const raw = location.hash || "#/";
  const [pathPart, queryPart] = raw.split("?");
  const params = new URLSearchParams(queryPart ?? "");
  if (pathPart === "#/words") {
    const scope = params.get("scope") === "starred" ? "starred" : "all";
    const source = params.get("source") ?? undefined;
    return { name: "words", scope, source };
  }
  if (pathPart === "#/paraphrases") return { name: "paraphrases" };
  if (pathPart === "#/analytics") return { name: "analytics" };
  if (pathPart.startsWith("#/p/")) {
    const rest = pathPart.slice(4);
    const parts = rest.split("/");
    const id = decodeURIComponent(parts[0] ?? "");
    const sub = parts[1];
    const qVal = Number(params.get("q"));
    const question = Number.isInteger(qVal) && qVal > 0 ? qVal : undefined;
    return {
      name: "passage",
      id,
      mode: sub === "exam" ? "exam" : sub === "review" ? "review" : undefined,
      question,
    };
  }
  return { name: "library" };
}

function StudioShell() {
  const { doc, passages, dispatch, cloudConfig, cloudState, syncNow } = useStore();
  const [route, setRoute] = useState<Route>(readRoute);
  const [genOpen, setGenOpen] = useState(false);
  const [genFocusKinds, setGenFocusKinds] = useState<QuestionKind[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    const onHash = () => setRoute(readRoute());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const pushToast = useCallback((text: string, tone: "neutral" | "success" | "error" = "neutral") => {
    const id = `t-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    setToasts((prev) => [...prev, { id, text, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 2800);
  }, []);

  const {
    job: generateJob,
    start: startGenerate,
    cancel: cancelGenerate,
    reset: resetGenerate,
  } = useGenerateJob({
    settings: doc.settings,
    cloudConfig,
    dispatch,
    onSyncNow: syncNow,
    onToast: pushToast,
  });

  const navigate = useCallback((hash: string) => {
    if (location.hash !== hash) {
      location.hash = hash;
    } else {
      setRoute(readRoute());
    }
  }, []);

  const openPassage = route.name === "passage" ? passages.find((p) => p.id === route.id) : undefined;
  const openEntry = openPassage ? doc.progress[openPassage.id] : undefined;
  const resolvedPassageMode: "exam" | "review" | null = openPassage
    ? route.name === "passage" && route.mode
      ? route.mode
      : openEntry?.active
        ? "exam"
        : (openEntry?.attempts.length ?? 0) > 0
          ? "review"
          : "exam"
    : null;

  const isFocusedSurface = Boolean(openPassage && resolvedPassageMode);

  return (
    <div className={styles.appShell}>
      {!isFocusedSurface ? (
        <header className={styles.topHeader}>
          <div className={styles.leftCluster}>
            <button type="button" className={styles.brand} onClick={() => navigate("#/")}>
              <span className={styles.brandMark}>I</span>
              <span className={styles.brandText}>IELTS Reading Studio</span>
            </button>

            <nav className={styles.nav} aria-label="主导航">
              <button
                type="button"
                aria-current={route.name === "library" ? "page" : undefined}
                className={route.name === "library" ? `${styles.navBtn} ${styles.navBtnActive}` : styles.navBtn}
                onClick={() => navigate("#/")}
              >
                <BookOpenIcon size={15} />
                题库
              </button>
              <button
                type="button"
                aria-current={route.name === "words" ? "page" : undefined}
                className={route.name === "words" ? `${styles.navBtn} ${styles.navBtnActive}` : styles.navBtn}
                onClick={() => navigate("#/words")}
              >
                <CardsIcon size={15} />
                单词
              </button>
              <button
                type="button"
                aria-current={route.name === "paraphrases" ? "page" : undefined}
                className={route.name === "paraphrases" ? `${styles.navBtn} ${styles.navBtnActive}` : styles.navBtn}
                onClick={() => navigate("#/paraphrases")}
              >
                <ArrowLeftRightIcon size={15} />
                替换
              </button>
              <button
                type="button"
                aria-current={route.name === "analytics" ? "page" : undefined}
                className={route.name === "analytics" ? `${styles.navBtn} ${styles.navBtnActive}` : styles.navBtn}
                onClick={() => navigate("#/analytics")}
              >
                <BarChartIcon size={15} />
                分析
              </button>
            </nav>
          </div>

          <div className={styles.rightCluster}>
            {cloudConfig.enabled ? (
              <button
                type="button"
                className={
                  cloudState.status === "error"
                    ? `${styles.syncPill} ${styles.syncPillErr}`
                    : styles.syncPill
                }
                title={
                  cloudState.status === "error"
                    ? `${cloudState.message || "云同步失败"}（点击立即重试）`
                    : cloudState.message || "云端同步已开启（点击立即同步）"
                }
                onClick={() => void syncNow()}
              >
                <span
                  className={`${styles.syncDot} ${
                    cloudState.status === "syncing"
                      ? styles.syncDotSyncing
                      : cloudState.status === "error"
                        ? styles.syncDotErr
                        : cloudState.status === "ok"
                          ? styles.syncDotOk
                          : ""
                  }`}
                  aria-hidden="true"
                />
                <span className="tabular">
                  {cloudState.status === "syncing"
                    ? "同步中"
                    : cloudState.status === "error"
                      ? "同步失败"
                      : cloudConfig.lastRevision != null
                        ? `r${cloudConfig.lastRevision}`
                        : "云同步"}
                </span>
              </button>
            ) : null}
            {generateJob.status === "running" ? (
              <button
                type="button"
                className={`${styles.jobBtnRunning} tabular`}
                onClick={() => setGenOpen(true)}
              >
                <span className={styles.jobDot} aria-hidden="true" />
                出题中 {generateJob.seconds}s
              </button>
            ) : (
              <button
                type="button"
                className={btnStyles.btnPrimary}
                style={{ padding: "7px 12px", fontSize: 13 }}
                onClick={() => {
                  if (generateJob.status === "done" && !genOpen) {
                    resetGenerate();
                  }
                  setGenFocusKinds([]);
                  setGenOpen(true);
                }}
              >
                <SparklesIcon size={14} />
                AI 出题
              </button>
            )}
            <button
              type="button"
              className={btnStyles.iconBtn}
              aria-label="设置与备份"
              title="设置与数据备份"
              onClick={() => setSettingsOpen(true)}
            >
              <SettingsIcon size={18} />
            </button>
          </div>
        </header>
      ) : null}

      <main className={isFocusedSurface ? styles.mainFixed : styles.mainScroll}>
        {route.name === "library" ? (
          <LibraryPage
            onOpenExam={(id) => navigate(`#/p/${encodeURIComponent(id)}/exam`)}
            onOpenReview={(id) => navigate(`#/p/${encodeURIComponent(id)}/review`)}
            onOpenWords={() => navigate("#/words")}
            onOpenAnalytics={() => navigate("#/analytics")}
            onOpenImport={() => setSettingsOpen(true)}
            onOpenGenerate={() => {
              if (generateJob.status === "done" && !genOpen) {
                resetGenerate();
              }
              setGenFocusKinds([]);
              setGenOpen(true);
            }}
            onToast={pushToast}
          />
        ) : route.name === "words" ? (
          <WordsPage
            key={`${route.scope ?? "all"}-${route.source ?? ""}`}
            initialScope={route.scope}
            initialSourceId={route.source}
            onGoLibrary={() => navigate("#/")}
          />
        ) : route.name === "paraphrases" ? (
          <ParaphrasesPage
            onGoLibrary={() => navigate("#/")}
            onJumpReview={(passageId, qNum) =>
              navigate(`#/p/${encodeURIComponent(passageId)}/review?q=${qNum}`)
            }
          />
        ) : route.name === "analytics" ? (
          <AnalyticsPage
            onJumpReview={(passageId, qNum) =>
              navigate(`#/p/${encodeURIComponent(passageId)}/review?q=${qNum}`)
            }
            onPracticeWeakKinds={(kinds) => {
              setGenFocusKinds(kinds);
              setGenOpen(true);
            }}
          />
        ) : openPassage && resolvedPassageMode === "exam" ? (
          <ExamPage
            passage={openPassage}
            onBack={() => navigate("#/")}
            onSubmitted={() => {
              pushToast("答卷已提交，进入精讲复盘", "success");
              navigate(`#/p/${encodeURIComponent(openPassage.id)}/review`);
            }}
            onAbandoned={(hasHistory) => {
              pushToast("已放弃本轮作答");
              navigate(hasHistory ? `#/p/${encodeURIComponent(openPassage.id)}/review` : "#/");
            }}
            onOpenReview={() => navigate(`#/p/${encodeURIComponent(openPassage.id)}/review`)}
          />
        ) : openPassage && resolvedPassageMode === "review" ? (
          <ReviewPage
            passage={openPassage}
            initialQuestion={route.name === "passage" ? route.question : undefined}
            onBack={() => navigate("#/")}
            onRetake={() => {
              dispatch({ type: "startAttempt", id: openPassage.id });
              navigate(`#/p/${encodeURIComponent(openPassage.id)}/exam`);
            }}
            onPracticeVocab={() =>
              navigate(`#/words?source=${encodeURIComponent(openPassage.id)}`)
            }
          />
        ) : (
          <div className={btnStyles.errorCard}>
            <h1 className={btnStyles.errorTitle}>未找到该文章</h1>
            <p className={btnStyles.errorMsg}>请求的文章不存在或已被删除。</p>
            <button type="button" className={btnStyles.btnPrimary} onClick={() => navigate("#/")}>
              返回题库首页
            </button>
          </div>
        )}
      </main>

      {genOpen ? (
        <GenerateModal
          key={genFocusKinds.join(",")}
          open={genOpen}
          initialFocusKinds={genFocusKinds}
          job={generateJob}
          onStart={startGenerate}
          onCancel={cancelGenerate}
          onReset={resetGenerate}
          onClose={() => setGenOpen(false)}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenExam={(id) => navigate(`#/p/${encodeURIComponent(id)}/exam`)}
        />
      ) : null}

      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onToast={pushToast}
      />

      <ToastList items={toasts} />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <StoreProvider>
        <StudioShell />
      </StoreProvider>
    </ErrorBoundary>
  );
}
