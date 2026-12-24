"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { LoyaltySettings } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { IconPlus } from "@/components/icons";
import { ActionButton, PageHeader } from "@/components/ui";
import { usePermissions } from "@/lib/permissions";
import { loyaltyApi } from "../../customers/loyalty/loyalty-api";
import { formatCount, tierTone } from "../../customers/loyalty/loyalty-display";
import { fetchLoyaltyReport } from "../../reports/lib/fetchers";
import css from "../settings.module.css";
import sf from "../settings-form.module.css";
import { SaveBar, SettingsNotice, SettingsRow, SettingsSection, SettingsToggle } from "../settings-form";
import {
  MAX_TIERS,
  draftFrom,
  earnRateLine,
  groupDigits,
  loyaltyChanges,
  newTier,
  toLoyaltyInput,
  ungroupDigits,
  type LoyaltyDraft,
  type TierDraft,
} from "./loyalty-model";
import lc from "./loyalty-settings.module.css";

type Flag = "earnRetail" | "earnOtc" | "earnPrescriptionOnly" | "earnControlled";
type NumberKey = Exclude<keyof LoyaltyDraft, "tiers" | "enabled" | "creditEarnsWhenPaid" | Flag>;

const EARNS: { key: Flag; label: string; hint: string }[] = [
  { key: "earnRetail", label: "Retail items", hint: "Cosmetics, baby care, supplements" },
  { key: "earnOtc", label: "Pharmacy medicines", hint: "Sold without a prescription" },
  { key: "earnPrescriptionOnly", label: "Prescription medicines", hint: "Rewards here can read as an inducement" },
  { key: "earnControlled", label: "Controlled medicines", hint: "Rewards here can read as an inducement" },
];

const DOT_CLASS = { 1: lc.dot1, 2: lc.dot2, 3: lc.dot3, 4: lc.dot4 } as const;

/** A number with its unit inside the box. Thousands are grouped while it isn't being edited. */
function UnitInput({
  id,
  label,
  value,
  unit,
  width,
  disabled,
  onChange,
}: {
  id?: string;
  /** Names the box where no visible label points at it. */
  label?: string;
  value: string;
  unit?: string;
  width?: number;
  disabled: boolean;
  onChange: (next: string) => void;
}) {
  /** What is in the box while it's being edited, as typed. Null when it isn't. */
  const [typed, setTyped] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const editing = typed !== null;
  // Swapping "75,000" for "75000" drops the selection Tab made, so typing would add to the end.
  useLayoutEffect(() => {
    if (editing) input.current?.select();
  }, [editing]);
  return (
    <span className={`${lc.unitField}${disabled ? ` ${lc.unitFieldOff}` : ""}`} style={width ? { width } : undefined}>
      <input
        ref={input}
        id={id}
        aria-label={label}
        inputMode="decimal"
        value={typed ?? groupDigits(value)}
        onFocus={() => setTyped(value)}
        onBlur={() => setTyped(null)}
        onChange={(e) => {
          setTyped(e.target.value);
          onChange(ungroupDigits(e.target.value));
        }}
        disabled={disabled}
      />
      {unit ? <span aria-hidden="true">{unit}</span> : null}
    </span>
  );
}

/**
 * C1 #397: Settings › Rewards. Owners and managers set the tiers with their perks, how points are
 * earned and used, and the code customers read back to use them. The programme is off until
 * someone switches it on here.
 */
export default function LoyaltySettingsPage() {
  const { permissionKeys } = usePermissions();
  const canEdit = permissionKeys.includes("loyalty.configure");
  const [settings, setSettings] = useState<LoyaltySettings | null>(null);
  const [saved, setSaved] = useState<LoyaltyDraft | null>(null);
  const [draft, setDraft] = useState<LoyaltyDraft | null>(null);
  /** Members in each saved tier, by tier id. Null until it loads, or when it can't. */
  const [members, setMembers] = useState<Map<string, number> | null>(null);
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
      .catch((e: unknown) => setLoadError(e instanceof Error ? e.message : "Couldn't load the rewards settings."));
  }, []);

  // The counts only add to the table, so the page works without them.
  useEffect(() => {
    if (!canEdit) return;
    let live = true;
    fetchLoyaltyReport(1)
      .then((report) => live && setMembers(new Map(report.byTier.map((row) => [row.tier.id, row.members]))))
      .catch(() => live && setMembers(null));
    return () => {
      live = false;
    };
  }, [canEdit]);

  const changes = useMemo(() => (saved && draft ? loyaltyChanges(saved, draft) : []), [saved, draft]);
  /** Saved tiers in the table's order: the API matches a tier by its place, so the rows line up. */
  const savedTiers = useMemo(() => (settings ? [...settings.tiers].sort((a, b) => a.rank - b.rank) : []), [settings]);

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
      setError(e instanceof Error ? e.message : "The rewards settings could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  const field = (key: NumberKey, id: string, unit: string, width = 124, label?: string) => (
    <UnitInput
      id={id}
      label={label}
      unit={unit}
      width={width}
      value={draft?.[key] ?? ""}
      onChange={(next) => update({ [key]: next } as Partial<LoyaltyDraft>)}
      disabled={!canEdit}
    />
  );
  const toggle = (key: Flag | "creditEarnsWhenPaid", label: string) => (
    <SettingsToggle
      checked={draft?.[key] ?? false}
      onChange={(on) => update({ [key]: on } as Partial<LoyaltyDraft>)}
      label={label}
      disabled={!canEdit}
    />
  );

  const lastTier = draft?.tiers[draft.tiers.length - 1];

  return (
    <div className={`${css.page} ${lc.page}`}>
      <PageHeader
        title="Rewards"
        description="Points on what members buy, and tiers that reward regular customers."
        actions={
          draft ? (
            <div className={lc.programme}>
              <span aria-hidden="true">Rewards programme</span>
              <SettingsToggle
                checked={draft.enabled}
                onChange={(on) => update({ enabled: on })}
                label="Rewards programme"
                disabled={!canEdit}
              />
            </div>
          ) : null
        }
      />
      <div className={css.panel}>
        {loadError ? <Alert variant="error">{loadError}</Alert> : null}
        {!draft && !loadError ? <p className={sf.muted}>Loading…</p> : null}
        {draft && settings ? (
          <>
            {!canEdit ? <SettingsNotice>Only owners and managers can change rewards.</SettingsNotice> : null}
            {justSaved && changes.length === 0 ? <Alert variant="success">Rewards settings saved.</Alert> : null}
            {!draft.enabled ? (
              <SettingsNotice>
                <strong>Rewards is off.</strong> Nobody can join, earn or use points. Members and their points are kept.
              </SettingsNotice>
            ) : null}
            {!settings.smsProvider ? (
              <SettingsNotice tone="warn">
                <strong>Members can&apos;t use their points yet.</strong> No text message service is set up to send the
                codes. They can still join and earn.
              </SettingsNotice>
            ) : null}

            <SettingsSection
              title="Tiers"
              description="A member moves up once both their spend and visits over 12 months reach a tier."
              action={
                canEdit ? (
                  <>
                    {draft.tiers.length > 1 ? (
                      <ActionButton variant="secondary" onClick={() => update({ tiers: draft.tiers.slice(0, -1) })}>
                        Remove {lastTier?.name.trim() || "last tier"}
                      </ActionButton>
                    ) : null}
                    {draft.tiers.length < MAX_TIERS ? (
                      <ActionButton
                        variant="secondary"
                        icon={<IconPlus size={14} />}
                        onClick={() => update({ tiers: [...draft.tiers, newTier(lastTier)] })}
                      >
                        Add tier
                      </ActionButton>
                    ) : null}
                  </>
                ) : null
              }
            >
              <div className={lc.tableWrap}>
                <table className={lc.tiers}>
                  <thead>
                    <tr>
                      <th scope="col">Tier</th>
                      <th scope="col">12-month spend</th>
                      <th scope="col">Visits</th>
                      <th scope="col">Points rate</th>
                      <th scope="col">Retail discount</th>
                      <th scope="col">Free delivery</th>
                      <th scope="col">Refill priority</th>
                      <th scope="col" className={lc.end}>Members</th>
                    </tr>
                  </thead>
                  <tbody>
                    {draft.tiers.map((tier, i) => {
                      const label = tier.name.trim() || `Tier ${i + 1}`;
                      const savedTier = savedTiers[i];
                      return (
                        <tr key={i}>
                          <td>
                            <span className={lc.nameCell}>
                              <i className={`${lc.dot} ${DOT_CLASS[tierTone(i)]}`} aria-hidden="true" />
                              <input
                                className={`${sf.input} ${lc.name}`}
                                aria-label={`Tier ${i + 1} name`}
                                value={tier.name}
                                onChange={(e) => updateTier(i, { name: e.target.value })}
                                disabled={!canEdit}
                              />
                            </span>
                          </td>
                          {i === 0 ? (
                            <>
                              <td className={sf.muted}>Everyone starts here</td>
                              <td className={sf.muted}>—</td>
                            </>
                          ) : (
                            <>
                              <td>
                                <UnitInput
                                  label={`${label} spend`}
                                  unit="LKR"
                                  width={150}
                                  value={tier.qualifyingSpend}
                                  onChange={(next) => updateTier(i, { qualifyingSpend: next })}
                                  disabled={!canEdit}
                                />
                              </td>
                              <td>
                                <UnitInput
                                  label={`${label} visits`}
                                  width={68}
                                  value={tier.minVisits}
                                  onChange={(next) => updateTier(i, { minVisits: next })}
                                  disabled={!canEdit}
                                />
                              </td>
                            </>
                          )}
                          <td>
                            <UnitInput
                              label={`${label} points rate`}
                              unit="x"
                              width={88}
                              value={tier.earnMultiplier}
                              onChange={(next) => updateTier(i, { earnMultiplier: next })}
                              disabled={!canEdit}
                            />
                          </td>
                          <td>
                            <UnitInput
                              label={`${label} discount`}
                              unit="%"
                              width={88}
                              value={tier.memberDiscountPercent}
                              onChange={(next) => updateTier(i, { memberDiscountPercent: next })}
                              disabled={!canEdit}
                            />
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
                              label={`${label} refill priority`}
                              disabled={!canEdit}
                            />
                          </td>
                          <td className={lc.end}>
                            {members && savedTier ? formatCount(members.get(savedTier.id) ?? 0) : "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className={lc.note}>
                The discount is for retail items, at counters that are online. A tier with members or history can&apos;t be
                removed.
              </p>
            </SettingsSection>

            <div className={lc.columns}>
              <SettingsSection title="Earning points" description={earnRateLine(draft) ?? undefined}>
                <SettingsRow
                  label="Points earned"
                  htmlFor="loy-points"
                  hint={draft.spendUnit.trim() ? `For every LKR ${groupDigits(draft.spendUnit)} spent` : undefined}
                >
                  {field("pointsPerSpendUnit", "loy-points", "pts", 84)}
                  {field("spendUnit", "loy-unit", "LKR", 116, "Amount spent to earn them")}
                </SettingsRow>
                <SettingsRow label="One point is worth" htmlFor="loy-value" hint="Off a later bill">
                  {field("pointValue", "loy-value", "LKR", 116)}
                </SettingsRow>
                {EARNS.map((row) => (
                  <SettingsRow key={row.key} label={row.label} hint={row.hint}>
                    {toggle(row.key, `${row.label} earn points`)}
                  </SettingsRow>
                ))}
                <SettingsRow
                  label="Credit sales earn once paid"
                  hint={
                    draft.creditEarnsWhenPaid ? "When the customer pays the credit off" : "Now: when the sale is made"
                  }
                >
                  {toggle("creditEarnsWhenPaid", "Credit sales earn once paid")}
                </SettingsRow>
              </SettingsSection>

              <div className={lc.stack}>
                <SettingsSection title="Using points" description="Only at a counter that is online.">
                  <SettingsRow label="Points expire after" htmlFor="loy-expiry" hint="From the sale that earned them">
                    {field("expiryMonths", "loy-expiry", "months")}
                  </SettingsRow>
                  <SettingsRow label="Fewest points at a time" htmlFor="loy-min">
                    {field("minRedeemPoints", "loy-min", "pts")}
                  </SettingsRow>
                  <SettingsRow label="Most of one bill" htmlFor="loy-max">
                    {field("maxRedeemPercent", "loy-max", "%")}
                  </SettingsRow>
                </SettingsSection>

                <SettingsSection
                  title="Code by text message"
                  description="The customer reads it back before points are used."
                >
                  {settings.smsProvider ? (
                    <SettingsRow label="Sent through">
                      <span className={sf.unit}>{settings.smsProvider}</span>
                    </SettingsRow>
                  ) : null}
                  <SettingsRow label="Code length" htmlFor="loy-len">
                    {field("smsCodeLength", "loy-len", "digits")}
                  </SettingsRow>
                  <SettingsRow label="Works for" htmlFor="loy-ttl">
                    {field("smsCodeMinutes", "loy-ttl", "minutes")}
                  </SettingsRow>
                  <SettingsRow label="Wrong tries allowed" htmlFor="loy-tries">
                    {field("smsCodeMaxAttempts", "loy-tries", "tries")}
                  </SettingsRow>
                </SettingsSection>
              </div>
            </div>

            {canEdit ? (
              <div className={changes.length > 0 || saving ? lc.saveDock : undefined}>
                {error ? <Alert variant="error">{error}</Alert> : null}
                <SaveBar
                  changes={changes}
                  saving={saving}
                  onSave={() => void handleSave()}
                  onDiscard={() => {
                    setError(null);
                    setDraft(saved);
                  }}
                />
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}
