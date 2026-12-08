"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Alert } from "@/components/alert";
import { PageHeader } from "@/components/ui";
import { usePermissions } from "@/lib/permissions";
import css from "../settings.module.css";
import sf from "../settings-form.module.css";
import { SaveBar, SettingsNotice, SettingsRow, SettingsSection, SettingsToggle } from "../settings-form";
import { SyncNote } from "../lib/counter-policy";
import {
  fetchApprovalRoles,
  fetchTenantSettings,
  saveApprovalsSettings,
  type ApprovalRoleOption,
  type TenantSettings,
} from "../lib/tenant-settings";
import { approvalRuleLabel } from "./rules";
import {
  DEFAULT_THRESHOLDS,
  SELF_APPROVAL_PRESETS,
  approvalChanges,
  presetFor,
  roleNames,
  rolesFor,
  type SelfApprovalPreset,
  type ThresholdKey,
} from "./approval-model";

/** Shown if the role list can't be loaded, so the setting still reads sensibly. */
const BUILT_IN_ROLES: ApprovalRoleOption[] = [
  { key: "owner", name: "Owner", isSystem: true },
  { key: "manager", name: "Manager", isSystem: true },
  { key: "pharmacist", name: "Pharmacist", isSystem: true },
  { key: "inventory_clerk", name: "Inventory Clerk", isSystem: true },
  { key: "cashier", name: "Cashier", isSystem: true },
];

/**
 * Settings › Approval rules (UI1 Phase 5, #205). Above these amounts a second person must agree;
 * under them the person doing it finishes alone, and it is still recorded. Approving and doing
 * are separate: an approver can agree from anywhere online, and whatever moves stock or cash is
 * then done at the counter against the version that was approved.
 */
export default function ApprovalRulesPage() {
  const { permissionKeys } = usePermissions();
  const canEdit = permissionKeys.includes("tenant.management");
  // Thresholds are an ordinary setting; deciding who may approve their own requests is the rule
  // that holds a manager to a second approver, so it is the owner's to change.
  const canEditSelfApproval = permissionKeys.includes("tenant.approval_rules");

  const [saved, setSaved] = useState<TenantSettings | null>(null);
  const [draft, setDraft] = useState<TenantSettings | null>(null);
  const [roles, setRoles] = useState<ApprovalRoleOption[]>(BUILT_IN_ROLES);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  // "Chosen roles" stays open once picked, even if the switches happen to match a preset.
  const [choosing, setChoosing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchTenantSettings()
      .then((s) => {
        if (cancelled) return;
        setSaved(s);
        setDraft(s);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "The approval rules could not be loaded.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    fetchApprovalRoles()
      .then((rows) => {
        if (!cancelled && rows.length > 0) setRoles(rows);
      })
      .catch(() => {
        // Read-only viewers can't list roles; the built-in list is enough to show the setting.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const changes = useMemo(() => (saved && draft ? approvalChanges(saved, draft) : []), [saved, draft]);

  function update(patch: Partial<TenantSettings>) {
    setJustSaved(false);
    setDraft((d) => (d ? { ...d, ...patch } : d));
  }

  async function handleSave() {
    if (!draft) return;
    setError(null);
    setSaving(true);
    try {
      const updated = await saveApprovalsSettings({
        approvalRequiredPurchaseOrderThreshold: draft.approvalRequiredPurchaseOrderThreshold,
        approvalRequiredForBranchTransfers: draft.approvalRequiredForBranchTransfers,
        approvalRequiredReturnThreshold: draft.approvalRequiredReturnThreshold,
        approvalRequiredWriteOffThreshold: draft.approvalRequiredWriteOffThreshold,
        // Only the owner may change who approves their own requests; sending it from anyone else
        // is refused, which used to fail a manager's whole save.
        ...(canEditSelfApproval ? { selfApprovalRoleKeys: draft.selfApprovalRoleKeys } : {}),
      });
      setSaved(updated);
      setDraft(updated);
      setJustSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The approval rules could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  function threshold(key: ThresholdKey, rule: Parameters<typeof approvalRuleLabel>[0], hint: ReactNode) {
    if (!draft) return null;
    const value = draft[key];
    const label = approvalRuleLabel(rule);
    const id = `approval-${rule}`;
    return (
      <SettingsRow label={label} htmlFor={value != null ? id : undefined} hint={hint}>
        {value != null ? (
          <>
            <span className={sf.unit}>LKR</span>
            <input
              id={id}
              className={`${sf.input} ${sf.amount}`}
              type="number"
              min={0}
              value={value}
              onChange={(e) => update({ [key]: Number(e.target.value) } as Partial<TenantSettings>)}
              disabled={!canEdit}
            />
          </>
        ) : null}
        <SettingsToggle
          checked={value != null}
          onChange={(on) => update({ [key]: on ? DEFAULT_THRESHOLDS[key] : null } as Partial<TenantSettings>)}
          label={`Approval for ${label.toLowerCase()} an amount`}
          disabled={!canEdit}
        />
      </SettingsRow>
    );
  }

  const preset: SelfApprovalPreset = draft ? (choosing ? "chosen" : presetFor(draft.selfApprovalRoleKeys)) : "chosen";

  return (
    <div className={css.page}>
      <PageHeader
        title="Approval rules"
        description="Above these amounts a second person must agree. Under them, the person doing it finishes alone and it is still recorded."
      />
      <div className={css.panel}>
        {error ? <Alert variant="error">{error}</Alert> : null}
        {justSaved && changes.length === 0 ? <Alert variant="success">Approval rules saved.</Alert> : null}

        {loading || !draft ? (
          <p className={sf.muted}>Loading…</p>
        ) : (
          <>
            {!canEdit ? <SettingsNotice>Only owners and managers can change approval rules.</SettingsNotice> : null}

            <SettingsSection
              title="At the counter"
              description="An offline counter cannot refund at all; it waits until it is back online."
            >
              <SettingsRow
                label={approvalRuleLabel("controlled")}
                hint="A pharmacist, manager or owner signs off every sale. Required by law, so it cannot be switched off."
              >
                <span className={sf.toggleWord}>Always on</span>
              </SettingsRow>
              {threshold(
                "approvalRequiredReturnThreshold",
                "refunds",
                <>
                  A manager PIN at the counter, or send it to the web · approved by people who can approve returns
                  <SyncNote />
                </>,
              )}
              {threshold(
                "approvalRequiredWriteOffThreshold",
                "writeOffs",
                "Waits for someone who can approve write-offs, unless their own role may approve it",
              )}
            </SettingsSection>

            <SettingsSection title="Buying and stock">
              {threshold(
                "approvalRequiredPurchaseOrderThreshold",
                "purchaseOrders",
                "Before it can be sent to the supplier · approved by people who can approve purchase orders",
              )}
              <SettingsRow
                label={approvalRuleLabel("transfers")}
                hint="Before the sending branch can reserve and dispatch it · approved by people who can approve transfers there"
              >
                <SettingsToggle
                  checked={draft.approvalRequiredForBranchTransfers}
                  onChange={(on) => update({ approvalRequiredForBranchTransfers: on })}
                  label="Approval for every transfer between branches"
                  disabled={!canEdit}
                />
              </SettingsRow>
            </SettingsSection>

            <SettingsSection
              title="Approving your own"
              description="Who may approve their own orders, transfers, returns and stocktakes. Everyone else always needs a second person."
            >
              {canEdit && !canEditSelfApproval ? (
                <div className={sf.choices}>
                  <span className={sf.muted}>Only the owner can change this.</span>
                </div>
              ) : null}
              <div className={sf.choices} role="radiogroup" aria-label="Who may approve their own">
                {SELF_APPROVAL_PRESETS.map((p) => (
                  <label key={p.key} className={sf.choice}>
                    <input
                      type="radio"
                      name="self-approval"
                      checked={preset === p.key}
                      onChange={() => {
                        setChoosing(false);
                        update({ selfApprovalRoleKeys: rolesFor(p.key) });
                      }}
                      disabled={!canEditSelfApproval}
                    />
                    <span>{p.label}</span>
                  </label>
                ))}
                <label className={sf.choice}>
                  <input
                    type="radio"
                    name="self-approval"
                    checked={preset === "chosen"}
                    onChange={() => setChoosing(true)}
                    disabled={!canEditSelfApproval}
                  />
                  <span>
                    Roles I choose
                    {preset === "chosen" && draft.selfApprovalRoleKeys.length > 0 ? (
                      <span className={sf.rowHint}> · {roleNames(draft.selfApprovalRoleKeys, roles)}</span>
                    ) : null}
                  </span>
                </label>
              </div>
              {preset === "chosen"
                ? roles.map((role) => {
                    const on = draft.selfApprovalRoleKeys.includes(role.key);
                    return (
                      <SettingsRow key={role.key} label={role.name} hint={role.isSystem ? undefined : "Custom role"}>
                        <SettingsToggle
                          checked={on}
                          onChange={(value) =>
                            update({
                              selfApprovalRoleKeys: value
                                ? [...new Set([...draft.selfApprovalRoleKeys, role.key])]
                                : draft.selfApprovalRoleKeys.filter((key) => key !== role.key),
                            })
                          }
                          disabled={!canEditSelfApproval}
                          label={`${role.name} may approve their own requests`}
                        />
                      </SettingsRow>
                    );
                  })
                : null}
            </SettingsSection>

            {draft.selfApprovalRoleKeys.length === 0 ? (
              <SettingsNotice tone="warn">
                Nobody can approve their own requests. If one person runs this pharmacy alone, their orders and
                transfers will wait with no one to approve them.
              </SettingsNotice>
            ) : null}

            {canEdit ? (
              <SaveBar
                changes={changes}
                saving={saving}
                onSave={handleSave}
                onDiscard={() => {
                  setChoosing(false);
                  setDraft(saved);
                }}
              />
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
