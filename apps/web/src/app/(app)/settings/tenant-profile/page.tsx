"use client";

import { useEffect, useMemo, useState } from "react";
import { formatDisplayDate } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { ImageUpload, PageHeader } from "@/components/ui";
import { usePermissions } from "@/lib/permissions";
import css from "../settings.module.css";
import sf from "../settings-form.module.css";
import { SaveBar, SettingsNotice, SettingsRow, SettingsSection } from "../settings-form";
import { fetchTenantProfile, saveTenantProfile } from "./api";
import { MONTHS, PROFILE_FIELDS, profileChanges, toUpdate } from "./profile-fields";

const REQUIRED_TEXT = new Set<string>(["displayName", "legalName"]);
import type { TenantProfile } from "./types";

/**
 * Settings › Pharmacy profile (UI1 Phase 5, #205). Everyone: shown on receipts, invoices and
 * purchase orders. Grouped by what each part is for; currency, date order and time zone are
 * facts for a Sri Lankan pharmacy, so they are shown, not offered as choices.
 */
export default function TenantProfilePage() {
  const { permissionKeys } = usePermissions();
  const canEdit = permissionKeys.includes("tenant.profile_manage");

  const [draft, setDraft] = useState<TenantProfile | null>(null);
  const [saved, setSaved] = useState<TenantProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchTenantProfile()
      .then((p) => {
        if (cancelled) return;
        setDraft(p);
        setSaved(p);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "The pharmacy profile could not be loaded.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const changes = useMemo(() => (saved && draft ? profileChanges(saved, draft) : []), [saved, draft]);

  function set<K extends keyof TenantProfile>(key: K, value: TenantProfile[K]) {
    setJustSaved(false);
    setDraft((p) => (p ? { ...p, [key]: value } : p));
  }

  async function handleSave() {
    if (!draft) return;
    if (!draft.displayName.trim() || !draft.legalName.trim()) {
      setError("The pharmacy needs a name customers see and a legal name.");
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const updated = await saveTenantProfile(toUpdate(draft));
      setDraft(updated);
      setSaved(updated);
      setJustSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The pharmacy profile could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  // displayName and legalName are non-nullable: keep "" so Save can explain what is missing.
  function text(key: (typeof PROFILE_FIELDS)[number]["key"], id: string, opts: { mono?: boolean; type?: string } = {}) {
    if (!draft) return null;
    return (
      <input
        id={id}
        className={sf.input}
        style={opts.mono ? { fontFamily: "var(--pc-font-mono)" } : undefined}
        type={opts.type ?? "text"}
        value={(draft[key] as string | null) ?? ""}
        onChange={(e) => set(key, (REQUIRED_TEXT.has(key) ? e.target.value : e.target.value || null) as never)}
        disabled={!canEdit}
      />
    );
  }

  return (
    <div className={css.page}>
      <PageHeader
        title="Pharmacy profile"
        description="Everyone. Shown on receipts, invoices and purchase orders, and on the counter sign-in screen."
      />
      <div className={css.panel}>
        {error ? <Alert variant="error">{error}</Alert> : null}
        {justSaved && changes.length === 0 ? <Alert variant="success">Pharmacy profile saved.</Alert> : null}

        {loading || !draft || !saved ? (
          <p className={sf.muted}>Loading…</p>
        ) : (
          <>
            {!canEdit ? <SettingsNotice>Only the owner can change the pharmacy profile.</SettingsNotice> : null}

            <SettingsSection title="Name and logo">
              <SettingsRow label="Logo" hint="Printed at the top of receipts and invoices. JPEG, PNG or WebP, up to 2 MB.">
                <ImageUpload
                  value={draft.logoUrl}
                  folder="tenant-logos"
                  onChange={(url) => set("logoUrl", url)}
                  disabled={!canEdit}
                />
              </SettingsRow>
              <SettingsRow label="Name customers see" htmlFor="tp-display">
                {text("displayName", "tp-display")}
              </SettingsRow>
              <SettingsRow label="Legal name" htmlFor="tp-legal" hint="On invoices and purchase orders">
                {text("legalName", "tp-legal")}
              </SettingsRow>
            </SettingsSection>

            <SettingsSection title="Registration">
              <SettingsRow label="Business registration" htmlFor="tp-br">
                {text("businessRegistrationNo", "tp-br", { mono: true })}
              </SettingsRow>
              <SettingsRow label="Tax number (TIN)" htmlFor="tp-tin">
                {text("taxIdentificationNo", "tp-tin", { mono: true })}
              </SettingsRow>
              <SettingsRow label="VAT registration" htmlFor="tp-vat">
                {text("vatRegistrationNo", "tp-vat", { mono: true })}
              </SettingsRow>
              <SettingsRow label="Pharmacy code" hint="Set when the pharmacy was created; it cannot change.">
                <span style={{ fontFamily: "var(--pc-font-mono)" }}>{draft.code}</span>
              </SettingsRow>
            </SettingsSection>

            <SettingsSection title="Head office contact">
              <SettingsRow label="Address" htmlFor="tp-addr1">
                {text("addressLine1", "tp-addr1")}
              </SettingsRow>
              <SettingsRow label="Address, second line" htmlFor="tp-addr2">
                {text("addressLine2", "tp-addr2")}
              </SettingsRow>
              <SettingsRow label="City" htmlFor="tp-city">
                {text("city", "tp-city")}
              </SettingsRow>
              <SettingsRow label="Postal code" htmlFor="tp-postal">
                {text("postalCode", "tp-postal")}
              </SettingsRow>
              <SettingsRow label="Phone" htmlFor="tp-phone">
                {text("phone", "tp-phone", { type: "tel" })}
              </SettingsRow>
              <SettingsRow label="Email" htmlFor="tp-email">
                {text("email", "tp-email", { type: "email" })}
              </SettingsRow>
            </SettingsSection>

            <SettingsSection title="Money and dates" description="Fixed for a pharmacy in Sri Lanka; only the financial year can change.">
              <SettingsRow label="Currency">
                <span>Sri Lankan rupee · LKR on the web, Rs at the counter</span>
              </SettingsRow>
              <SettingsRow label="Dates">
                <span>Day, month, year · {formatDisplayDate(new Date())}</span>
              </SettingsRow>
              <SettingsRow label="Time zone">
                <span>{draft.timezone}</span>
              </SettingsRow>
              <SettingsRow label="Financial year starts" htmlFor="tp-fy">
                <select
                  id="tp-fy"
                  className={sf.input}
                  style={{ width: 180 }}
                  value={String(draft.fiscalYearStartMonth)}
                  onChange={(e) => set("fiscalYearStartMonth", Number(e.target.value))}
                  disabled={!canEdit}
                >
                  {MONTHS.map((m, i) => (
                    <option key={m} value={String(i + 1)}>
                      1 {m}
                    </option>
                  ))}
                </select>
              </SettingsRow>
            </SettingsSection>

            {canEdit ? (
              <SaveBar changes={changes} saving={saving} onSave={handleSave} onDiscard={() => setDraft(saved)} />
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
