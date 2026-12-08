"use client";

import { useEffect, useState } from "react";
import { Alert } from "@/components/alert";
import { PageHeader } from "@/components/ui";
import { usePermissions } from "@/lib/permissions";
import css from "../settings.module.css";
import sf from "../settings-form.module.css";
import { SaveBar, SettingsNotice, SettingsRow, SettingsSection } from "../settings-form";
import {
  fetchTenantSettings,
  saveInventorySettings,
  savePurchasingSettings,
  type TenantSettings,
} from "../lib/tenant-settings";
import { STOCK_RULE_FIELDS, stockRuleChanges, type StockRuleKey } from "./stock-rules-model";

/**
 * Settings › Stock rules (UI1 Phase 5, #205; was Operations). The four numbers here change how
 * stock is warned about and received. The rest of the board (picking order, order numbers,
 * payment terms, count method, return window) is shown as what happens today: those settings
 * are stored but nothing reads them yet, so offering them as choices would mislead.
 */
export default function OperationsSettingsPage() {
  const { permissionKeys } = usePermissions();
  const canEdit = permissionKeys.includes("tenant.management");

  const [saved, setSaved] = useState<TenantSettings | null>(null);
  const [draft, setDraft] = useState<TenantSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchTenantSettings().then(
      (s) => {
        if (cancelled) return;
        setSaved(s);
        setDraft(s);
      },
      (e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "The stock rules could not be loaded.");
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const changes = saved && draft ? stockRuleChanges(saved, draft) : [];

  function setNumber(key: StockRuleKey, text: string) {
    setJustSaved(false);
    setDraft((d) => (d ? { ...d, [key]: text === "" ? 0 : Number(text) } : d));
  }

  async function handleSave() {
    if (!saved || !draft) return;
    if (STOCK_RULE_FIELDS.some((f) => !Number.isFinite(draft[f.key]) || draft[f.key] < 0)) {
      setError("Each number must be zero or more.");
      return;
    }
    setError(null);
    setSaving(true);
    try {
      let updated = saved;
      const changed = (key: StockRuleKey) => saved[key] !== draft[key];
      if (changed("expiryWarningDays") || changed("lowStockThresholdUnits")) {
        updated = await saveInventorySettings({
          expiryWarningDays: draft.expiryWarningDays,
          lowStockThresholdUnits: draft.lowStockThresholdUnits,
        });
      }
      if (changed("goodsReceiptOverTolerancePercent") || changed("purchasePriceVarianceTolerancePercent")) {
        updated = await savePurchasingSettings({
          goodsReceiptOverTolerancePercent: draft.goodsReceiptOverTolerancePercent,
          purchasePriceVarianceTolerancePercent: draft.purchasePriceVarianceTolerancePercent,
        });
      }
      setSaved(updated);
      setDraft(updated);
      setJustSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The stock rules could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  function number(key: StockRuleKey, id: string, unit: string) {
    if (!draft) return null;
    return (
      <>
        <input
          id={id}
          className={`${sf.input} ${sf.amount}`}
          style={{ width: 100 }}
          type="number"
          min={0}
          value={draft[key]}
          onChange={(e) => setNumber(key, e.target.value)}
          disabled={!canEdit}
        />
        <span className={sf.unit}>{unit}</span>
      </>
    );
  }

  return (
    <div className={css.page}>
      <PageHeader title="Stock rules" description="How stock is picked, warned about and received." />
      <div className={css.panel}>
        {error ? <Alert variant="error">{error}</Alert> : null}
        {justSaved && changes.length === 0 ? <Alert variant="success">Stock rules saved.</Alert> : null}

        {!draft ? (
          !error ? <p className={sf.muted}>Loading…</p> : null
        ) : (
          <>
            <SettingsNotice>
              Always on, for safety: expired batches and stock below zero can never be sold.
            </SettingsNotice>

            <SettingsSection title="Selling order">
              <SettingsRow label="Which batch sells first" hint="Not a choice yet">
                <span>Nearest expiry first</span>
              </SettingsRow>
            </SettingsSection>

            <SettingsSection title="Warnings">
              <SettingsRow label="Expiry warning" htmlFor="rules-expiry" hint="Batches this close to expiry are flagged">
                {number("expiryWarningDays", "rules-expiry", "days ahead")}
              </SettingsRow>
              <SettingsRow
                label="Low stock, when a product has no reorder point"
                htmlFor="rules-low"
                hint="A product's own reorder point wins when it has one"
              >
                {number("lowStockThresholdUnits", "rules-low", "units")}
              </SettingsRow>
            </SettingsSection>

            <SettingsSection title="Receiving">
              <SettingsRow label="Batch and expiry on every line" hint="Not required yet; the receiver may leave expiry blank">
                <span className={sf.toggleWord}>Off</span>
              </SettingsRow>
              <SettingsRow label="Accept extra units up to" htmlFor="rules-over" hint="Beyond it, someone who can approve purchases agrees">
                {number("goodsReceiptOverTolerancePercent", "rules-over", "% over the order")}
              </SettingsRow>
              <SettingsRow label="Accept a higher price up to" htmlFor="rules-price" hint="Beyond it, someone who can approve purchases agrees. A lower price never needs approval.">
                {number("purchasePriceVarianceTolerancePercent", "rules-price", "% over the order")}
              </SettingsRow>
            </SettingsSection>

            <SettingsSection title="Orders, counts and returns" description="What happens today; not choices yet.">
              <SettingsRow label="Order numbers">
                <span>The standard format</span>
              </SettingsRow>
              <SettingsRow label="Supplier payment terms">
                <span>Each supplier&apos;s own, 30 days if none</span>
              </SettingsRow>
              <SettingsRow label="Stocktake counts">
                <span>Chosen for each stocktake</span>
              </SettingsRow>
              <SettingsRow label="Customer returns">
                <span>Accepted whatever the sale&apos;s age</span>
              </SettingsRow>
            </SettingsSection>

            {canEdit ? (
              <SaveBar changes={changes} saving={saving} onSave={() => void handleSave()} onDiscard={() => setDraft(saved)} />
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
