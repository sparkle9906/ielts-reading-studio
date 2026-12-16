import styles from "./Components.module.css";

export function Switch({
  id,
  checked,
  onChange,
  ariaLabel,
}: {
  id?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel?: string;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      className={checked ? `${styles.switchTrack} ${styles.switchTrackChecked}` : styles.switchTrack}
      onClick={() => onChange(!checked)}
    >
      <span
        aria-hidden="true"
        className={checked ? `${styles.switchThumb} ${styles.switchThumbChecked}` : styles.switchThumb}
      />
    </button>
  );
}
