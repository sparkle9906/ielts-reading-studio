import { useEffect, useId, useRef, useState } from "react";
import styles from "./Components.module.css";
import { CheckIcon, ChevronDownIcon } from "./Icons.tsx";

export type SelectOption<T extends string> = {
  value: T;
  label: string;
  description?: string;
};

export function SelectMenu<T extends string>({
  id,
  options,
  value,
  onChange,
  prefix,
  ariaLabel,
  align = "left",
  fullWidth = false,
  maxWidth,
}: {
  id?: string;
  options: SelectOption<T>[];
  value: T;
  onChange: (next: T) => void;
  prefix?: string;
  ariaLabel: string;
  align?: "left" | "right";
  fullWidth?: boolean;
  maxWidth?: number;
}) {
  const [open, setOpen] = useState(false);
  const [focusIdx, setFocusIdx] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();

  const selectedIndex = Math.max(0, options.findIndex((o) => o.value === value));
  const selected = options[selectedIndex];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function toggleOpen() {
    setOpen((prev) => {
      const next = !prev;
      if (next) setFocusIdx(selectedIndex);
      return next;
    });
  }

  function handleTriggerKeyDown(e: React.KeyboardEvent<HTMLButtonElement>) {
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        setFocusIdx(selectedIndex);
        setOpen(true);
      }
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setFocusIdx((i) => (i + 1) % options.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setFocusIdx((i) => (i - 1 + options.length) % options.length);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      const target = options[focusIdx];
      if (target) {
        onChange(target.value);
        setOpen(false);
      }
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  }

  const wrapCls = fullWidth ? `${styles.selectWrap} ${styles.selectWrapFull}` : styles.selectWrap;
  const triggerCls = [
    styles.selectTrigger,
    open ? styles.selectTriggerOpen : "",
    fullWidth ? styles.selectTriggerFull : "",
  ]
    .filter(Boolean)
    .join(" ");
  const popoverCls = [
    styles.selectPopover,
    align === "right" ? styles.selectPopoverRight : "",
    fullWidth ? styles.selectPopoverFull : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div ref={wrapRef} className={wrapCls}>
      <button
        id={id}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        className={triggerCls}
        style={maxWidth ? { maxWidth } : undefined}
        onClick={toggleOpen}
        onKeyDown={handleTriggerKeyDown}
      >
        {prefix ? <span className={styles.selectPrefix}>{prefix}</span> : null}
        <span className={styles.selectValue}>{selected?.label ?? ""}</span>
        <span className={open ? `${styles.selectChevron} ${styles.selectChevronOpen}` : styles.selectChevron}>
          <ChevronDownIcon size={14} />
        </span>
      </button>

      {open ? (
        <div id={listboxId} role="listbox" aria-label={ariaLabel} className={popoverCls}>
          {options.map((opt, idx) => {
            const active = opt.value === value;
            const focused = idx === focusIdx;
            const cls = [
              styles.selectOption,
              active ? styles.selectOptionActive : "",
              focused ? styles.selectOptionFocused : "",
            ]
              .filter(Boolean)
              .join(" ");

            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={active}
                className={cls}
                onMouseEnter={() => setFocusIdx(idx)}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
              >
                <span className={styles.selectOptionMain}>
                  <span className={styles.selectOptionLabel}>{opt.label}</span>
                  {opt.description ? (
                    <span className={styles.selectOptionDesc}>{opt.description}</span>
                  ) : null}
                </span>
                {active ? (
                  <span className={styles.selectCheck}>
                    <CheckIcon size={14} />
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
