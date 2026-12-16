import { useEffect, useMemo, useRef, useState } from "react";
import btnStyles from "../../components/Components.module.css";
import { EyeIcon, EyeOffIcon } from "../../components/Icons.tsx";
import { SelectMenu, type SelectOption } from "../../components/SelectMenu.tsx";
import {
  detectProvider,
  fetchAvailableModels,
  PROVIDER_PRESETS,
  sanitizeApiKey,
  testConnection,
  type AIProvider,
} from "../../services/aiClient.ts";
import { fetchCloudModels, isCloudReady, testCloudAI, type CloudSyncConfig } from "../../services/cloudSync.ts";
import type { Action } from "../../store/reducer.ts";
import type { ApiMode, ReasoningEffort, Settings } from "../../types/domain.ts";
import styles from "../generator/ModalForm.module.css";

const PROVIDER_TABS: { id: AIProvider; label: string }[] = [
  { id: "gemini", label: "Gemini" },
  { id: "openai", label: "OpenAI" },
  { id: "anthropic", label: "Anthropic" },
  { id: "custom", label: "自定义" },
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
  const [editingModelManually, setEditingModelManually] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [modelsStatus, setModelsStatus] = useState<{ ok: boolean; text: string } | null>(null);

  const requestVersion = useRef(0);
  const modelRequest = useRef<AbortController | null>(null);

  const scope = JSON.stringify([
    open,
    provider,
    apiBase,
    apiKey,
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

  function handleSelectProvider(next: AIProvider) {
    if (provider === next) return;
    setEditingModelManually(false);
    setShowKey(false);
    dispatch({ type: "switchAIProvider", provider: next });
  }

  async function handleTest() {
    const version = requestVersion.current;
    setTesting(true);
    setTestResult(null);
    try {
      const viaCloud = isCloudReady(cloudConfig);
      const reply = viaCloud
        ? await testCloudAI(cloudConfig, settings)
        : await testConnection(settings);
      if (version !== requestVersion.current) return;
      setTestResult({ ok: true, text: `${viaCloud ? "云端正常" : "连接正常"}：${reply}` });
    } catch (err) {
      if (version !== requestVersion.current) return;
      setTestResult({ ok: false, text: err instanceof Error ? err.message : "连接失败" });
    } finally {
      if (version === requestVersion.current) setTesting(false);
    }
  }

  async function handleFetchModels() {
    modelRequest.current?.abort();
    const controller = new AbortController();
    modelRequest.current = controller;
    setFetchingModels(true);
    setModelsStatus(null);
    try {
      const list = isCloudReady(cloudConfig)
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
        <div className={styles.segmented} role="tablist" aria-label="AI 服务商">
          {PROVIDER_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={provider === tab.id}
              className={provider === tab.id ? `${styles.segmentBtn} ${styles.segmentBtnActive}` : styles.segmentBtn}
              onClick={() => handleSelectProvider(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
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
            <div className={styles.segmented}>
              {API_MODE_TABS.map((tab) => (
                <button
                  key={tab.value}
                  type="button"
                  className={
                    settings.apiMode === tab.value
                      ? `${styles.segmentBtn} ${styles.segmentBtnActive}`
                      : styles.segmentBtn
                  }
                  onClick={() => dispatch({ type: "updateSettings", patch: { apiMode: tab.value } })}
                >
                  {tab.label}
                </button>
              ))}
            </div>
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
        <div className={styles.segmented}>
          {REASONING_EFFORT_TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              className={
                settings.reasoningEffort === tab.value
                  ? `${styles.segmentBtn} ${styles.segmentBtnActive}`
                  : styles.segmentBtn
              }
              onClick={() => dispatch({ type: "updateSettings", patch: { reasoningEffort: tab.value } })}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className={styles.rowBetween}>
        <button
          type="button"
          className={btnStyles.btnSecondary}
          disabled={testing}
          onClick={() => void handleTest()}
        >
          {testing ? "测试中…" : "测试连接"}
        </button>
        {testResult ? (
          <span className={testResult.ok ? styles.statusOk : styles.statusErr}>{testResult.text}</span>
        ) : null}
      </div>
    </section>
  );
}
