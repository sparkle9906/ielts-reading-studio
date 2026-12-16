import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { mergeDoc } from "../core/merge.ts";
import { emptyDoc } from "../core/parse.ts";
import {
  forcePushCloud,
  loadCloudConfig,
  saveCloudConfig,
  syncWithCloud,
  type CloudSyncConfig,
} from "../services/cloudSync.ts";
import { loadDoc, saveDoc } from "../services/storage.ts";
import type { Doc } from "../types/domain.ts";
import { StoreContext, type CloudSyncState, type StoreContextValue } from "./context.ts";
import { reduce, type Action } from "./reducer.ts";

export function StoreProvider({ children }: { children: ReactNode }) {
  const [doc, setDoc] = useState<Doc>(() => loadDoc());
  const [cloudConfig, setCloudConfig] = useState<CloudSyncConfig>(() => loadCloudConfig());
  const [cloudState, setCloudState] = useState<CloudSyncState>({ status: "idle", message: "" });

  const latestDocRef = useRef(doc);
  const latestCloudRef = useRef(cloudConfig);
  const syncingRef = useRef(false);
  const skipNextAutoSyncRef = useRef(false);
  const localMutationVersionRef = useRef(0);
  const pendingSyncRef = useRef(false);
  const immediateSyncRef = useRef(false);

  useEffect(() => {
    latestDocRef.current = doc;
    const timer = window.setTimeout(() => {
      saveDoc(doc);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [doc]);

  useEffect(() => {
    latestCloudRef.current = cloudConfig;
    saveCloudConfig(cloudConfig);
  }, [cloudConfig]);

  useEffect(() => {
    const flush = () => saveDoc(latestDocRef.current);
    window.addEventListener("beforeunload", flush);
    return () => window.removeEventListener("beforeunload", flush);
  }, []);

  const syncNow = useCallback(async () => {
    const cfg = latestCloudRef.current;
    if (!cfg.enabled) return;
    if (syncingRef.current) {
      pendingSyncRef.current = true;
      return;
    }
    syncingRef.current = true;
    try {
      while (true) {
        pendingSyncRef.current = false;
        const currentCfg = latestCloudRef.current;
        if (!currentCfg.enabled) break;
        setCloudState({ status: "syncing", message: "正在同步…" });
        const startVersion = localMutationVersionRef.current;
        const res = await syncWithCloud(latestDocRef.current, currentCfg);
        if (localMutationVersionRef.current === startVersion) {
          skipNextAutoSyncRef.current = true;
          latestDocRef.current = res.doc;
          setDoc(res.doc);
          saveDoc(res.doc);
        } else {
          const reconciled = mergeDoc(res.doc, latestDocRef.current);
          skipNextAutoSyncRef.current = true;
          latestDocRef.current = reconciled;
          setDoc(reconciled);
          saveDoc(reconciled);
          pendingSyncRef.current = true;
        }
        setCloudConfig((prev) => ({
          ...prev,
          lastRevision: res.revision,
          lastSyncedAt: res.syncedAt,
        }));
        setCloudState({ status: "ok", message: `已同步 (r${res.revision})` });
        if (!pendingSyncRef.current) break;
      }
    } catch (err) {
      pendingSyncRef.current = false;
      setCloudState({
        status: "error",
        message: err instanceof Error ? err.message : "云端同步失败",
      });
    } finally {
      syncingRef.current = false;
    }
  }, []);

  const updateCloudConfig = useCallback((patch: Partial<CloudSyncConfig>) => {
    setCloudConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const toggleCloudSync = useCallback(
    async (enabled: boolean) => {
      if (!enabled) {
        setCloudConfig((prev) => ({ ...prev, enabled: false }));
        setCloudState({ status: "idle", message: "已关闭云端同步" });
        return;
      }
      const nextCfg = { ...latestCloudRef.current, enabled: true };
      latestCloudRef.current = nextCfg;
      setCloudConfig(nextCfg);
      await syncNow();
    },
    [syncNow],
  );

  const resetAllData = useCallback(async ({ clearCloud = false }: { clearCloud?: boolean } = {}) => {
    const current = latestDocRef.current;
    const blank: Doc = { ...emptyDoc(), settings: current.settings };
    skipNextAutoSyncRef.current = true;
    latestDocRef.current = blank;
    setDoc(blank);
    saveDoc(blank);

    const cfg = latestCloudRef.current;
    if (!cfg.enabled) return;

    if (clearCloud) {
      try {
        setCloudState({ status: "syncing", message: "正在清空云端…" });
        const res = await forcePushCloud(blank, cfg);
        setCloudConfig((prev) => ({
          ...prev,
          lastRevision: res.revision,
          lastSyncedAt: res.syncedAt,
        }));
        setCloudState({ status: "ok", message: "本地与云端已清空" });
      } catch (err) {
        setCloudState({
          status: "error",
          message: err instanceof Error ? err.message : "清空云端失败",
        });
      }
    } else {
      setCloudConfig((prev) => ({ ...prev, enabled: false }));
      setCloudState({ status: "idle", message: "已关闭同步并清空本地" });
    }
  }, []);

  // Debounced auto-sync when local doc changes while enabled
  useEffect(() => {
    if (!cloudConfig.enabled) return;
    if (skipNextAutoSyncRef.current) {
      skipNextAutoSyncRef.current = false;
      return;
    }
    const delay = immediateSyncRef.current ? 0 : 1500;
    immediateSyncRef.current = false;
    const timer = window.setTimeout(() => {
      void syncNow();
    }, delay);
    return () => window.clearTimeout(timer);
  }, [doc, cloudConfig.enabled, syncNow]);

  // Auto-pull on mount and when tab regains focus
  useEffect(() => {
    if (!cloudConfig.enabled) return;
    const initTimer = window.setTimeout(() => {
      void syncNow();
    }, 0);
    const onVisible = () => {
      if (document.visibilityState === "visible" && latestCloudRef.current.enabled) {
        void syncNow();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(initTimer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [cloudConfig.enabled, syncNow]);

  const dispatch = useCallback((action: Action) => {
    localMutationVersionRef.current += 1;
    if (action.type === "completeAttempt" || action.type === "abandonAttempt") {
      immediateSyncRef.current = true;
    }
    setDoc((current) => reduce(current, action));
  }, []);

  const value = useMemo<StoreContextValue>(
    () => ({
      doc,
      passages: doc.passages,
      dispatch,
      cloudConfig,
      cloudState,
      updateCloudConfig,
      toggleCloudSync,
      syncNow,
      resetAllData,
    }),
    [doc, dispatch, cloudConfig, cloudState, updateCloudConfig, toggleCloudSync, syncNow, resetAllData],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}
