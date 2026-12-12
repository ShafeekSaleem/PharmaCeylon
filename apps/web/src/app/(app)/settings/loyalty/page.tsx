"use client";

import { useEffect, useMemo, useState } from "react";
import type { LoyaltySettings } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { ActionButton, PageHeader } from "@/components/ui";
import { usePermissions } from "@/lib/permissions";
import { loyaltyApi } from "../../customers/loyalty/loyalty-api";
import css from "../settings.module.css";
import sf from "../settings-form.module.css";
import { SaveBar, SettingsNotice, SettingsRow, SettingsSection, SettingsToggle } from "../settings-form";
import {
  MAX_TIERS,
  draftFrom,
  earnRateLine,
  loyaltyChanges,
  newTier,
  toLoyaltyInput,
  type LoyaltyDraft,
  type TierDraft,
} from "./loyalty-model";
import lc from "./loyalty-settings.module.css";

type Flag = "earnRetail" | "earnOtc" | "earnPrescriptionOnly" | "earnControlled";

const EARNS: { key: Flag; label: string; hint: string }[] = [
  { key: "earnRetail", label: "Retail items", hint: "Cosmetics, baby care, supplements and the like" },
  { key: "earnOtc", label: "Pharmacy medicines", hint: "Medicines sold without a prescription" },
  { key: "earnPrescriptionOnly", label: "Prescription medicines", hint: "Off by default, because rewards on these can read as an inducement" },
  { key: "earnControlled", label: "Controlled medicines", hint: "Off by default, for the same reason" },
];

/**
 * C1 #397: Settings › Customer loyalty. Owners and managers set how points are earned and used,
 * the SMS code customers give to spend them, and the tiers with their perks. The programme is
 * off until someone switches it on here.
 */
export default function LoyaltySettingsPage() {
  const { permissionKeys } = usePermissions();
  const canEdit = permissionKeys.includes("loyalty.configure");
  const [settings, setSettings] = useState<LoyaltySettings | null>(null);
  const [saved, setSaved] = useState<LoyaltyDraft | null>(null);
  const [draft, setDraft] = useState<LoyaltyDraft | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  function take(s: LoyaltySettings) {
    const d = draftFrom(s);
    setSettings(s);
    setSaved(d);
    setDraft(d);
  }

  useEffect(() => {
    loyaltyApi
      .settings()
      .then(take)
      .catch((e: unknown) => setLoadError(e instanceof Error ? e.message : "Couldn't load the loyalty settings."));
  }, []);

  const changes = useMemo(() => (saved && draft ? loyaltyChanges(saved, draft) : []), [saved, draft]);

  function update(patch: Partial<LoyaltyDraft>) {
    setJustSaved(false);
    setDraft((d) => (d ? { ...d, ...patch } : d));
  }

  function updateTier(index: number, patch: Partial<TierDraft>) {
    setJustSaved(false);
    setDraft((d) => (d ? { ...d, tiers: d.tiers.map((t, i) => (i === index ? { ...t, ...patch } : t)) } : d));
  }

  async function handleSave() {
    if (!draft) return;
    const checked = toLoyaltyInput(draft);
    if ("problem" in checked) {
      setError(checked.problem);
      return;
    }
    setError(null);
    setSaving(true);
    try {
      take(await loyaltyApi.saveSettings(checked.input));
      setJustSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The loyalty settings could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  const field = (key: keyof LoyaltyDraft, id: string, unit?: string, width = 110) => (
    <span className={lc.field}>
      <input
        id={id}
        className={`${sf.input} ${sf.amount}`}
        style={{ width }}
        inputMode="decimal"
        value={draft ? String(draft[key]) : ""}
        onChange={(e) => update({ [key]: e.target.value } as Partial<LoyaltyDraft>)}
        disabled={!canEdit}
      />
      {unit ? <span className={sf.unit}>{unit}</span> : null}
    </span>
  );

  return (
    <div className={css.page}>
      <PageHeader
        title="Customer loyalty"
        description="Points on what members buy, tiers that reward regular customers, and a code by SMS before points are spent."
      />
      <div className={css.panel}>
        {loadError ? <Alert variant="error">{loadError}</Alert> : null}
        {!draft && !loadError ? <p className={sf.muted}>Loading…</p> : null}
        {draft && settings ? (
          <>
            {!canEdit ? <SettingsNotice>Only owners and managers can change customer loyalty.</SettingsNotice> : null}
            {error ? <Alert variant="error">{error}</Alert> : null}
            {justSaved && changes.length === 0 ? <Alert variant="success">Loyalty settings saved.</Alert> : null}

            <SettingsSection
              title="Programme"
              description="While it's off, nobody can join, earn or spend points. Members and their points are kept."
            >
              <SettingsRow
                label="Customer loyalty"
                hint={draft.enabled ? "On: counters enrol members and add points to their sales" : "Off"}
              >
                <SettingsToggle
                  checked={draft.enabled}
                  onChange={(on) => update({ enabled: on })}
                  label="Customer loyalty"
                  disabled={!canEdit}
                />
              </SettingsRow>
            </SettingsSection>

            <SettingsSection title="Earning points">
              <SettingsRow label="Points earned" htmlFor="loy-points" hint={earnRateLine(draft) ?? undefined}>
                {field("pointsPerSpendUnit", "loy-points", "points for every", 80)}
                {field("spendUnit", "loy-unit", "LKR spent", 100)}
              </SettingsRow>
              <SettingsRow label="Point value" htmlFor="loy-value" hint="What one point takes off a bill">
                {field("pointValue", "loy-value", "LKR")}
              </SettingsRow>
              {EARNS.map((row) => (
                <SettingsRow key={row.key} label={row.label} hint={row.hint}>
                  <SettingsToggle
                    checked={draft[row.key]}
                    onChange={(on) => update({ [row.key]: on } as Partial<LoyaltyDraft>)}
                    label={`${row.label} earn points`}
                    disabled={!canEdit}
                  />
                </SettingsRow>
              ))}
              <SettingsRow
                label="Credit sales earn once paid"
                hint={
                  draft.creditEarnsWhenPaid
                    ? "The part on credit earns when the customer pays it off"
                    : "Off: credit sales earn when they are made, like any other sale"
                }
              >
                <SettingsToggle
                  checked={draft.creditEarnsWhenPaid}
                  onChange={(on) => update({ creditEarnsWhenPaid: on })}
                  label="Credit sales earn once paid"
                  disabled={!canEdit}
                />
              </SettingsRow>
            </SettingsSection>

            <SettingsSection
              title="Using points"
              description="Points are spent only at a counter that's online, as part of the payment."
            >
              <SettingsRow label="Points expire after" htmlFor="loy-expiry" hint="Counted from the sale that earned them">
                {field("expiryMonths", "loy-expiry", "months", 80)}
              </SettingsRow>
              <SettingsRow label="Smallest redemption" htmlFor="loy-min">
                {field("minRedeemPoints", "loy-min", "points")}
              </SettingsRow>
              <SettingsRow label="Most of a bill" htmlFor="loy-max" hint="How much of one bill points can pay">
                {field("maxRedeemPercent", "loy-max", "%", 80)}
              </SettingsRow>
            </SettingsSection>

            <SettingsSection
              title="Code by SMS"
              description="Before points are spent, the customer gives the code sent to their mobile."
            >
              <SettingsRow
                label="SMS provider"
                warning={
                  settings.smsProvider
                    ? undefined
                    : "Not set up yet, so members can't spend points. They still join and earn."
                }
              >
                <span className={sf.unit}>{settings.smsProvider ?? "Not set up"}</span>
              </SettingsRow>
              <SettingsRow label="Code length" htmlFor="loy-len">
                {field("smsCodeLength", "loy-len", "digits", 80)}
              </SettingsRow>
              <SettingsRow label="Code works for" htmlFor="loy-ttl">
                {field("smsCodeMinutes", "loy-ttl", "minutes", 80)}
              </SettingsRow>
              <SettingsRow label="Wrong tries allowed" htmlFor="loy-tries">
                {field("smsCodeMaxAttempts", "loy-tries", "tries", 80)}
              </SettingsRow>
            </SettingsSection>

            <SettingsSection
              title="Tiers"
              description="A member moves up when their spend and visits over the last 12 months reach a tier. The first tier is where everyone starts."
              action={
                canEdit ? (
                  <span className={lc.tierActions}>
                    {draft.tiers.length > 1 ? (
                      <ActionButton
                        variant="secondary"
                        onClick={() => update({ tiers: draft.tiers.slice(0, -1) })}
                      >
                        Remove {draft.tiers[draft.tiers.length - 1]?.name.trim() || "last tier"}
                      </ActionButton>
                    ) : null}
                    {draft.tiers.length < MAX_TIERS ? (
                      <ActionButton
                        variant="secondary"
                        onClick={() => update({ tiers: [...draft.tiers, newTier(draft.tiers[draft.tiers.length - 1])] })}
                      >
                        Add tier
                      </ActionButton>
                    ) : null}
                  </span>
                ) : null
              }
            >
              <div className={lc.tableWrap}>
                <table className={lc.tiers}>
                  <thead>
                    <tr>
                      <th scope="col">Tier</th>
                      <th scope="col">Spend in 12 months (LKR)</th>
                      <th scope="col">Visits</th>
                      <th scope="col">Points rate</th>
                      <th scope="col">Discount on retail items (%)</th>
                      <th scope="col">Free delivery</th>
                      <th scope="col">Priority</th>
                    </tr>
                  </thead>
                  <tbody>
                    {draft.tiers.map((tier, i) => {
                      const label = tier.name.trim() || `Tier ${i + 1}`;
                      return (
                        <tr key={i}>
                          <td>
                            <input
                              className={sf.input}
                              aria-label={`Tier ${i + 1} name`}
                              value={tier.name}
                              onChange={(e) => updateTier(i, { name: e.target.value })}
                              disabled={!canEdit}
                            />
                          </td>
                          <td>
                            <input
                              className={`${sf.input} ${sf.amount}`}
                              aria-label={`${label} spend`}
                              inputMode="decimal"
                              value={tier.qualifyingSpend}
                              onChange={(e) => updateTier(i, { qualifyingSpend: e.target.value })}
                              disabled={!canEdit || i === 0}
                            />
                          </td>
                          <td>
                            <input
                              className={`${sf.input} ${sf.amount} ${lc.narrow}`}
                              aria-label={`${label} visits`}
                              inputMode="numeric"
                              value={tier.minVisits}
                              onChange={(e) => updateTier(i, { minVisits: e.target.value })}
                              disabled={!canEdit || i === 0}
                            />
                          </td>
                          <td>
                            <span className={lc.field}>
                              <input
                                className={`${sf.input} ${sf.amount} ${lc.narrow}`}
                                aria-label={`${label} points rate`}
                                inputMode="decimal"
                                value={tier.earnMultiplier}
                                onChange={(e) => updateTier(i, { earnMultiplier: e.target.value })}
                                disabled={!canEdit}
                              />
                              <span className={sf.unit}>x</span>
                            </span>
                          </td>
                          <td>
                            <input
                              className={`${sf.input} ${sf.amount} ${lc.narrow}`}
                              aria-label={`${label} discount`}
                              inputMode="decimal"
                              value={tier.memberDiscountPercent}
                              onChange={(e) => updateTier(i, { memberDiscountPercent: e.target.value })}
                              disabled={!canEdit}
                            />
                            {i >= 2 && Number(tier.memberDiscountPercent) === 0 ? (
                              <span className={lc.hint}>Not set yet</span>
                            ) : null}
                          </td>
                          <td>
                            <SettingsToggle
                              checked={tier.freeDelivery}
                              onChange={(on) => updateTier(i, { freeDelivery: on })}
                              label={`${label} free delivery`}
                              disabled={!canEdit}
                            />
                          </td>
                          <td>
                            <SettingsToggle
                              checked={tier.priority}
                              onChange={(on) => updateTier(i, { priority: on })}
                              label={`${label} priority`}
                              disabled={!canEdit}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className={lc.note}>
                The member discount applies to retail items only, at counters that are online. A tier with
                members or tier history can&apos;t be removed.
              </p>
            </SettingsSection>

            {canEdit ? (
              <SaveBar
                changes={changes}
                saving={saving}
                onSave={() => void handleSave()}
                onDiscard={() => {
                  setError(null);
                  setDraft(saved);
                }}
              />
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}
