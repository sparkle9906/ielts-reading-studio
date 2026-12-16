import { type ReactNode } from "react";
import styles from "./Components.module.css";
import { CloseIcon } from "./Icons.tsx";
import { useOverlayLayer } from "./useOverlayLayer.ts";

export function Modal({
  open,
  title,
  onClose,
  children,
  footer,
  width,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
}) {
  useOverlayLayer(open, onClose);

  if (!open) return null;

  return (
    <div
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={styles.modal} style={width ? { width: `min(100%, ${width}px)` } : undefined}>
        <div className={styles.modalHeader}>
          <h2 className={styles.modalTitle}>{title}</h2>
          <button type="button" className={styles.iconBtn} aria-label="关闭" onClick={onClose}>
            <CloseIcon size={18} />
          </button>
        </div>
        <div className={styles.modalBody}>{children}</div>
        {footer ? <div className={styles.modalFooter}>{footer}</div> : null}
      </div>
    </div>
  );
}
