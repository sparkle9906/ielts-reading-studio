import { Drawer } from "../../components/Drawer.tsx";
import { Switch } from "../../components/Switch.tsx";
import { useStore } from "../../store/useStore.ts";
import styles from "../generator/ModalForm.module.css";
import { AISettingsSection } from "./AISettingsSection.tsx";
import { CloudSyncSection } from "./CloudSyncSection.tsx";
import { DataBackupSection } from "./DataBackupSection.tsx";

export function SettingsDrawer({
  open,
  onClose,
  onToast,
}: {
  open: boolean;
  onClose: () => void;
  onToast: (text: string, tone?: "neutral" | "success" | "error") => void;
}) {
  const {
    doc,
    dispatch,
    cloudConfig,
    cloudState,
    updateCloudConfig,
    toggleCloudSync,
    syncNow,
    resetAllData,
  } = useStore();

  return (
    <Drawer open={open} title="设置" onClose={onClose}>
      <AISettingsSection
        open={open}
        settings={doc.settings}
        cloudConfig={cloudConfig}
        dispatch={dispatch}
        onToast={onToast}
      />

      <CloudSyncSection
        bot={doc.settings.bot}
        cloudConfig={cloudConfig}
        cloudState={cloudState}
        dispatch={dispatch}
        updateCloudConfig={updateCloudConfig}
        toggleCloudSync={toggleCloudSync}
        syncNow={syncNow}
      />

      <section className={styles.section}>
        <h3 className={styles.sectionTitle}>阅读偏好</h3>

        <div className={styles.formGroup}>
          <span className={styles.label}>字号</span>
          <div className={styles.segmented}>
            {(
              [
                ["sm", "小"],
                ["md", "标准"],
                ["lg", "大"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={
                  doc.settings.fontSize === key ? `${styles.segmentBtn} ${styles.segmentBtnActive}` : styles.segmentBtn
                }
                onClick={() => dispatch({ type: "updateSettings", patch: { fontSize: key } })}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className={styles.rowBetween}>
          <label className={styles.label} htmlFor="set-timer" style={{ cursor: "pointer" }}>
            做题计时器
          </label>
          <Switch
            id="set-timer"
            ariaLabel="做题计时器"
            checked={doc.settings.showTimer}
            onChange={(checked) => dispatch({ type: "updateSettings", patch: { showTimer: checked } })}
          />
        </div>
      </section>

      <DataBackupSection
        doc={doc}
        cloudEnabled={cloudConfig.enabled}
        dispatch={dispatch}
        resetAllData={resetAllData}
        onToast={onToast}
      />
    </Drawer>
  );
}
