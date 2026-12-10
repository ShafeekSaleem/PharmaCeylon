"use client";

import { useEffect, useState } from "react";
import {
  COUNTER_ALERT_LABELS,
  COUNTER_ALERT_THRESHOLDS,
  hasAlertThreshold,
  validateCounterAlertPolicy,
  type CounterAlertPolicyView,
  type CounterAlertRule,
} from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { PageHeader } from "@/components/ui";
import { apiJson } from "@/lib/auth-client";
import { usePermissions } from "@/lib/permissions";
import css from "../settings.module.css";
import sf from "../settings-form.module.css";
import { SaveBar, SettingsNotice, SettingsRow, SettingsSection, SettingsToggle } from "../settings-form";
import { fetchApprovalRoles, type ApprovalRoleOption } from "../lib/tenant-settings";
import { ALERT_GROUPS, alertChanges, tellsLine } from "./alert-groups";

const ENDPOINT = "/tenant/settings/counter-alerts";
/** Shown if the role list can't be loaded, so the recipients still read sensibly. */
const BUILT_IN_ROLES: ApprovalRoleOption[] = [
  { key: "owner", name: "Owner", isSystem: true },
  { key: "manager", name: "Manager", isSystem: true },
  { key: "pharmacist", name: "Pharmacist", isSystem: true },
  { key: "inventory_clerk", name: "Inventory Clerk", isSystem: true },
  { key: "cashier", name: "Cashier", isSystem: true },
];

/**
 * Settings › Counter alerts (UI1 Phase 5, #205): when something at a counter needs a person, which
 * roles hear about it. Recipients & channels folded in here; each person still chooses what they
 * receive in Notifications.
 */
export default function CounterAlertsSettingsPage() {
  const { permissionKeys } = usePermissions();
  const canEdit = permissionKeys.includes("tenant.management");
  const [view, setView] = useState<CounterAlertPolicyView | null>(null);
  const [saved, setSaved] = useState<CounterAlertPolicyView | null>(null);
  const [roles, setRoles] = useState<ApprovalRoleOption[]>(BUILT_IN_ROLES);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiJson<CounterAlertPolicyView>(ENDPOINT).then(
      (result) => {
        if (cancelled) return;
        setView(result);
        setSaved(result);
      },
      (err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Couldn't load counter alerts.");
      },
    );
    fetchApprovalRoles().then(
      (rows) => {
        if (!cancelled && rows.length > 0) setRoles(rows);
      },
      () => {
        // The built-in list is enough to show the setting.
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  function editRule(next: CounterAlertRule) {
    setJustSaved(false);
    setView(
      (current) =>
        current && {
          ...current,
          policy: {
            ...current.policy,
            rules: current.policy.rules.map((rule) => (rule.type === next.type ? next : rule)),
          },
        },
    );
  }

  async function save() {
    if (!view) return;
    const parsed = validateCounterAlertPolicy(view.policy);
    if (!parsed.ok) {
      setError(parsed.message);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = await apiJson<CounterAlertPolicyView>(ENDPOINT, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedVersion: view.version, policy: parsed.value }),
      });
      setView(result);
      setSaved(result);
      setJustSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save counter alerts.");
    } finally {
      setSaving(false);
    }
  }

  // Keep a role that was chosen but has since left the role list visible, so it can be removed.
  const shown = (rule: CounterAlertRule) => [
    ...roles,
    ...rule.recipientRoleKeys
      .filter((key) => !roles.some((role) => role.key === key))
      .map((key) => ({ key, name: key, isSystem: false })),
  ];
  const disabled = !canEdit || saving;
  const changes =
    view && saved ? alertChanges(saved.policy.rules, view.policy.rules, (t) => COUNTER_ALERT_LABELS[t].label) : [];
  const unreachable = view?.unreachableTypes ?? [];

  return (
    <div className={css.page}>
      <PageHeader
        title="Counter alerts"
        description="When something at a counter needs a person, who hears about it. Each person still chooses what they receive in Notifications."
      />
      <div className={css.panel}>
        {error ? <Alert variant="error">{error}</Alert> : null}
        {justSaved && changes.length === 0 ? <Alert variant="success">Counter alerts saved.</Alert> : null}
        {unreachable.length > 0 ? (
          <Alert variant="warning">
            {unreachable.map((type) => COUNTER_ALERT_LABELS[type].label).join(", ")} lost{" "}
            {unreachable.length === 1 ? "its" : "their"} only recipient role when it was deleted, so nobody receives{" "}
            {unreachable.length === 1 ? "it" : "them"}. Choose who gets {unreachable.length === 1 ? "it" : "them"}, or
            switch {unreachable.length === 1 ? "it" : "them"} off, and save.
          </Alert>
        ) : null}
        {!canEdit ? <SettingsNotice>Only owners and managers can change counter alerts.</SettingsNotice> : null}

        {view ? (
          <>
            {ALERT_GROUPS.map((group) => (
              <SettingsSection key={group.title} title={group.title}>
                {group.types.map((type) => {
                  const rule = view.policy.rules.find((r) => r.type === type);
                  if (!rule) return null;
                  const { label, hint } = COUNTER_ALERT_LABELS[type];
                  return (
                    <SettingsRow
                      key={type}
                      label={label}
                      hint={
                        <>
                          {hint}
                          {hasAlertThreshold(type) ? ` · ${COUNTER_ALERT_THRESHOLDS[type].hint}` : ""} ·{" "}
                          {tellsLine(rule, roles).replace(/^Tells/, "tells")}
                          {rule.enabled ? (
                            <span className={css.chipRow} style={{ marginTop: "0.4rem" }} role="group" aria-label={`${label} recipients`}>
                              {shown(rule).map((role) => {
                                const on = rule.recipientRoleKeys.includes(role.key);
                                return (
                                  <button
                                    key={role.key}
                                    type="button"
                                    aria-pressed={on}
                                    className={`${css.chip}${on ? ` ${css.chipOn}` : ""}`}
                                    disabled={disabled}
                                    onClick={() =>
                                      editRule({
                                        ...rule,
                                        recipientRoleKeys: on
                                          ? rule.recipientRoleKeys.filter((key) => key !== role.key)
                                          : [...rule.recipientRoleKeys, role.key],
                                      })
                                    }
                                  >
                                    {role.name}
                                  </button>
                                );
                              })}
                            </span>
                          ) : null}
                        </>
                      }
                    >
                      {hasAlertThreshold(type) && rule.enabled ? (
                        <ThresholdInput
                          label={`${label}: ${COUNTER_ALERT_THRESHOLDS[type].label.toLowerCase()}`}
                          prefix={COUNTER_ALERT_THRESHOLDS[type].label}
                          unit={COUNTER_ALERT_THRESHOLDS[type].unit}
                          min={COUNTER_ALERT_THRESHOLDS[type].min}
                          max={COUNTER_ALERT_THRESHOLDS[type].max}
                          value={rule.thresholdMinutes ?? COUNTER_ALERT_THRESHOLDS[type].defaultMinutes}
                          disabled={disabled}
                          onChange={(thresholdMinutes) => editRule({ ...rule, thresholdMinutes })}
                        />
                      ) : null}
                      <SettingsToggle
                        checked={rule.enabled}
                        onChange={(enabled) => editRule({ ...rule, enabled })}
                        label={`Send ${label.toLowerCase()} alerts`}
                        disabled={disabled}
                      />
                    </SettingsRow>
                  );
                })}
              </SettingsSection>
            ))}

            <SettingsSection
              title="How alerts arrive"
              description="Staff receive an alert only at branches where they hold that role. Ones about a counter's state clear themselves once the problem is fixed."
            >
              <SettingsRow label="Notification bell" hint="In the app, for everyone the alert tells">
                <span className={sf.toggleWord}>Always on</span>
              </SettingsRow>
              <SettingsRow label="Email digest" hint="Not sent yet: there is no daily email in this version">
                <span className={sf.toggleWord}>Not available</span>
              </SettingsRow>
            </SettingsSection>

            {canEdit ? (
              <SaveBar changes={changes} saving={saving} onSave={() => void save()} onDiscard={() => setView(saved)} />
            ) : null}
          </>
        ) : !error ? (
          <p className={sf.muted}>Loading…</p>
        ) : null}
      </div>
    </div>
  );
}

/**
 * #365: the minutes an alert waits for. Typed freely and kept as text while it is being edited, so
 * clearing the box to type a new number doesn't snap back; the save validates the range.
 */
function ThresholdInput({
  label,
  prefix,
  unit,
  min,
  max,
  value,
  disabled,
  onChange,
}: {
  label: string;
  prefix: string;
  unit: string;
  min: number;
  max: number;
  value: number;
  disabled: boolean;
  onChange: (minutes: number) => void;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  return (
    <span className={sf.thresholdField}>
      <span className={sf.unit}>{prefix}</span>
      <input
        className={`${sf.input} ${sf.amount}`}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        step={1}
        aria-label={label}
        value={text}
        disabled={disabled}
        onChange={(e) => {
          setText(e.target.value);
          const n = Number(e.target.value);
          if (e.target.value !== "" && Number.isFinite(n)) onChange(n);
        }}
      />
      <span className={sf.unit}>{unit}</span>
    </span>
  );
}
