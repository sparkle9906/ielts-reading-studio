import styles from "./Components.module.css";

export type ToastItem = {
  id: string;
  text: string;
  tone?: "neutral" | "success" | "error";
};

export function ToastList({ items }: { items: ToastItem[] }) {
  if (!items.length) return null;
  return (
    <div className={styles.toastWrap} aria-live="polite">
      {items.map((item) => {
        const cls =
          item.tone === "success"
            ? `${styles.toast} ${styles.toastSuccess}`
            : item.tone === "error"
              ? `${styles.toast} ${styles.toastError}`
              : styles.toast;
        return (
          <div key={item.id} className={cls}>
            {item.text}
          </div>
        );
      })}
    </div>
  );
}
