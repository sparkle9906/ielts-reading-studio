import { useEffect, useMemo, useRef, useState } from "react";
import btnStyles from "../../components/Components.module.css";
import { EyeIcon, EyeOffIcon } from "../../components/Icons.tsx";
import { SelectMenu, type SelectOption } from "../../components/SelectMenu.tsx";
import {
  detectProvider,
  fetchAvailableModels,
  getLocalAILogs,
  PROVIDER_PRESETS,
  sanitizeApiKey,
  subscribeLocalAILogs,
  testConnection,
  type AILogEntry,
  type AIProvider,
} from "../../services/aiClient.ts";
import {
  fetchCloudAILogs,
  fetchCloudModels,
  resolveAIRoute,
  testCloudAI,
  type CloudSyncConfig,
  type ResolvedAIRoute,
} from "../../services/cloudSync.ts";
import type { Action } from "../../store/reducer.ts";
import type { AIRouteMode, ApiMode, ReasoningEffort, Settings } from "../../types/domain.ts";
import styles from "../generator/ModalForm.module.css";
import { AILogPanel } from "./AILogPanel.tsx";

const PROVIDER_TABS: { value: AIProvider; label: string }[] = [
  { value: "gemini", label: "Gemini" },
  { value: "openai", label: "OpenAI" },
  { value: "anthropic", label: "Anthropic" },
  { value: "custom", label: "自定义" },
];

const API_MODE_TABS: { value: ApiMode; label: string }[] = [
  { value: "auto", label: "自动" },
  { value: "chat", label: "Chat" },
  { value: "responses", label: "Responses" },
];

const REASONING_EFFORT_TABS: { value: ReasoningEffort; label: string }[] = [
  { value: "auto", label: "自动" },
  { value: "none", label: "关闭" },
  { value: "low", label: "低" },
  { value: "medium", label: "中" },
  { value: "high", label: "高" },
];

const AI_ROUTE_TABS: { value: AIRouteMode; label: string }[] = [
  { value: "auto", label: "自动" },
  { value: "direct", label: "本地直连" },
  { value: "cloud", label: "云端转发" },
];

function SegmentedTabs<T extends string>({
  options,
  value,
  onChange,
  role,
  ariaLabel,
  useTabRole = false,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
  role?: string;
  ariaLabel?: string;
  useTabRole?: boolean;
}) {
  return (
    <div className={styles.segmented} role={role} aria-label={ariaLabel}>
      {options.map((tab) => {
        const active = value === tab.value;
        return (
          <button
            key={tab.value}
            type="button"
            role={useTabRole ? "tab" : undefined}
            aria-selected={useTabRole ? active : undefined}
            className={active ? `${styles.segmentBtn} ${styles.segmentBtnActive}` : styles.segmentBtn}
            onClick={() => onChange(tab.value)}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

function routeStatusText(route: ResolvedAIRoute): string {
  if (route.blockedReason) return "云端未配置就绪";
  return route.viaCloud ? "当前：经云端转发" : "当前：本地直连";
}

export function AISettingsSection({
  open,
  settings,
  cloudConfig,
  dispatch,
  onToast,
}: {
  open: boolean;
  settings: Settings;
  cloudConfig: CloudSyncConfig;
  dispatch: (action: Action) => void;
  onToast: (text: string, tone?: "neutral" | "success" | "error") => void;
}) {
  const { apiBase, apiKey } = settings;
  const provider = settings.aiProvider ?? detectProvider(apiBase);
  const aiRouteMode: AIRouteMode = settings.aiRoute ?? "auto";
  const resolvedRoute = resolveAIRoute(cloudConfig, settings);

  const [editingModelManually, setEditingModelManually] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [modelsStatus, setModelsStatus] = useState<{ ok: boolean; text: string } | null>(null);

  const [showLogs, setShowLogs] = useState(false);
  const [logSource, setLogSource] = useState<"local" | "cloud">(() =>
    resolvedRoute.viaCloud && resolvedRoute.cloudReady ? "cloud" : "local",
  );
  const [localLogs, setLocalLogs] = useState<AILogEntry[]>(() => getLocalAILogs());
  const [cloudLogs, setCloudLogs] = useState<AILogEntry[]>([]);
  const [loadingCloudLogs, setLoadingCloudLogs] = useState(false);
  const [cloudLogsError, setCloudLogsError] = useState<string | null>(null);

  const requestVersion = useRef(0);
  const modelRequest = useRef<AbortController | null>(null);

  const scope = JSON.stringify([
    open,
    provider,
    apiBase,
    apiKey,
    aiRouteMode,
    cloudConfig.enabled,
    cloudConfig.endpoint,
    cloudConfig.token,
  ]);
  const [previousScope, setPreviousScope] = useState(scope);
  if (scope !== previousScope) {
    setPreviousScope(scope);
    setFetchedModels([]);
    setModelsStatus(null);
    setTestResult(null);
    setFetchingModels(false);
    setTesting(false);
  }

  useEffect(
    () => () => {
      requestVersion.current += 1;
      modelRequest.current?.abort();
    },
    [scope],
  );

  useEffect(() => subscribeLocalAILogs(() => setLocalLogs(getLocalAILogs())), []);

  async function refreshCloudLogs() {
    if (!resolvedRoute.cloudReady) {
      setCloudLogsError("云端同步未开启或未配置完整");
      return;
    }
    setLoadingCloudLogs(true);
    setCloudLogsError(null);
    try {
      setCloudLogs(await fetchCloudAILogs(cloudConfig));
    } catch (err) {
      setCloudLogsError(err instanceof Error ? err.message : "拉取云端日志失败");
    } finally {
      setLoadingCloudLogs(false);
    }
  }

  function handleToggleLogs() {
    const next = !showLogs;
    setShowLogs(next);
    if (!next) return;
    const target = resolvedRoute.viaCloud && resolvedRoute.cloudReady ? "cloud" : "local";
    setLogSource(target);
    if (target === "cloud") void refreshCloudLogs();
  }

  function handleSelectProvider(next: AIProvider) {
    if (provider === next) return;
    setEditingModelManually(false);
    setShowKey(false);
    dispatch({ type: "switchAIProvider", provider: next });
  }

  async function handleTest() {
    if (resolvedRoute.blockedReason) {
      setTestResult({ ok: false, text: resolvedRoute.blockedReason });
      return;
    }
    const version = requestVersion.current;
    setTesting(true);
    setTestResult(null);
    try {
      const viaCloud = resolvedRoute.viaCloud;
      const reply = viaCloud ? await testCloudAI(cloudConfig, settings) : await testConnection(settings);
      if (version !== requestVersion.current) return;
      setTestResult({ ok: true, text: `${viaCloud ? "云端正常" : "直连正常"}：${reply}` });
    } catch (err) {
      if (version !== requestVersion.current) return;
      setTestResult({ ok: false, text: err instanceof Error ? err.message : "连接失败" });
    } finally {
      if (version === requestVersion.current) setTesting(false);
    }
  }

  async function handleFetchModels() {
    if (resolvedRoute.blockedReason) {
      setModelsStatus({ ok: false, text: resolvedRoute.blockedReason });
      return;
    }
    modelRequest.current?.abort();
    const controller = new AbortController();
    modelRequest.current = controller;
    setFetchingModels(true);
    setModelsStatus(null);
    try {
      const list = resolvedRoute.viaCloud
        ? await fetchCloudModels(cloudConfig, settings, controller.signal)
        : await fetchAvailableModels(settings, controller.signal);
      if (controller.signal.aborted) return;
      setFetchedModels(list);
      setModelsStatus(
        list.length ? { ok: true, text: `${list.length} 个模型` } : { ok: false, text: "无可用对话模型" },
      );
      if (list.length) {
        setEditingModelManually(false);
        if (!settings.model.trim()) {
          dispatch({ type: "updateSettings", patch: { model: list[0] } });
        }
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      setModelsStatus({ ok: false, text: err instanceof Error ? err.message : "拉取失败" });
    } finally {
      if (modelRequest.current === controller) {
        modelRequest.current = null;
        if (!controller.signal.aborted) setFetchingModels(false);
      }
    }
  }

  const modelOptions = useMemo<SelectOption<string>[]>(() => {
    const presetModels = provider === "custom" ? [] : PROVIDER_PRESETS[provider].models;
    const ids = [...new Set([...fetchedModels, ...presetModels, settings.model.trim()].filter(Boolean))];
    return ids.map((id) => ({ value: id, label: id }));
  }, [fetchedModels, provider, settings.model]);

  const canSelectModel = provider !== "custom" || fetchedModels.length > 0;

  return (
    <section className={styles.section}>
      <h3 className={styles.sectionTitle}>AI 接口</h3>

      <div className={styles.formGroup}>
        <SegmentedTabs
          options={PROVIDER_TABS}
          value={provider}
          onChange={handleSelectProvider}
          role="tablist"
          ariaLabel="AI 服务商"
          useTabRole
        />
      </div>

      {provider === "custom" ? (
        <>
          <div className={styles.formGroup}>
            <label className={styles.label} htmlFor="set-base">
              Base URL
            </label>
            <input
              id="set-base"
              className={styles.input}
              placeholder="https://example.com/v1"
              value={settings.apiBase}
              onChange={(e) => dispatch({ type: "updateSettings", patch: { apiBase: e.target.value } })}
            />
          </div>

          <div className={styles.formGroup}>
            <span className={styles.label}>协议</span>
            <SegmentedTabs
              options={API_MODE_TABS}
              value={settings.apiMode}
              onChange={(apiMode) => dispatch({ type: "updateSettings", patch: { apiMode } })}
            />
          </div>
        </>
      ) : null}

      <div className={styles.formGroup}>
        <label className={styles.label} htmlFor="set-key">
          API Key
        </label>
        <div className={styles.keyWrap}>
          <input
            id="set-key"
            type={showKey ? "text" : "password"}
            className={styles.input}
            placeholder="粘贴 Key 或 curl 命令"
            autoComplete="off"
            value={settings.apiKey}
            onChange={(e) => {
              const raw = e.target.value;
              if (/curl\s+|x-goog-api-key|x-api-key|bearer\s+/i.test(raw)) {
                const extracted = sanitizeApiKey(raw);
                if (extracted && extracted !== raw.trim()) {
                  dispatch({ type: "updateSettings", patch: { apiKey: extracted } });
                  onToast("已提取 API Key", "success");
                  return;
                }
              }
              dispatch({ type: "updateSettings", patch: { apiKey: raw } });
            }}
          />
          <button
            type="button"
            className={styles.eyeBtn}
            aria-label={showKey ? "隐藏 API Key" : "显示 API Key"}
            onClick={() => setShowKey((v) => !v)}
          >
            {showKey ? <EyeOffIcon size={16} /> : <EyeIcon size={16} />}
          </button>
        </div>
      </div>

      <div className={styles.formGroup}>
        <div className={styles.rowBetween}>
          <label className={styles.label} htmlFor="set-model">
            模型
          </label>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            {modelsStatus ? (
              <span role="status" className={modelsStatus.ok ? styles.statusOk : styles.statusErr}>
                {modelsStatus.text}
              </span>
            ) : null}
            {canSelectModel ? (
              <button
                type="button"
                className={styles.ghostLinkBtn}
                onClick={() => setEditingModelManually((v) => !v)}
              >
                {editingModelManually ? "列表" : "手填"}
              </button>
            ) : null}
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            {!canSelectModel || editingModelManually ? (
              <input
                id="set-model"
                className={styles.input}
                placeholder="输入模型名称"
                value={settings.model}
                onChange={(e) => dispatch({ type: "updateSettings", patch: { model: e.target.value } })}
              />
            ) : (
              <SelectMenu
                id="set-model"
                ariaLabel="选择模型"
                fullWidth
                options={modelOptions}
                value={settings.model.trim() || modelOptions[0]?.value || ""}
                onChange={(next) => dispatch({ type: "updateSettings", patch: { model: next } })}
              />
            )}
          </div>
          <button
            type="button"
            className={btnStyles.btnSecondary}
            disabled={fetchingModels}
            onClick={() => void handleFetchModels()}
          >
            {fetchingModels ? "拉取中…" : "拉取"}
          </button>
        </div>
      </div>

      <div className={styles.formGroup}>
        <span className={styles.label}>思考等级</span>
        <SegmentedTabs
          options={REASONING_EFFORT_TABS}
          value={settings.reasoningEffort}
          onChange={(reasoningEffort) => dispatch({ type: "updateSettings", patch: { reasoningEffort } })}
        />
      </div>

      <div className={styles.formGroup}>
        <div className={styles.rowBetween}>
          <span className={styles.label}>请求方式</span>
          <span className={resolvedRoute.blockedReason ? styles.statusErr : styles.hint}>
            {routeStatusText(resolvedRoute)}
          </span>
        </div>
        <SegmentedTabs
          options={AI_ROUTE_TABS}
          value={aiRouteMode}
          onChange={(aiRoute) => dispatch({ type: "updateSettings", patch: { aiRoute } })}
          role="group"
          ariaLabel="AI 请求方式"
        />
      </div>

      <div className={styles.rowBetween}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button
            type="button"
            className={btnStyles.btnSecondary}
            disabled={testing}
            onClick={() => void handleTest()}
          >
            {testing ? "测试中…" : "测试连接"}
          </button>
          <button type="button" className={styles.ghostLinkBtn} onClick={handleToggleLogs}>
            {showLogs ? "收起日志" : `请求日志 (${localLogs.length})`}
          </button>
        </div>
        {testResult ? (
          <span className={testResult.ok ? styles.statusOk : styles.statusErr}>{testResult.text}</span>
        ) : null}
      </div>

      {showLogs ? (
        <AILogPanel
          logSource={logSource}
          localLogs={localLogs}
          cloudLogs={cloudLogs}
          loadingCloudLogs={loadingCloudLogs}
          cloudLogsError={cloudLogsError}
          onSelectSource={setLogSource}
          onRefreshCloud={() => void refreshCloudLogs()}
          onToast={onToast}
        />
      ) : null}
    </section>
  );
}
