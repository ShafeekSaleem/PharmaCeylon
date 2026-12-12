"use client";

import { useEffect, useMemo, useState } from "react";
import { Alert } from "@/components/alert";
import sf from "../settings-form.module.css";
import { SaveBar, SettingsRow, SettingsSection, SettingsToggle } from "../settings-form";
import { savePosSettings, saveReceiptSettings, type TenantSettings } from "../lib/tenant-settings";
import { useTenantSettings } from "../lib/use-tenant-settings";
import { fetchTenantProfile } from "../tenant-profile/api";
import type { TenantProfile } from "../tenant-profile/types";
import { PAPER_SIZES, receiptChanges, toReceiptUpdate } from "./receipt-model";
import { ReceiptPreview } from "./receipt-preview";
import rc from "./receipts.module.css";

type Toggle = "receiptShowLogo" | "receiptShowStaffName" | "receiptShowVatBreakdown" | "receiptShowLoyaltyPoints";

const SHOWN: { key: Toggle; label: string; hint: string }[] = [
  { key: "receiptShowLogo", label: "Logo", hint: "The pharmacy logo from Pharmacy profile" },
  { key: "receiptShowStaffName", label: "Cashier name", hint: "Who rang up the sale" },
  { key: "receiptShowVatBreakdown", label: "VAT line", hint: "The VAT included in the total" },
  {
    key: "receiptShowLoyaltyPoints",
    label: "Loyalty points",
    hint: "For members: tier, points used and earned, and the new balance. Offline receipts say points come at sync.",
  },
];

/** What the printed receipt says and how it prints, beside a preview that follows the form. */
export function ReceiptCard() {
  const { settings, setSettings, error: loadError, canEdit } = useTenantSettings();
  const [draft, setDraft] = useState<TenantSettings | null>(null);
  const [profile, setProfile] = useState<TenantProfile | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  useEffect(() => setDraft(settings), [settings]);
  useEffect(() => {
    // The preview's name and address; it still draws without them.
    fetchTenantProfile().then(setProfile, () => setProfile(null));
  }, []);

  const changes = useMemo(() => (settings && draft ? receiptChanges(settings, draft) : []), [settings, draft]);

  function update(patch: Partial<TenantSettings>) {
    setJustSaved(false);
    setDraft((d) => (d ? { ...d, ...patch } : d));
  }

  async function handleSave() {
    if (!draft || !settings) return;
    setError(null);
    setSaving(true);
    try {
      let updated = await saveReceiptSettings(toReceiptUpdate(draft));
      // Keep what was saved even if the auto-print save below fails, so the Save bar only names what is left.
      setSettings(updated);
      // Auto-print is stored with the counter settings, so it goes there, and only when changed.
      if (draft.posAutoPrintReceipt !== settings.posAutoPrintReceipt) {
        updated = await savePosSettings({ posAutoPrintReceipt: draft.posAutoPrintReceipt });
      }
      setSettings(updated);
      setJustSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The receipt settings could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  if (loadError) return <Alert variant="error">{loadError}</Alert>;
  if (!draft) return <p className={sf.muted}>Loading…</p>;

  return (
    <>
      {error ? <Alert variant="error">{error}</Alert> : null}
      {justSaved && changes.length === 0 ? <Alert variant="success">Receipt settings saved.</Alert> : null}
      <div className={rc.layout}>
        <div className={rc.settings}>
          <SettingsSection title="What it says">
            <SettingsRow label="Top line" htmlFor="receipt-top" hint="Under the pharmacy name and address">
              <input
                id="receipt-top"
                className={sf.input}
                value={draft.receiptHeaderText ?? ""}
                onChange={(e) => update({ receiptHeaderText: e.target.value })}
                disabled={!canEdit}
              />
            </SettingsRow>
            <SettingsRow label="Bottom line" htmlFor="receipt-bottom" hint="A thank-you, or your returns rule">
              <input
                id="receipt-bottom"
                className={sf.input}
                value={draft.receiptFooterText ?? ""}
                onChange={(e) => update({ receiptFooterText: e.target.value })}
                disabled={!canEdit}
              />
            </SettingsRow>
            {SHOWN.map((row) => (
              <SettingsRow key={row.key} label={row.label} hint={row.hint}>
                <SettingsToggle
                  checked={draft[row.key]}
                  onChange={(on) => update({ [row.key]: on } as Partial<TenantSettings>)}
                  label={`Show ${row.label.toLowerCase()}`}
                  disabled={!canEdit}
                />
              </SettingsRow>
            ))}
          </SettingsSection>

          <SettingsSection title="Printing">
            <SettingsRow label="Paper" htmlFor="receipt-paper">
              <select
                id="receipt-paper"
                className={sf.input}
                style={{ width: 160 }}
                value={draft.receiptPaperSize}
                onChange={(e) => update({ receiptPaperSize: e.target.value })}
                disabled={!canEdit}
              >
                {PAPER_SIZES.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </SettingsRow>
            <SettingsRow
              label="Print after every sale"
              hint={draft.posAutoPrintReceipt ? "Prints as soon as the sale is paid" : "Off: the cashier presses Print"}
            >
              <SettingsToggle
                checked={draft.posAutoPrintReceipt}
                onChange={(on) => update({ posAutoPrintReceipt: on })}
                label="Print after every sale"
                disabled={!canEdit}
              />
            </SettingsRow>
          </SettingsSection>

          {canEdit ? (
            <SaveBar changes={changes} saving={saving} onSave={handleSave} onDiscard={() => setDraft(settings)} />
          ) : null}
        </div>
        <ReceiptPreview settings={draft} profile={profile} />
      </div>
    </>
  );
}
