"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { IconFilter, IconTrash } from "@/components/icons";
import css from "./filter-popover.module.css";

type FilterPopoverProps = {
  /** Whether any filter inside the panel is currently applied — highlights the trigger
   *  and shows the small active-dot badge. */
  active: boolean;
  triggerLabel?: string;
  panelTitle?: string;
  panelAriaLabel: string;
  /** Keeps the trigger in its place, greyed out, while the list on show can't be filtered. */
  disabled?: boolean;
  /** Says why it is disabled. */
  hint?: string;
  /**
   * The rows. A panel with its own Apply button takes `close`, to close the panel once the
   * filters are applied; focus goes back to the trigger.
   */
  children: ReactNode | ((close: () => void) => ReactNode);
};

/** Space kept between the open panel and the edge of the window. */
const EDGE_GAP = 16;

/**
 * "Filter" trigger button + click-outside popover panel — the shell used by the Products
 * and Inventory filter panels (and any future one). Compose it with `FilterRow` for each
 * individual filter control inside.
 */
export function FilterPopover({
  active,
  triggerLabel = "Filter",
  panelTitle = "Filter",
  panelAriaLabel,
  disabled = false,
  hint,
  children,
}: FilterPopoverProps) {
  const [open, setOpen] = useState(false);
  const [panelLeft, setPanelLeft] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  function close() {
    setOpen(false);
    triggerRef.current?.focus();
  }

  // The panel lines up with its button until that would run off the right of the window; then it
  // slides left just far enough to fit, and never past the left edge.
  useLayoutEffect(() => {
    if (!open) return;
    function place() {
      const wrap = wrapRef.current;
      const panel = panelRef.current;
      if (!wrap || !panel) return;
      const windowWidth = document.documentElement.clientWidth || window.innerWidth;
      const start = wrap.getBoundingClientRect().left;
      const overflow = start + panel.offsetWidth + EDGE_GAP - windowWidth;
      setPanelLeft(overflow > 0 ? Math.max(-overflow, Math.min(0, EDGE_GAP - start)) : 0);
    }
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open]);

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      const target = e.target as Node;
      if (wrapRef.current && !wrapRef.current.contains(target)) {
        setOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className={css.wrap} ref={wrapRef}>
      <button
        ref={triggerRef}
        type="button"
        className={`${css.filterBtn} ${active ? css.filterBtnActive : ""}`}
        onClick={() => setOpen((o) => !o)}
        disabled={disabled}
        title={hint}
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        <IconFilter size={15} />
        {triggerLabel}
        <span
          className={`${css.filterBadge} ${active ? css.filterBadgeVisible : ""}`}
          aria-hidden
        />
      </button>

      {open && (
        <div
          ref={panelRef}
          className={css.panel}
          style={{ left: panelLeft }}
          role="dialog"
          aria-label={panelAriaLabel}
        >
          <h3 className={css.panelTitle}>{panelTitle}</h3>
          {typeof children === "function" ? children(close) : children}
        </div>
      )}
    </div>
  );
}

export function FilterRow({
  label,
  hasSelection,
  onClear,
  children,
}: {
  label: string;
  hasSelection: boolean;
  onClear: () => void;
  children: ReactNode;
}) {
  return (
    <div className={css.row}>
      <span className={css.rowLabel}>{label}</span>
      <div className={css.rowControl}>{children}</div>
      <button
        type="button"
        className={`${css.rowClear} ${hasSelection ? css.rowClearActive : ""}`}
        onClick={onClear}
        disabled={!hasSelection}
        aria-label={`Clear ${label} filter`}
        data-tooltip={`Clear ${label} filter`}
      >
        <IconTrash size={15} />
      </button>
    </div>
  );
}
