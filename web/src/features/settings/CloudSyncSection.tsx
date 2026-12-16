import { useState } from "react";
import btnStyles from "../../components/Components.module.css";
import { EyeIcon, EyeOffIcon } from "../../components/Icons.tsx";
import { Switch } from "../../components/Switch.tsx";
import { testCloudConnection, type CloudSyncConfig } from "../../services/cloudSync.ts";
import type { CloudSyncState } from "../../store/context.ts";
import type { Action } from "../../store/reducer.ts";
import type { BotSettings } from "../../types/domain.ts";
import styles from "../generator/ModalForm.module.css";

export function CloudSyncSection({
  bot,
  cloudConfig,
  cloudState,
  dispatch,
  updateCloudConfig,
  toggleCloudSync,
  syncNow,
}: {
  bot: BotSettings;
  cloudConfig: CloudSyncConfig;
  cloudState: CloudSyncState;
  dispatch: (action: Action) => void;
  updateCloudConfig: (patch: Partial<CloudSyncConfig>) => void;
  toggleCloudSync: (enabled: boolean) => Promise<void>;
  syncNow: () => Promise<void>;
}) {
  const [showSyncToken, setShowSyncToken] = useState(false);
  const [showCloudSetup, setShowCloudSetup] = useState(false);
  const [cloudTestResult, setCloudTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [testingCloud, setTestingCloud] = useState(false);

  async function handleTestCloud() {
    setTestingCloud(true);
    setCloudTestResult(null);
    try {
      const msg = await testCloudConnection(cloudConfig.endpoint, cloudConfig.token);
      setCloudTestResult({ ok: true, text: msg });
    } catch (err) {
      setCloudTestResult({ ok: false, text: err instanceof Error ? err.message : "连接失败" });
    } finally {
      setTestingCloud(false);
    }
  }

  const syncExpanded = cloudConfig.enabled || showCloudSetup;

  return (
    <section className={styles.section}>
      <div className={styles.rowBetween} style={{ marginBottom: syncExpanded ? 12 : 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <h3 className={styles.sectionTitle} style={{ margin: 0 }}>
            云端同步
          </h3>
          {cloudConfig.enabled && cloudState.message ? (
            <span
              className={`${styles.statusBadge} ${
                cloudState.status === "error"
                  ? styles.statusBadgeErr
                  : cloudState.status === "ok"
                    ? styles.statusBadgeOk
                    : ""
              }`}
            >
              {cloudState.message}
            </span>
          ) : !cloudConfig.enabled ? (
            <button
              type="button"
              className={styles.ghostLinkBtn}
              onClick={() => setShowCloudSetup((v) => !v)}
            >
              {showCloudSetup ? "收起" : "配置"}
            </button>
          ) : null}
        </div>
        <Switch
          id="set-cloud-enabled"
          ariaLabel="云端同步"
          checked={cloudConfig.enabled}
          onChange={(checked) => {
            void toggleCloudSync(checked);
          }}
        />
      </div>

      {syncExpanded ? (
        <>
          <div className={styles.formGroup}>
            <label className={styles.label} htmlFor="set-cloud-url">
              服务器地址
            </label>
            <input
              id="set-cloud-url"
              className={styles.input}
              placeholder="https://35-194-132-233.sslip.io"
              value={cloudConfig.endpoint}
              onChange={(e) => updateCloudConfig({ endpoint: e.target.value })}
            />
          </div>

          <div className={styles.formGroup}>
            <label className={styles.label} htmlFor="set-cloud-token">
              SYNC_TOKEN
            </label>
            <div className={styles.keyWrap}>
              <input
                id="set-cloud-token"
                type={showSyncToken ? "text" : "password"}
                className={styles.input}
                placeholder="SYNC_TOKEN"
                autoComplete="off"
                value={cloudConfig.token}
                onChange={(e) => updateCloudConfig({ token: e.target.value })}
              />
              <button
                type="button"
                className={styles.eyeBtn}
                aria-label={showSyncToken ? "隐藏密钥" : "显示密钥"}
                onClick={() => setShowSyncToken((v) => !v)}
              >
                {showSyncToken ? <EyeOffIcon size={16} /> : <EyeIcon size={16} />}
              </button>
            </div>
          </div>

          <div className={styles.btnStack} style={{ marginBottom: 12 }}>
            <button
              type="button"
              className={btnStyles.btnSecondary}
              disabled={testingCloud}
              onClick={() => void handleTestCloud()}
            >
              {testingCloud ? "连接中…" : "测试"}
            </button>
            {cloudConfig.enabled ? (
              <button
                type="button"
                className={btnStyles.btnPrimary}
                disabled={cloudState.status === "syncing"}
                onClick={() => void syncNow()}
              >
                {cloudState.status === "syncing" ? "同步中…" : "立即同步"}
              </button>
            ) : null}
          </div>

          {cloudTestResult ? (
            <p className={cloudTestResult.ok ? styles.statusOk : styles.statusErr} style={{ margin: "0 0 12px" }}>
              {cloudTestResult.text}
            </p>
          ) : null}
        </>
      ) : null}

      <div
        className={styles.rowBetween}
        style={{
          paddingTop: syncExpanded ? 10 : 12,
          borderTop: syncExpanded ? "1px solid var(--border-subtle)" : "none",
        }}
      >
        <label className={styles.label} htmlFor="set-schedule-enabled" style={{ cursor: "pointer" }}>
          每日自动出题
        </label>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          {bot.enabled ? (
            <input
              aria-label="每日出题时间"
              type="time"
              className={styles.input}
              style={{ width: "auto", padding: "4px 8px", fontSize: 13 }}
              value={bot.pushTime}
              onChange={(e) => {
                const val = e.target.value;
                if (val) {
                  dispatch({
                    type: "updateSettings",
                    patch: { bot: { ...bot, pushTime: val } },
                  });
                }
              }}
            />
          ) : null}
          <Switch
            id="set-schedule-enabled"
            ariaLabel="每日自动出题"
            checked={bot.enabled}
            onChange={(checked) =>
              dispatch({ type: "updateSettings", patch: { bot: { ...bot, enabled: checked } } })
            }
          />
        </div>
      </div>
    </section>
  );
}
