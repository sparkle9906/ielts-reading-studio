import { useCallback, useEffect, useRef, useState } from "react";
import { generatePassage, type GenerateOptions } from "../../services/aiClient.ts";
import {
  cancelCloudGenerate,
  getCloudGenerateJob,
  isCloudReady,
  resolveAIRoute,
  startCloudGenerate,
  type CloudGenerateJob,
  type CloudSyncConfig,
} from "../../services/cloudSync.ts";
import type { Action } from "../../store/reducer.ts";
import type { Passage, Settings } from "../../types/domain.ts";

export type GenerateJobState = {
  status: "idle" | "running" | "done" | "error";
  seconds: number;
  errorMsg: string;
  draft: Passage | null;
};

const INITIAL_JOB: GenerateJobState = {
  status: "idle",
  seconds: 0,
  errorMsg: "",
  draft: null,
};

const POLL_INTERVAL_MS = 2500;
const MAX_POLL_FAILURES = 5;

export function useGenerateJob({
  settings,
  cloudConfig,
  dispatch,
  onSyncNow,
  onToast,
}: {
  settings: Settings;
  cloudConfig: CloudSyncConfig;
  dispatch: (action: Action) => void;
  onSyncNow: () => Promise<unknown>;
  onToast: (text: string, tone?: "neutral" | "success" | "error") => void;
}) {
  const [job, setJob] = useState<GenerateJobState>(INITIAL_JOB);
  const abortRef = useRef<AbortController | null>(null);
  const cloudJobIdRef = useRef<string | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const pollGenRef = useRef(0);

  const cloudConfigRef = useRef(cloudConfig);
  const dispatchRef = useRef(dispatch);
  const onSyncNowRef = useRef(onSyncNow);
  const onToastRef = useRef(onToast);

  useEffect(() => {
    cloudConfigRef.current = cloudConfig;
    dispatchRef.current = dispatch;
    onSyncNowRef.current = onSyncNow;
    onToastRef.current = onToast;
  }, [cloudConfig, dispatch, onSyncNow, onToast]);

  const stopCloudPolling = useCallback(() => {
    pollGenRef.current += 1;
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const failJob = useCallback((msg: string, resetSeconds = false) => {
    setJob((prev) => ({
      status: "error",
      seconds: resetSeconds ? 0 : prev.seconds,
      errorMsg: msg,
      draft: null,
    }));
    onToastRef.current(msg, "error");
  }, []);

  const applyCloudResult = useCallback(
    (remote: CloudGenerateJob) => {
      if (remote.status === "done" && remote.passage) {
        cloudJobIdRef.current = null;
        dispatchRef.current({ type: "keepGenerated", passage: remote.passage });
        void onSyncNowRef.current().catch(() => {});
        setJob((prev) => ({
          status: "done",
          seconds: prev.seconds,
          errorMsg: "",
          draft: remote.passage ?? null,
        }));
        onToastRef.current("新文章已生成并加入题库", "success");
        return true;
      }
      if (remote.status === "error") {
        cloudJobIdRef.current = null;
        failJob(remote.error || "生成失败");
        return true;
      }
      if (remote.status === "cancelled") {
        cloudJobIdRef.current = null;
        setJob(INITIAL_JOB);
        return true;
      }
      return false;
    },
    [failJob],
  );

  const pollOnce = useCallback(
    async (jobId: string, token: number): Promise<"continue" | "stop" | "retry"> => {
      const cfg = cloudConfigRef.current;
      if (!isCloudReady(cfg)) {
        stopCloudPolling();
        return "stop";
      }
      try {
        const remote = await getCloudGenerateJob(cfg, jobId);
        if (pollGenRef.current !== token) return "stop";
        if (!remote) {
          cloudJobIdRef.current = null;
          setJob(INITIAL_JOB);
          return "stop";
        }
        return applyCloudResult(remote) ? "stop" : "continue";
      } catch {
        return pollGenRef.current !== token ? "stop" : "retry";
      }
    },
    [applyCloudResult, stopCloudPolling],
  );

  const beginPollingJob = useCallback(
    (jobId: string, createdAt: number) => {
      stopCloudPolling();
      const token = pollGenRef.current;
      cloudJobIdRef.current = jobId;
      const elapsed = Math.max(0, Math.round((Date.now() - createdAt) / 1000));
      setJob({ status: "running", seconds: elapsed, errorMsg: "", draft: null });

      let failures = 0;
      const scheduleNext = () => {
        if (pollGenRef.current !== token) return;
        pollTimerRef.current = window.setTimeout(async () => {
          if (pollGenRef.current !== token) return;
          const outcome = await pollOnce(jobId, token);
          if (outcome === "stop" || pollGenRef.current !== token) return;
          if (outcome === "continue") {
            failures = 0;
          } else {
            failures += 1;
            if (failures >= MAX_POLL_FAILURES) {
              cloudJobIdRef.current = null;
              failJob("查询云端生成状态失败");
              return;
            }
          }
          scheduleNext();
        }, POLL_INTERVAL_MS);
      };

      scheduleNext();
    },
    [failJob, pollOnce, stopCloudPolling],
  );

  // Clean up polling on unmount
  useEffect(() => {
    return () => {
      stopCloudPolling();
      abortRef.current?.abort();
    };
  }, [stopCloudPolling]);

  // Resume running cloud generation job when cloud routing is active and ready
  const routeState = resolveAIRoute(cloudConfig, settings);
  const canPollCloud = routeState.viaCloud && routeState.cloudReady;
  useEffect(() => {
    if (!canPollCloud) {
      if (cloudJobIdRef.current) {
        stopCloudPolling();
        cloudJobIdRef.current = null;
      }
      return;
    }
    if (cloudJobIdRef.current) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      void getCloudGenerateJob(cloudConfigRef.current)
        .then((remote) => {
          if (cancelled || !remote || remote.status !== "running") return;
          if (!cloudJobIdRef.current) {
            beginPollingJob(remote.id, remote.createdAt);
          }
        })
        .catch(() => {
          // Ignore background probe errors on startup
        });
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [canPollCloud, cloudConfig.endpoint, beginPollingJob, stopCloudPolling]);

  useEffect(() => {
    if (job.status !== "running") return;
    const timer = window.setInterval(() => {
      setJob((prev) => (prev.status === "running" ? { ...prev, seconds: prev.seconds + 1 } : prev));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [job.status]);

  const startCloudJob = useCallback(
    (options: GenerateOptions) => {
      abortRef.current?.abort();
      stopCloudPolling();
      const token = pollGenRef.current;
      setJob({ status: "running", seconds: 0, errorMsg: "", draft: null });

      void startCloudGenerate(cloudConfig, options, settings)
        .then((remote) => {
          if (pollGenRef.current !== token) return;
          if (applyCloudResult(remote)) return;
          beginPollingJob(remote.id, remote.createdAt);
        })
        .catch((err: unknown) => {
          if (pollGenRef.current !== token) return;
          failJob(err instanceof Error ? err.message : "提交云端出题失败", true);
        });
    },
    [cloudConfig, settings, stopCloudPolling, applyCloudResult, beginPollingJob, failJob],
  );

  const startDirectJob = useCallback(
    (options: GenerateOptions) => {
      if (!settings.apiKey.trim()) {
        setJob({
          status: "error",
          seconds: 0,
          errorMsg: "未检测到 API Key，请先在设置中配置后再出题。",
          draft: null,
        });
        return;
      }

      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setJob({ status: "running", seconds: 0, errorMsg: "", draft: null });

      void generatePassage(settings, options, ctrl.signal)
        .then((passage) => {
          if (ctrl.signal.aborted) return;
          dispatch({ type: "keepGenerated", passage });
          setJob((prev) => ({
            status: "done",
            seconds: prev.seconds,
            errorMsg: "",
            draft: passage,
          }));
          onToast("新文章已生成并加入题库", "success");
        })
        .catch((err: unknown) => {
          if (ctrl.signal.aborted) return;
          failJob(err instanceof Error ? err.message : "生成失败");
        });
    },
    [settings, dispatch, onToast, failJob],
  );

  const start = useCallback(
    (options: GenerateOptions) => {
      const route = resolveAIRoute(cloudConfig, settings);
      if (route.blockedReason) {
        failJob(route.blockedReason, true);
        return;
      }
      if (route.viaCloud) startCloudJob(options);
      else startDirectJob(options);
    },
    [cloudConfig, settings, failJob, startCloudJob, startDirectJob],
  );

  const cancel = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    stopCloudPolling();
    const activeJobId = cloudJobIdRef.current;
    cloudJobIdRef.current = null;
    if (activeJobId && isCloudReady(cloudConfigRef.current)) {
      void cancelCloudGenerate(cloudConfigRef.current, activeJobId).catch(() => {});
    }
    setJob(INITIAL_JOB);
  }, [stopCloudPolling]);

  const reset = useCallback(() => {
    setJob((prev) => (prev.status === "running" ? prev : INITIAL_JOB));
  }, []);

  return { job, start, cancel, reset };
}
