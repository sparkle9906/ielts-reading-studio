import { type ReactNode } from "react";
import styles from "./Components.module.css";
import { CloseIcon } from "./Icons.tsx";
import { useOverlayLayer } from "./useOverlayLayer.ts";

export function Drawer({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useOverlayLayer(open, onClose);

  if (!open) return null;

  return (
    <div
      className={styles.drawerBackdrop}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={styles.drawer}>
        <div className={styles.modalHeader}>
          <h2 className={styles.modalTitle}>{title}</h2>
          <button type="button" className={styles.iconBtn} aria-label="关闭" onClick={onClose}>
            <CloseIcon size={18} />
          </button>
        </div>
        <div className={styles.drawerBody}>{children}</div>
      </div>
    </div>
  );
}
