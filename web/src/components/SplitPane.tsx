import { useRef, useState, type ReactNode } from "react";
import styles from "./Components.module.css";

const MIN_RATIO = 0.32;
const MAX_RATIO = 0.68;

function clampRatio(val: number): number {
  return Math.max(MIN_RATIO, Math.min(MAX_RATIO, val));
}

function loadStoredRatio(storageKey: string | undefined, fallback: number): number {
  if (!storageKey || typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return fallback;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? clampRatio(parsed) : fallback;
  } catch {
    return fallback;
  }
}

function persistRatio(storageKey: string | undefined, ratio: number): void {
  if (!storageKey || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey, ratio.toFixed(4));
  } catch {
    // Ignore storage quota errors
  }
}

export function SplitPane({
  left,
  right,
  initialRatio = 0.52,
  storageKey,
}: {
  left: ReactNode;
  right: ReactNode;
  initialRatio?: number;
  storageKey?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [ratio, setRatio] = useState(() => loadStoredRatio(storageKey, initialRatio));
  const [dragging, setDragging] = useState(false);

  function updateRatio(next: number, save = false) {
    const clamped = clampRatio(next);
    setRatio(clamped);
    if (save) persistRatio(storageKey, clamped);
    return clamped;
  }

  function startDrag(e: React.PointerEvent<HTMLDivElement>) {
    e.preventDefault();
    const container = containerRef.current;
    if (!container) return;
    setDragging(true);
    let latest = ratio;

    const onMove = (moveEvent: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      latest = clampRatio((moveEvent.clientX - rect.left) / rect.width);
      setRatio(latest);
    };

    const onUp = () => {
      setDragging(false);
      persistRatio(storageKey, latest);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      updateRatio(ratio - 0.02, true);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      updateRatio(ratio + 0.02, true);
    } else if (e.key === "Home") {
      e.preventDefault();
      updateRatio(initialRatio, true);
    }
  }

  const pct = (ratio * 100).toFixed(2);

  return (
    <div
      ref={containerRef}
      className={styles.splitPane}
      style={{ gridTemplateColumns: `minmax(0, ${pct}%) 5px minmax(0, ${(100 - ratio * 100).toFixed(2)}%)` }}
    >
      <div className={styles.splitLeft}>{left}</div>
      <div
        role="separator"
        tabIndex={0}
        aria-orientation="vertical"
        aria-label="调整左右分栏比例（支持拖拽或左右方向键，双击重置）"
        aria-valuemin={Math.round(MIN_RATIO * 100)}
        aria-valuemax={Math.round(MAX_RATIO * 100)}
        aria-valuenow={Math.round(ratio * 100)}
        title="拖拽调整分栏宽度（双击重置）"
        className={dragging ? `${styles.splitHandle} ${styles.splitHandleDragging}` : styles.splitHandle}
        onPointerDown={startDrag}
        onDoubleClick={() => updateRatio(initialRatio, true)}
        onKeyDown={handleKeyDown}
      />
      <div className={styles.splitRight}>{right}</div>
    </div>
  );
}
