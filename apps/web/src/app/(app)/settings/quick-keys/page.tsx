"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { formatAmount, formatDisplayDateTime } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { IconChevronDown, IconChevronUp, IconX } from "@/components/icons";
import { ActionButton, PageHeader, SelectField } from "@/components/ui";
import { ApiError } from "@/lib/api-error";
import { fetchTenantBranches, type TenantBranch } from "@/lib/auth-client";
import { useAuth } from "@/lib/use-auth";
import type { Product } from "../../products/types";
import css from "../settings.module.css";
import qk from "./quick-keys.module.css";
import { quickKeysApi, type QuickKeyView, type QuickKeysView } from "./quick-keys-api";
import { addKey, MAX_QUICK_KEYS, moveKey, problemText, removeKey, sameKeys } from "./quick-keys-model";

const message = (err: unknown, fallback: string) =>
  err instanceof Error && err.message ? err.message : fallback;

/**
 * Settings › Quick keys (UI1 #205, decision 2): up to six products the counters at a branch add
 * with Ctrl + 1–6 on an empty sale. Each key shows the product as the counter will (its unit,
 * the price of the batch sold first, stock here) and says when it can't add it. Managers choose
 * them for their own branch, owners for any; the API enforces both.
 */
export default function QuickKeysSettingsPage() {
  const { branchId } = useAuth();
  return (
    <div className={css.page}>
      <PageHeader
        title="Quick keys"
        description="Up to six products the counters at this branch add with Ctrl + 1–6 when the sale is empty. They work like scanning the product: the same stock and prescription checks apply. Managers choose them for their branch; owners for any branch."
      />
      <div className={css.panel}>
        <BranchPicker />
        {branchId ? <QuickKeys key={branchId} branchId={branchId} /> : null}
      </div>
    </div>
  );
}

/** Quick keys belong to a branch; choosing one here is the same switch as the top bar's. */
function BranchPicker() {
  const { user, branchId, setBranchId } = useAuth();
  const [branches, setBranches] = useState<TenantBranch[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetchTenantBranches().then(
      (list) => !cancelled && setBranches(list),
      () => !cancelled && setBranches([]),
    );
    return () => {
      cancelled = true;
    };
  }, []);
  // An owner may choose for any branch; a manager only where they manage.
  const mine = useMemo(() => {
    if (!branches || !user) return [];
    if (user.branchRoles.some((r) => r.role === "owner")) return branches;
    const ids = new Set(user.branchRoles.filter((r) => r.role === "manager").map((r) => r.branchId));
    return branches.filter((b) => ids.has(b.id));
  }, [branches, user]);
  if (!branchId || mine.length < 2) return null;
  return (
    <div className={qk.branchRow}>
      <SelectField
        label="Branch"
        value={branchId}
        onChange={(id) => setBranchId(id)}
        options={mine.map((b) => ({ value: b.id, label: b.name }))}
        fullWidth={false}
      />
      <span className={qk.muted}>The counters at this branch</span>
    </div>
  );
}

function QuickKeys({ branchId }: { branchId: string }) {
  const [saved, setSaved] = useState<QuickKeysView | null>(null);
  const [draft, setDraft] = useState<string[]>([]);
  const [shown, setShown] = useState<QuickKeyView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    setError(null);
    quickKeysApi.get(branchId).then(
      (view) => {
        setSaved(view);
        setDraft(view.keys.map((k) => k.productId));
        setShown(view.keys);
      },
      (err) => setError(message(err, "Couldn't load the quick keys.")),
    );
  }, [branchId]);
  useEffect(load, [load]);

  const savedIds = useMemo(() => saved?.keys.map((k) => k.productId) ?? [], [saved]);
  const dirty = saved !== null && !sameKeys(draft, savedIds);

  // An unsaved list is described by the server, so each key shows its price and stock as the
  // counter would, before it is saved.
  useEffect(() => {
    if (!saved) return;
    const byId = new Map(shown.map((k) => [k.productId, k]));
    if (draft.every((id) => byId.has(id))) {
      setShown(draft.map((id, i) => ({ ...byId.get(id)!, key: i + 1 })));
      return;
    }
    let cancelled = false;
    quickKeysApi.describe(branchId, draft).then(
      (view) => !cancelled && setShown(view.keys),
      (err) => !cancelled && setError(message(err, "Couldn't check the new product.")),
    );
    return () => {
      cancelled = true;
    };
    // `shown` is read, not watched: it is what this effect sets.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, saved, branchId]);

  async function save() {
    if (!saved) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const view = await quickKeysApi.save(branchId, saved.version, draft);
      setSaved(view);
      setDraft(view.keys.map((k) => k.productId));
      setShown(view.keys);
      setNotice("Saved. The counters pick it up the next time they load their product list.");
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 409
          ? "Someone else changed this branch's quick keys while you were editing. Discard your changes to see theirs, then make yours again."
          : message(err, "Couldn't save the quick keys."),
      );
    } finally {
      setSaving(false);
    }
  }

  function discard() {
    setNotice(null);
    setError(null);
    load();
  }

  if (!saved && !error) return <p className={qk.muted}>Loading quick keys…</p>;

  return (
    <>
      {error && <Alert variant="error">{error}</Alert>}
      {saved && (
        <section className={qk.card} aria-label="Quick keys">
          <div className={qk.head} aria-hidden="true">
            <span>Key</span>
            <span>Product</span>
            <span className={qk.right}>Price</span>
            <span>At this branch</span>
            <span className={qk.right}>Order</span>
          </div>
          <ol className={qk.list}>
            {shown.map((k, i) => (
              <li key={k.productId} className={qk.row}>
                <kbd className={qk.kbd}>Ctrl {i + 1}</kbd>
                <div className={qk.product}>
                  <b>{k.strength && !k.name.includes(k.strength) ? `${k.name} ${k.strength}` : k.name}</b>
                  <small>{k.unit ? `Sold per ${k.unit}` : "Sold per unit"}</small>
                </div>
                <span className={qk.right}>
                  {k.sellingPrice ? `LKR ${formatAmount(Number(k.sellingPrice))}` : <span className={qk.muted}>—</span>}
                </span>
                <span>
                  {k.problem ? (
                    <span className={k.problem === "out_of_stock" ? qk.warn : qk.danger}>
                      {problemText(k.problem)}
                    </span>
                  ) : (
                    `${k.available} in stock`
                  )}
                </span>
                <div className={qk.actions}>
                  <button
                    type="button"
                    className={qk.iconBtn}
                    onClick={() => setDraft((d) => moveKey(d, i, -1))}
                    disabled={i === 0}
                    aria-label={`Move ${k.name} up`}
                  >
                    <IconChevronUp size={14} />
                  </button>
                  <button
                    type="button"
                    className={qk.iconBtn}
                    onClick={() => setDraft((d) => moveKey(d, i, 1))}
                    disabled={i === shown.length - 1}
                    aria-label={`Move ${k.name} down`}
                  >
                    <IconChevronDown size={14} />
                  </button>
                  <button
                    type="button"
                    className={qk.iconBtn}
                    onClick={() => setDraft((d) => removeKey(d, i))}
                    aria-label={`Remove ${k.name}`}
                  >
                    <IconX size={14} />
                  </button>
                </div>
              </li>
            ))}
            {Array.from({ length: MAX_QUICK_KEYS - shown.length }, (_, j) => {
              const n = shown.length + j + 1;
              return j === 0 ? (
                <li key="add" className={qk.addRow}>
                  <kbd className={qk.kbdEmpty}>Ctrl {n}</kbd>
                  <AddProduct branchId={branchId} taken={draft} onAdd={(id) => setDraft((d) => addKey(d, id))} />
                </li>
              ) : (
                <li key={`empty-${n}`} className={qk.emptyRow}>
                  <kbd className={qk.kbdEmpty}>Ctrl {n}</kbd>
                  <span className={qk.muted}>Empty. Pick a product above first; keys fill in order.</span>
                </li>
              );
            })}
          </ol>
        </section>
      )}
      {notice && (
        <p role="status" className={qk.muted}>
          {notice}
        </p>
      )}
      {saved && (
        <div className={qk.footer}>
          <p className={qk.muted}>
            Counters pick up a change the next time they load their product list: when Sell opens, after each sale, or
            with Refresh products.
            {saved.updatedAt ? ` Last saved ${formatDisplayDateTime(saved.updatedAt)}.` : ""}
          </p>
          <ActionButton variant="secondary" onClick={discard} disabled={!dirty || saving}>
            Discard changes
          </ActionButton>
          <ActionButton onClick={() => void save()} disabled={!dirty || saving}>
            {saving ? "Saving…" : "Save quick keys"}
          </ActionButton>
        </div>
      )}
    </>
  );
}

/** Search the pharmacy's products and put one on the next empty key. */
function AddProduct({
  branchId,
  taken,
  onAdd,
}: {
  branchId: string;
  taken: string[];
  onAdd: (productId: string) => void;
}) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Product[]>([]);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setFound([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      quickKeysApi.search(branchId, term).then(
        (list) => !cancelled && setFound(list.items),
        () => !cancelled && setFound([]),
      );
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [q, branchId]);
  const choices = found.filter((p) => !taken.includes(p.id));
  return (
    <div className={qk.add}>
      <label htmlFor="quick-key-add" className={qk.addLabel}>
        Add a product
      </label>
      <input
        id="quick-key-add"
        className={qk.input}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Type a product name, SKU or barcode"
        autoComplete="off"
      />
      {choices.length > 0 && (
        <ul className={qk.results} aria-label="Matching products">
          {choices.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className={qk.result}
                onClick={() => {
                  onAdd(p.id);
                  setQ("");
                }}
              >
                <span className={qk.resultName}>
                  {p.name}
                  {(p.requiresPrescription || p.isControlled) && <span className={qk.rx}>Rx</span>}
                </span>
                {typeof p.qtyOnHand === "number" &&
                  (p.qtyOnHand > 0 ? (
                    <span className={qk.muted}>{p.qtyOnHand} in stock</span>
                  ) : (
                    <span className={qk.warn}>Out of stock</span>
                  ))}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
