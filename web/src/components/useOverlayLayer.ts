import { useEffect, useId } from "react";

const overlayStack: string[] = [];
let previousOverflow: string | null = null;

function syncBodyLock() {
  if (typeof document === "undefined") return;
  if (overlayStack.length > 0) {
    if (previousOverflow === null) {
      previousOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
  } else if (previousOverflow !== null) {
    document.body.style.overflow = previousOverflow;
    previousOverflow = null;
  }
}

export function useOverlayLayer(open: boolean, onClose: () => void) {
  const id = useId();

  useEffect(() => {
    if (!open) return;

    const priorFocus =
      typeof document !== "undefined" && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    overlayStack.push(id);
    syncBodyLock();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (overlayStack[overlayStack.length - 1] !== id) return;
      e.stopPropagation();
      onClose();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      const idx = overlayStack.lastIndexOf(id);
      if (idx >= 0) overlayStack.splice(idx, 1);
      syncBodyLock();
      if (priorFocus && priorFocus.isConnected && overlayStack.length === 0) {
        priorFocus.focus();
      }
    };
  }, [id, open, onClose]);
}
