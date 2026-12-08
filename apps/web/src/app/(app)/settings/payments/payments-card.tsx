"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  effectiveDefaultPaymentMethod,
  MAX_EXTERNAL_CARD_MERCHANTS,
  ONLINE_PAYMENT_METHODS,
  ONLINE_PAYMENT_METHOD_LABELS,
  type OnlinePaymentMethod,
} from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { ActionButton } from "@/components/ui";
import { useAuth } from "@/lib/use-auth";
import sf from "../settings-form.module.css";
import { SaveBar, SettingsRow, SettingsSection, SettingsToggle } from "../settings-form";
import { useCounterPolicy } from "../lib/counter-policy";
import { savePosSettings } from "../lib/tenant-settings";
import { useTenantSettings } from "../lib/use-tenant-settings";
import { DEFAULT_METHODS, METHOD_HINTS, paymentChanges } from "./payments-model";

/**
 * Settings › Payments (UI1 Phase 5, #205). Ways to pay and card merchants are this branch's
 * (its counter policy); how sales start is the whole pharmacy's. One Save stores whichever of
 * the two changed.
 */
export function PaymentsCard() {
  const { branchId } = useAuth();
  const policy = useCounterPolicy(branchId);
  const tenant = useTenantSettings();
  const [defaultMethod, setDefaultMethod] = useState<string | null>(null);
  const [tenantError, setTenantError] = useState<string | null>(null);
  const [savingDefault, setSavingDefault] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  useEffect(() => setDefaultMethod(tenant.settings?.posDefaultPaymentMethod ?? null), [tenant.settings]);

  async function saveDefault(): Promise<boolean> {
    if (!defaultMethod) return true;
    setTenantError(null);
    setSavingDefault(true);
    try {
      tenant.setSettings(await savePosSettings({ posDefaultPaymentMethod: defaultMethod }));
      return true;
    } catch (e) {
      setTenantError(e instanceof Error ? e.message : "How sales start could not be saved.");
      return false;
    } finally {
      setSavingDefault(false);
    }
  }

  if (!branchId) {
    // With no branch chosen, the pharmacy-wide default is still editable on its own.
    const savedDefault = tenant.settings?.posDefaultPaymentMethod ?? null;
    const changed = defaultMethod !== null && defaultMethod !== savedDefault;
    return (
      <>
        {tenantError ? <Alert variant="error">{tenantError}</Alert> : null}
        {justSaved && !changed ? <Alert variant="success">Payments saved.</Alert> : null}
        <p className={sf.muted}>Choose a branch to manage its ways to pay and card merchants.</p>
        <HowSalesStart
          value={defaultMethod}
          onChange={(m) => {
            setJustSaved(false);
            setDefaultMethod(m);
          }}
          disabled={!tenant.canEdit}
        />
        {tenant.canEdit ? (
          <SaveBar
            changes={changed ? ["how sales start"] : []}
            saving={savingDefault}
            onSave={async () => setJustSaved(await saveDefault())}
            onDiscard={() => setDefaultMethod(savedDefault)}
          />
        ) : null}
      </>
    );
  }
  const { view, saved } = policy;
  if (!view || !saved) {
    return policy.error ? <Alert variant="error">{policy.error}</Alert> : <p className={sf.muted}>Loading…</p>;
  }

  const p = view.policy;
  const canEditBranch = view.canEdit;
  const disabled = !canEditBranch || policy.saving;
  const savedDefault = tenant.settings?.posDefaultPaymentMethod ?? null;
  const changes = paymentChanges(saved.policy, p, savedDefault, defaultMethod);
  const defaultChanged = defaultMethod !== null && defaultMethod !== savedDefault;
  const policyChanged = changes.some((c) => c !== "how sales start");
  const saving = policy.saving || savingDefault;

  function edit(next: Partial<typeof p>) {
    setJustSaved(false);
    policy.edit({ ...p, ...next });
  }

  function toggleMethod(method: OnlinePaymentMethod, on: boolean) {
    edit({
      onlinePaymentMethods: on
        ? [...p.onlinePaymentMethods, method]
        : p.onlinePaymentMethods.filter((m) => m !== method),
    });
  }

  async function handleSave() {
    setTenantError(null);
    let ok = true;
    if (policyChanged) ok = await policy.save();
    if (ok && defaultChanged) ok = await saveDefault();
    setJustSaved(ok);
  }

  const setMerchants = (externalCardMerchants: typeof p.externalCardMerchants) => edit({ externalCardMerchants });
  const effective = defaultMethod ? effectiveDefaultPaymentMethod(defaultMethod, p.onlinePaymentMethods) : null;

  return (
    <>
      {policy.error ? <Alert variant="error">{policy.error}</Alert> : null}
      {tenantError ? <Alert variant="error">{tenantError}</Alert> : null}
      {justSaved && changes.length === 0 ? <Alert variant="success">Payments saved.</Alert> : null}

      <SettingsSection
        title={`Ways to pay at ${view.branchName}`}
        description="Applies to counters after their next sync."
      >
        <SettingsRow label="Cash" hint="Always on, needed for offline selling">
          <span className={sf.toggleWord}>Always on</span>
        </SettingsRow>
        {ONLINE_PAYMENT_METHODS.map((method) => (
          <SettingsRow key={method} label={ONLINE_PAYMENT_METHOD_LABELS[method]} hint={METHOD_HINTS[method]}>
            <SettingsToggle
              checked={p.onlinePaymentMethods.includes(method)}
              onChange={(on) => toggleMethod(method, on)}
              label={`Accept ${ONLINE_PAYMENT_METHOD_LABELS[method].toLowerCase()} online`}
              disabled={disabled}
            />
          </SettingsRow>
        ))}
      </SettingsSection>

      <HowSalesStart
        value={defaultMethod}
        onChange={(m) => {
          setJustSaved(false);
          setDefaultMethod(m);
        }}
        disabled={!tenant.canEdit}
        hint={
          effective && defaultMethod && effective !== defaultMethod
            ? `${view.branchName} doesn't take card, so its counters start on cash instead.`
            : undefined
        }
      />

      <SettingsSection
        title="Card merchants"
        description="The counter records each card's approval reference; it does not take cards itself. Enter identifiers only, never passwords."
        action={
          canEditBranch ? (
            <ActionButton
              variant="secondary"
              disabled={disabled || p.externalCardMerchants.length >= MAX_EXTERNAL_CARD_MERCHANTS}
              onClick={() => setMerchants([...p.externalCardMerchants, { provider: "", merchantId: "" }])}
            >
              Add card merchant
            </ActionButton>
          ) : null
        }
      >
        {p.externalCardMerchants.length === 0 ? (
          <SettingsRow label="No card merchants yet" hint="Add the bank and merchant ID printed on each card terminal.">
            {null}
          </SettingsRow>
        ) : null}
        {p.externalCardMerchants.map((merchant, index) => (
          <SettingsRow key={index} label={`Terminal ${index + 1}`}>
            <input
              aria-label={`Provider ${index + 1}`}
              placeholder="Bank"
              className={sf.input}
              style={{ width: 180 }}
              value={merchant.provider}
              maxLength={80}
              disabled={disabled}
              onChange={(e) =>
                setMerchants(p.externalCardMerchants.map((row, i) => (i === index ? { ...row, provider: e.target.value } : row)))
              }
            />
            <input
              aria-label={`Merchant ID ${index + 1}`}
              placeholder="Merchant ID"
              className={sf.input}
              style={{ width: 180 }}
              value={merchant.merchantId}
              maxLength={120}
              disabled={disabled}
              onChange={(e) =>
                setMerchants(
                  p.externalCardMerchants.map((row, i) => (i === index ? { ...row, merchantId: e.target.value } : row)),
                )
              }
            />
            {canEditBranch ? (
              <ActionButton
                variant="secondary"
                disabled={disabled}
                onClick={() => setMerchants(p.externalCardMerchants.filter((_, i) => i !== index))}
              >
                Remove
              </ActionButton>
            ) : null}
          </SettingsRow>
        ))}
      </SettingsSection>

      <SettingsSection title="When a counter is offline">
        <SettingsRow label="Cash" hint="Always allowed">
          <span className={sf.toggleWord}>Always on</span>
        </SettingsRow>
        <SettingsRow
          label="Card through a terminal"
          hint="The terminal must work without the internet; the counter keeps the approval reference, checked against the merchants above"
          warning={
            !p.offlineEnabled ? (
              <>
                Offline selling is off for this branch. Turn it on in{" "}
                <Link href="/settings/offline-selling">Offline selling</Link> first.
              </>
            ) : undefined
          }
        >
          <SettingsToggle
            checked={p.offlineExternalCardEnabled}
            onChange={(on) => edit({ offlineExternalCardEnabled: on })}
            label="Allow approved external card payments offline"
            disabled={disabled || !p.offlineEnabled}
          />
        </SettingsRow>
        <SettingsRow label="Mobile wallet and customer credit" hint="Never offline">
          <span className={sf.toggleWord}>Off</span>
        </SettingsRow>
      </SettingsSection>

      {canEditBranch || tenant.canEdit ? (
        <SaveBar
          changes={changes}
          saving={saving}
          onSave={handleSave}
          onDiscard={() => {
            policy.discard();
            setDefaultMethod(savedDefault);
          }}
        />
      ) : null}
    </>
  );
}

function HowSalesStart({
  value,
  onChange,
  disabled,
  hint = "A branch that doesn't take card starts on cash instead, including for split.",
}: {
  value: string | null;
  onChange: (method: string) => void;
  disabled: boolean;
  hint?: string;
}) {
  return (
    <SettingsSection title="How sales start" description="For every branch of the pharmacy.">
      <SettingsRow label="Default payment method" htmlFor="payments-default" hint={hint}>
        <select
          id="payments-default"
          className={sf.input}
          style={{ width: 160 }}
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled || value === null}
        >
          {DEFAULT_METHODS.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </select>
      </SettingsRow>
    </SettingsSection>
  );
}
