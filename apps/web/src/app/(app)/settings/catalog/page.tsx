"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Alert } from "@/components/alert";
import { PageHeader } from "@/components/ui";
import { usePermissions } from "@/lib/permissions";
import { apiJson } from "@/lib/auth-client";
import { invalidateProfitabilityTargetCache } from "@/app/(app)/reports/lib/use-profitability-target";
import { RolePageGuard } from "@/components/role-access";
import { ADMIN_ROLES } from "@/lib/role-access";
import css from "../settings.module.css";
import sf from "../settings-form.module.css";
import { SaveBar, SettingsRow, SettingsSection } from "../settings-form";
import { fetchTenantSettings, saveTaxSettings, type TenantSettings } from "../lib/tenant-settings";
import { catalogueChanges, parsePercent, type CatalogueDraft } from "./catalogue-model";

type ProfitabilityTarget = { targetGrossMarginPercent: number | null };

/**
 * Settings › Catalogue (UI1 Phase 5, #205): tax, the margin target and where products are
 * grouped. How VAT is worked out and the controlled badge are facts today, not choices (their
 * settings are stored but nothing reads them yet), so they are shown as such.
 */
export default function CatalogSettingsPage() {
  const { permissionKeys } = usePermissions();
  const canEdit = permissionKeys.includes("tenant.management");

  const [settings, setSettings] = useState<TenantSettings | null>(null);
  const [saved, setSaved] = useState<CatalogueDraft | null>(null);
  const [draft, setDraft] = useState<CatalogueDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetchTenantSettings(),
      apiJson<ProfitabilityTarget>("/tenant/profitability-target").catch(() => ({ targetGrossMarginPercent: null })),
    ])
      .then(([s, target]) => {
        if (cancelled) return;
        const loaded = {
          vatRate: s.vatRatePercent != null ? String(s.vatRatePercent) : "",
          margin: target.targetGrossMarginPercent != null ? String(target.targetGrossMarginPercent) : "",
        };
        setSettings(s);
        setSaved(loaded);
        setDraft(loaded);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "The catalogue settings could not be loaded.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const changes = saved && draft ? catalogueChanges(saved, draft) : [];

  function set(patch: Partial<CatalogueDraft>) {
    setJustSaved(false);
    setDraft((d) => (d ? { ...d, ...patch } : d));
  }

  async function handleSave() {
    if (!draft || !saved || !settings) return;
    const vat = parsePercent(draft.vatRate);
    const margin = parsePercent(draft.margin);
    if (vat === undefined) {
      setError("Enter a VAT rate between 0 and 100, or leave it blank to use the standard rate.");
      return;
    }
    if (margin === undefined) {
      setError("Enter a margin between 0 and 100, or leave it blank for no target.");
      return;
    }
    setError(null);
    setSaving(true);
    try {
      if (changes.includes("VAT rate")) {
        setSettings(
          await saveTaxSettings({
            vatRatePercent: vat,
            vatCalculationMethod: settings.vatCalculationMethod,
            showTaxBreakdownOnDocuments: settings.showTaxBreakdownOnDocuments,
          }),
        );
      }
      if (changes.includes("target margin")) {
        await apiJson<ProfitabilityTarget>("/tenant/profitability-target", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ targetGrossMarginPercent: margin }),
        });
        invalidateProfitabilityTargetCache();
      }
      setSaved(draft);
      setJustSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The catalogue settings could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <RolePageGuard roles={ADMIN_ROLES} permissions={["tenant.management"]}>
      <div className={css.page}>
        <PageHeader title="Catalogue" description="Tax, margins and how products are grouped." />
        <div className={css.panel}>
          {error ? <Alert variant="error">{error}</Alert> : null}
          {justSaved && changes.length === 0 ? <Alert variant="success">Catalogue settings saved.</Alert> : null}

          {!draft ? (
            !error ? <p className={sf.muted}>Loading…</p> : null
          ) : (
            <>
              <SettingsSection title="Tax">
                <SettingsRow
                  label="VAT rate"
                  htmlFor="catalogue-vat"
                  hint="For checkout lines that don't carry their own tax. Blank uses the standard rate."
                >
                  <input
                    id="catalogue-vat"
                    className={`${sf.input} ${sf.amount}`}
                    type="number"
                    min={0}
                    max={100}
                    step={0.1}
                    placeholder="Standard"
                    value={draft.vatRate}
                    onChange={(e) => set({ vatRate: e.target.value })}
                    disabled={!canEdit}
                  />
                  <span className={sf.unit}>%</span>
                </SettingsRow>
                <SettingsRow label="How VAT is worked out" hint="Not a choice yet">
                  <span>Added on top of each line&apos;s total</span>
                </SettingsRow>
              </SettingsSection>

              <SettingsSection title="Margin">
                <SettingsRow
                  label="Target gross margin"
                  htmlFor="catalogue-margin"
                  hint="The goal on Reports › Profitability. Blank hides it."
                >
                  <input
                    id="catalogue-margin"
                    className={`${sf.input} ${sf.amount}`}
                    type="number"
                    min={0}
                    max={100}
                    step={0.1}
                    placeholder="Not set"
                    value={draft.margin}
                    onChange={(e) => set({ margin: e.target.value })}
                    disabled={!canEdit}
                  />
                  <span className={sf.unit}>%</span>
                </SettingsRow>
              </SettingsSection>

              <SettingsSection title="Grouping">
                <SettingsRow label="Categories" hint="Used by Products, the counter and reports">
                  <Link href="/products/manage?section=categories">Manage</Link>
                </SettingsRow>
                <SettingsRow label="Tags" hint="Free labels for finding and filtering products">
                  <Link href="/products/manage?section=tags">Manage</Link>
                </SettingsRow>
              </SettingsSection>

              <SettingsSection title="Lists">
                <SettingsRow label="Controlled medicines" hint="Marked Controlled next to the name in product lists">
                  <span className={sf.toggleWord}>Always on</span>
                </SettingsRow>
              </SettingsSection>

              {canEdit ? (
                <SaveBar changes={changes} saving={saving} onSave={() => void handleSave()} onDiscard={() => setDraft(saved)} />
              ) : null}
            </>
          )}
        </div>
      </div>
    </RolePageGuard>
  );
}
