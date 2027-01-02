"use client";

import { useCallback, useEffect, useId, useRef, type ReactNode } from "react";
import { useBodyScrollLock } from "@/lib/use-body-scroll-lock";
import styles from "./modal.module.css";

export type ModalProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  /** One line under the title. Text, or text with a link in it. */
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
  closeOnBackdrop?: boolean;
  closeOnEsc?: boolean;
  /** When false, blocks backdrop, Esc, and the header close button (e.g. while saving). */
  canDismiss?: boolean;
  /** Raise overlay above another open modal (nested confirms). */
  elevated?: boolean;
  /**
   * `sheet` slides in from the right edge at full height — for reviewing a record next to the
   * list it came from (a product's stock, a document's details) without losing your place.
   * Same focus trap, Esc and scroll lock as the centred dialog.
   */
  variant?: "dialog" | "sheet";
};

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
  closeOnBackdrop = true,
  closeOnEsc = true,
  canDismiss = true,
  elevated = false,
  variant = "dialog",
}: ModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  // Two dialogs can be open at once (a receipt over a sale), so each names itself.
  const titleId = useId();
  const allowDismiss = canDismiss;

  // Prefer capture for elevated (nested) modals so Esc closes the top overlay first.
  useEffect(() => {
    if (!open || !closeOnEsc || !allowDismiss) return;
    function onKey(e: KeyboardEvent) {
      // A dropdown inside has already used this Esc to close its list: leave the dialog open.
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.stopPropagation();
      onClose();
    }
    document.addEventListener("keydown", onKey, { capture: elevated });
    return () => document.removeEventListener("keydown", onKey, { capture: elevated });
  }, [open, onClose, closeOnEsc, allowDismiss, elevated]);

  useBodyScrollLock(open);

  useEffect(() => {
    if (open) {
      requestAnimationFrame(() => {
        // Someone quick is already in one of its boxes, or the box asked for focus itself.
        if (dialogRef.current?.contains(document.activeElement)) return;
        const first = dialogRef.current?.querySelector<HTMLElement>(
          "input:not([type=hidden]),select,textarea,button:not([data-dismiss])",
        );
        // A dialog that opens while it loads has nothing to focus yet: it takes focus itself, so
        // a screen reader announces it and keys stop reaching the page behind.
        (first ?? dialogRef.current)?.focus();
      });
    }
  }, [open]);

  // Capture the previously-focused element before opening, restore it on close so
  // keyboard/screen-reader users don't lose their place in the page behind the dialog. As a
  // cleanup it also covers a dialog its page stops rendering instead of passing `open={false}`.
  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    return () => previouslyFocused?.focus();
  }, [open]);

  // Focus trap: while open, Tab/Shift+Tab cycles between the dialog's first and last
  // focusable descendants instead of letting focus escape into the page behind it.
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Tab") return;
      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable || focusable.length === 0) return;
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      const active = document.activeElement;
      const withinDialog = active instanceof Node && dialogRef.current?.contains(active);
      // Focus is in another dialog, opened over this one: that dialog keeps its own Tab order.
      if (!withinDialog && active?.closest('[aria-modal="true"]')) return;
      if (e.shiftKey) {
        if (active === first || active === dialogRef.current || !withinDialog) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !withinDialog) {
        e.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const handleBackdrop = useCallback(() => {
    if (closeOnBackdrop && allowDismiss) onClose();
  }, [closeOnBackdrop, allowDismiss, onClose]);

  if (!open) return null;

  const sizeCls =
    size === "sm"
      ? styles.sm
      : size === "lg"
        ? styles.lg
        : size === "xl"
          ? styles.xl
          : styles.md;

  return (
    <div
      className={`${styles.overlay}${elevated ? ` ${styles.overlayElevated}` : ""}${
        variant === "sheet" ? ` ${styles.overlaySheet}` : ""
      }`}
      onClick={handleBackdrop}
    >
      <div
        ref={dialogRef}
        className={`${styles.dialog} ${sizeCls}${variant === "sheet" ? ` ${styles.sheet}` : ""}`}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={styles.header}>
          <div>
            <h2 id={titleId} className={styles.title}>{title}</h2>
            {description && <p className={styles.description}>{description}</p>}
          </div>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={onClose}
            data-dismiss
            aria-label="Close"
            disabled={!allowDismiss}
          >
            ×
          </button>
        </div>
        <div className={styles.body}>{children}</div>
        {footer && <div className={styles.footer}>{footer}</div>}
      </div>
    </div>
  );
}

/* ── Convenience buttons ── */

export function ModalFooter({
  children,
  links,
  className,
}: {
  children: ReactNode;
  /** Quiet links at the left of a sheet's footer: where else this record can be opened. */
  links?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`${styles.footerButtons}${links ? ` ${styles.footerWithLinks}` : ""}${className ? ` ${className}` : ""}`}
    >
      {links ? <span className={styles.footerLinks}>{links}</span> : null}
      {children}
    </div>
  );
}

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "danger";
  loading?: boolean;
};

export function ModalButton({ variant = "secondary", loading, children, disabled, className, ...rest }: BtnProps) {
  const cls = [
    styles.btn,
    variant === "primary" ? styles.btnPrimary : variant === "danger" ? styles.btnDanger : styles.btnSecondary,
    loading ? styles.btnLoading : "",
    className ?? "",
  ].filter(Boolean).join(" ");

  // The spinner sits over the label rather than beside it, so the button never changes width,
  // and both only swap after a short delay: a reply that comes back in a blink (a refusal that
  // opens a prompt, say) no longer flashes a spinner and a dimmed button on its way past.
  return (
    <button type="button" className={cls} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {loading && <span className={styles.spinner} aria-hidden />}
      <span className={styles.btnLabel}>{children}</span>
    </button>
  );
}
