"use client";

import type { ReactNode } from "react";
import { ActionButton, ToggleSwitch } from "@/components/ui";
import sf from "./settings-form.module.css";

/**
 * The settings page pattern from the UI1 Phase 5 mockups (#205): titled sections of one-line
 * rows (label and help on the left, the control on the right), one Save for the whole page
 * that names what changed, and fixed rules written as sentences rather than disabled controls.
 */

export function SettingsSection({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className={sf.section}>
      <div className={sf.sectionHead}>
        <div className={sf.sectionTitles}>
          <h2 className={sf.sectionTitle}>{title}</h2>
          {description ? <p className={sf.sectionDesc}>{description}</p> : null}
        </div>
        {action ? <div className={sf.sectionAction}>{action}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function SettingsRow({
  label,
  htmlFor,
  hint,
  warning,
  children,
}: {
  label: ReactNode;
  /** Id of the control, so the label names it. Leave out for read-only rows. */
  htmlFor?: string;
  hint?: ReactNode;
  /** A value that matters and is missing, with its consequence. Shown amber. */
  warning?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={sf.row}>
      <div className={sf.rowText}>
        {htmlFor ? (
          <label className={sf.rowLabel} htmlFor={htmlFor}>
            {label}
          </label>
        ) : (
          <div className={sf.rowLabel}>{label}</div>
        )}
        {hint ? <div className={sf.rowHint}>{hint}</div> : null}
        {warning ? <div className={sf.rowWarning}>{warning}</div> : null}
      </div>
      <div className={sf.rowControl}>{children}</div>
    </div>
  );
}

export function SettingsNotice({ tone = "plain", children }: { tone?: "plain" | "warn"; children: ReactNode }) {
  return (
    <div className={tone === "warn" ? `${sf.notice} ${sf.noticeWarn}` : sf.notice} role={tone === "warn" ? "status" : undefined}>
      {children}
    </div>
  );
}

/** "1 unsaved change: last name" / "2 unsaved changes: last name, phone". */
export function describeChanges(changes: string[]): string {
  if (changes.length === 0) return "";
  const n = changes.length;
  return `${n} unsaved change${n === 1 ? "" : "s"}: ${changes.join(", ")}`;
}

/**
 * One Save for the page. With nothing changed it is a disabled button; once something changes
 * it becomes a bar that says what changed, with Discard beside Save.
 */
export function SaveBar({
  changes,
  saving,
  onSave,
  onDiscard,
}: {
  changes: string[];
  saving: boolean;
  onSave: () => void;
  onDiscard: () => void;
}) {
  if (changes.length === 0 && !saving) {
    return (
      <div className={sf.saveIdle}>
        <ActionButton disabled>Save changes</ActionButton>
      </div>
    );
  }
  return (
    <div className={sf.saveBar} role="region" aria-label="Unsaved changes">
      <span className={sf.saveText}>{saving ? "Saving…" : describeChanges(changes)}</span>
      <ActionButton variant="secondary" onClick={onDiscard} disabled={saving}>
        Discard
      </ActionButton>
      <ActionButton onClick={onSave} disabled={saving}>
        {saving ? "Saving…" : "Save changes"}
      </ActionButton>
    </div>
  );
}

/** A switch that also says On or Off in words, so its state never rests on colour. */
export function SettingsToggle({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <span className={sf.toggle}>
      <ToggleSwitch checked={checked} onChange={onChange} label={label} disabled={disabled} />
      <span className={sf.toggleWord} aria-hidden="true">
        {checked ? "On" : "Off"}
      </span>
    </span>
  );
}
