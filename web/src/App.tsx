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
import { useGenerateJob, type GenerateJobState } from "./features/generator/useGenerateJob.ts";
import { LibraryPage } from "./features/library/LibraryPage.tsx";
import { ParaphrasesPage } from "./features/paraphrases/ParaphrasesPage.tsx";
import { ReviewPage } from "./features/review/ReviewPage.tsx";
import { SettingsDrawer } from "./features/settings/SettingsDrawer.tsx";
import { WordsPage } from "./features/vocab/WordsPage.tsx";
import type { CloudSyncConfig } from "./services/cloudSync.ts";
import { StoreProvider } from "./store/StoreContext.tsx";
import { useStore } from "./store/useStore.ts";
import type { PassageProgress, QuestionKind } from "./types/domain.ts";
import styles from "./App.module.css";

type Route =
  | { name: "library" }
  | { name: "words"; scope?: "all" | "starred"; source?: string }
  | { name: "paraphrases" }
  | { name: "analytics" }
  | { name: "passage"; id: string; mode?: "exam" | "review"; question?: number };

const NAV_ITEMS = [
  { name: "library", hash: "#/", label: "题库", Icon: BookOpenIcon },
  { name: "words", hash: "#/words", label: "单词", Icon: CardsIcon },
  { name: "paraphrases", hash: "#/paraphrases", label: "替换", Icon: ArrowLeftRightIcon },
  { name: "analytics", hash: "#/analytics", label: "分析", Icon: BarChartIcon },
] as const;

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
    const parts = pathPart.slice(4).split("/");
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

function resolvePassageMode(route: Route, entry?: PassageProgress): "exam" | "review" {
  if (route.name === "passage" && route.mode) return route.mode;
  if (entry?.active) return "exam";
  if ((entry?.attempts.length ?? 0) > 0) return "review";
  return "exam";
}

function SyncStatusButton({
  cloudConfig,
  cloudState,
  onSyncNow,
}: {
  cloudConfig: CloudSyncConfig;
  cloudState: { status: string; message?: string };
  onSyncNow: () => void;
}) {
  if (!cloudConfig.enabled) return null;

  let dotClass = "";
  if (cloudState.status === "syncing") dotClass = styles.syncDotSyncing;
  else if (cloudState.status === "error") dotClass = styles.syncDotErr;
  else if (cloudState.status === "ok") dotClass = styles.syncDotOk;

  let label = "云同步";
  if (cloudState.status === "syncing") label = "同步中";
  else if (cloudState.status === "error") label = "同步失败";
  else if (cloudConfig.lastRevision != null) label = `r${cloudConfig.lastRevision}`;

  const title =
    cloudState.status === "error"
      ? `${cloudState.message || "云同步失败"}（点击立即重试）`
      : cloudState.message || "云端同步已开启（点击立即同步）";

  return (
    <button
      type="button"
      className={cloudState.status === "error" ? `${styles.syncPill} ${styles.syncPillErr}` : styles.syncPill}
      title={title}
      onClick={onSyncNow}
    >
      <span className={`${styles.syncDot} ${dotClass}`} aria-hidden="true" />
      <span className="tabular">{label}</span>
    </button>
  );
}

function AppHeader({
  routeName,
  cloudConfig,
  cloudState,
  generateJob,
  onNavigate,
  onSyncNow,
  onOpenGenerate,
  onResumeGenerate,
  onOpenSettings,
}: {
  routeName: Route["name"];
  cloudConfig: CloudSyncConfig;
  cloudState: { status: string; message?: string };
  generateJob: GenerateJobState;
  onNavigate: (hash: string) => void;
  onSyncNow: () => void;
  onOpenGenerate: () => void;
  onResumeGenerate: () => void;
  onOpenSettings: () => void;
}) {
  return (
    <header className={styles.topHeader}>
      <div className={styles.leftCluster}>
        <button type="button" className={styles.brand} onClick={() => onNavigate("#/")}>
          <span className={styles.brandMark}>I</span>
          <span className={styles.brandText}>IELTS Reading Studio</span>
        </button>

        <nav className={styles.nav} aria-label="主导航">
          {NAV_ITEMS.map(({ name, hash, label, Icon }) => {
            const active = routeName === name;
            return (
              <button
                key={name}
                type="button"
                aria-current={active ? "page" : undefined}
                className={active ? `${styles.navBtn} ${styles.navBtnActive}` : styles.navBtn}
                onClick={() => onNavigate(hash)}
              >
                <Icon size={15} />
                {label}
              </button>
            );
          })}
        </nav>
      </div>

      <div className={styles.rightCluster}>
        <SyncStatusButton cloudConfig={cloudConfig} cloudState={cloudState} onSyncNow={onSyncNow} />
        {generateJob.status === "running" ? (
          <button type="button" className={`${styles.jobBtnRunning} tabular`} onClick={onResumeGenerate}>
            <span className={styles.jobDot} aria-hidden="true" />
            出题中 {generateJob.seconds}s
          </button>
        ) : (
          <button
            type="button"
            className={btnStyles.btnPrimary}
            style={{ padding: "7px 12px", fontSize: 13 }}
            onClick={onOpenGenerate}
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
          onClick={onOpenSettings}
        >
          <SettingsIcon size={18} />
        </button>
      </div>
    </header>
  );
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

  const openGenerateModal = useCallback(
    (focusKinds: QuestionKind[] = []) => {
      if (focusKinds.length === 0 && generateJob.status === "done" && !genOpen) {
        resetGenerate();
      }
      setGenFocusKinds(focusKinds);
      setGenOpen(true);
    },
    [generateJob.status, genOpen, resetGenerate],
  );

  const openPassage = route.name === "passage" ? passages.find((p) => p.id === route.id) : undefined;
  const openEntry = openPassage ? doc.progress[openPassage.id] : undefined;
  const resolvedPassageMode = openPassage ? resolvePassageMode(route, openEntry) : null;
  const isFocusedSurface = Boolean(openPassage && resolvedPassageMode);

  function renderMainView() {
    switch (route.name) {
      case "library":
        return (
          <LibraryPage
            onOpenExam={(id) => navigate(`#/p/${encodeURIComponent(id)}/exam`)}
            onOpenReview={(id) => navigate(`#/p/${encodeURIComponent(id)}/review`)}
            onOpenWords={() => navigate("#/words")}
            onOpenAnalytics={() => navigate("#/analytics")}
            onOpenImport={() => setSettingsOpen(true)}
            onOpenGenerate={() => openGenerateModal()}
            onToast={pushToast}
          />
        );
      case "words":
        return (
          <WordsPage
            key={`${route.scope ?? "all"}-${route.source ?? ""}`}
            initialScope={route.scope}
            initialSourceId={route.source}
            onGoLibrary={() => navigate("#/")}
          />
        );
      case "paraphrases":
        return (
          <ParaphrasesPage
            onGoLibrary={() => navigate("#/")}
            onJumpReview={(passageId, qNum) => navigate(`#/p/${encodeURIComponent(passageId)}/review?q=${qNum}`)}
          />
        );
      case "analytics":
        return (
          <AnalyticsPage
            onJumpReview={(passageId, qNum) => navigate(`#/p/${encodeURIComponent(passageId)}/review?q=${qNum}`)}
            onPracticeWeakKinds={(kinds) => openGenerateModal(kinds)}
          />
        );
      case "passage": {
        if (openPassage && resolvedPassageMode === "exam") {
          return (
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
          );
        }
        if (openPassage && resolvedPassageMode === "review") {
          return (
            <ReviewPage
              passage={openPassage}
              initialQuestion={route.question}
              onBack={() => navigate("#/")}
              onRetake={() => {
                dispatch({ type: "startAttempt", id: openPassage.id });
                navigate(`#/p/${encodeURIComponent(openPassage.id)}/exam`);
              }}
              onPracticeVocab={() => navigate(`#/words?source=${encodeURIComponent(openPassage.id)}`)}
            />
          );
        }
        return (
          <div className={btnStyles.errorCard}>
            <h1 className={btnStyles.errorTitle}>未找到该文章</h1>
            <p className={btnStyles.errorMsg}>请求的文章不存在或已被删除。</p>
            <button type="button" className={btnStyles.btnPrimary} onClick={() => navigate("#/")}>
              返回题库首页
            </button>
          </div>
        );
      }
    }
  }

  return (
    <div className={styles.appShell}>
      {!isFocusedSurface ? (
        <AppHeader
          routeName={route.name}
          cloudConfig={cloudConfig}
          cloudState={cloudState}
          generateJob={generateJob}
          onNavigate={navigate}
          onSyncNow={() => void syncNow()}
          onOpenGenerate={() => openGenerateModal()}
          onResumeGenerate={() => setGenOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      ) : null}

      <main className={isFocusedSurface ? styles.mainFixed : styles.mainScroll}>{renderMainView()}</main>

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

      <SettingsDrawer open={settingsOpen} onClose={() => setSettingsOpen(false)} onToast={pushToast} />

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
