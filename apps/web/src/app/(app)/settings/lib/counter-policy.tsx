"use client";

import { useEffect, useState, type ReactNode } from "react";
import { validateCounterPolicy, type CounterPolicyView } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { ActionButton } from "@/components/ui";
import { apiJson } from "@/lib/auth-client";
import { useAuth } from "@/lib/use-auth";
import css from "../settings.module.css";

/** One branch's counter policy document, read-only (the settings home's card values). */
export function fetchCounterPolicy(branchId: string): Promise<CounterPolicyView> {
  return apiJson<CounterPolicyView>(`/tenant/branches/${branchId}/counter-policy`);
}

export type CounterPolicyEditor = {
  view: CounterPolicyView;
  disabled: boolean;
  edit: (policy: CounterPolicyView["policy"]) => void;
};

type SectionProps = {
  /** Card title; the branch name is appended once loaded. */
  title: string;
  saveLabel: string;
  description?: ReactNode;
  /** Checks the page can word better than the shared validator, e.g. naming a register. */
  validate?: (view: CounterPolicyView) => string | null;
  /** Lets a sibling card on the same page reload what depends on this document. */
  onSaved?: (view: CounterPolicyView) => void;
  children: (editor: CounterPolicyEditor) => ReactNode;
};

/**
 * One branch's counter policy document, edited from several settings pages (counters, payments,
 * offline). Each page saves the whole document with the version it loaded, so two pages edited
 * at once can't overwrite each other: the second save is refused and asks for a reload.
 */
export function CounterPolicySection(props: SectionProps) {
  const { branchId } = useAuth();
  // The key discards an unsaved draft on branch switches. The editor also cancels old reads
  // so a slow response cannot install branch A's policy in branch B's form.
  return branchId ? (
    <BranchPolicyEditor key={branchId} branchId={branchId} {...props} />
  ) : (
    <p>Choose a branch to manage its counter settings.</p>
  );
}

/**
 * One branch's counter policy document, loaded and saved with the version it was read at. For
 * pages that lay the policy out themselves; `CounterPolicySection` wraps it in a card.
 * `saved` is the document as last loaded or saved, so a page can say what changed.
 */
export function useCounterPolicy(
  branchId: string | null,
  { validate, onSaved }: Pick<SectionProps, "validate" | "onSaved"> = {},
) {
  const [view, setView] = useState<CounterPolicyView | null>(null);
  const [saved, setSavedView] = useState<CounterPolicyView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const endpoint = branchId ? `/tenant/branches/${branchId}/counter-policy` : null;

  useEffect(() => {
    if (!endpoint) return;
    let cancelled = false;
    setView(null);
    setSavedView(null);
    apiJson<CounterPolicyView>(endpoint).then(
      (result) => {
        if (cancelled) return;
        setView(result);
        setSavedView(result);
      },
      (err) => {
        if (!cancelled)
          setError(err instanceof Error ? err.message : "Couldn't load counter settings.");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [endpoint]);

  function edit(policy: CounterPolicyView["policy"]) {
    setView((current) => current && { ...current, policy });
    setJustSaved(false);
  }

  function discard() {
    setView(saved);
    setError(null);
  }

  /** Resolves true when saved; false when refused, with `error` set. */
  async function save(): Promise<boolean> {
    if (!view || !endpoint) return false;
    const problem = validate?.(view);
    if (problem) {
      setError(problem);
      setJustSaved(false);
      return false;
    }
    const parsed = validateCounterPolicy(view.policy);
    if (!parsed.ok) {
      setError(parsed.message);
      return false;
    }
    setSaving(true);
    setError(null);
    setJustSaved(false);
    try {
      const result = await apiJson<CounterPolicyView>(endpoint, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedVersion: view.version, policy: parsed.value }),
      });
      setView(result);
      setSavedView(result);
      setJustSaved(true);
      onSaved?.(result);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save counter settings.");
      return false;
    } finally {
      setSaving(false);
    }
  }

  return { view, saved, error, saving, justSaved, edit, save, discard };
}

function BranchPolicyEditor({
  branchId,
  title,
  saveLabel,
  description,
  validate,
  onSaved,
  children,
}: SectionProps & { branchId: string }) {
  const { view, error, saving, justSaved: saved, edit, save } = useCounterPolicy(branchId, {
    validate,
    onSaved,
  });

  return (
    <section className={css.card} aria-label={title}>
      <h2 className={css.cardTitle}>
        {title}
        {view ? ` — ${view.branchName}` : ""}
      </h2>
      {description}
      {error ? <Alert variant="error">{error}</Alert> : null}
      {saved ? <p role="status">Saved.</p> : null}
      {view ? (
        <>
          {children({ view, disabled: !view.canEdit || saving, edit })}
          {view.canEdit ? (
            <div className={css.saveRow}>
              <ActionButton onClick={save} disabled={saving}>
                {saving ? "Saving…" : saveLabel}
              </ActionButton>
            </div>
          ) : null}
        </>
      ) : !error ? (
        <p>Loading counter settings…</p>
      ) : null}
    </section>
  );
}

/** D-W7 wording for every setting that feeds an offline grant or stock snapshot. */
export function SyncNote({ children }: { children?: ReactNode }) {
  return (
    <p className={css.rowHint}>
      Applies to counters after their next sync.{children ? <> {children}</> : null}
    </p>
  );
}
