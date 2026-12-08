"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { COUNTER_OFFLINE_RULES, type OfflineCounterCardView } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { apiJson } from "@/lib/auth-client";
import { useAuth } from "@/lib/use-auth";
import sf from "../settings-form.module.css";
import { SaveBar, SettingsRow, SettingsSection, SettingsToggle } from "../settings-form";
import { useCounterPolicy } from "../lib/counter-policy";
import { backupCounterState } from "./backup-counter";

/** Fixed v1 rules (approved D3/D4/D5). Shown so owners know them; no setting can change them. */
const FIXED_RULES: { label: string; hint: string }[] = [
  {
    label: `Offline permission lasts ${COUNTER_OFFLINE_RULES.permissionHours} hours`,
    hint: "Counted from the counter's last successful online renewal. It can't be renewed while offline.",
  },
  {
    label: `Stock at most ${COUNTER_OFFLINE_RULES.snapshotFreshnessMinutes} minutes old`,
    hint: "The counter's last stock update must be this recent when the outage starts, or it can't sell offline.",
  },
  {
    label: "Ordinary items only",
    hint: "No prescription or controlled items, and no discounts or price overrides. Refunds wait until back online.",
  },
  {
    label: "Cash, plus card through a terminal if allowed",
    hint: "Including split tender. No mobile wallets or customer credit offline.",
  },
];

/**
 * Settings › Offline selling, top of the page (UI1 Phase 5, #205): the branch switch, its backup
 * counter and whether it could sell offline right now, then the fixed rules.
 */
export function OfflinePolicyCard({ onSaved }: { onSaved?: () => void }) {
  const { branchId } = useAuth();
  return branchId ? (
    <OfflinePolicy key={branchId} branchId={branchId} onSaved={onSaved} />
  ) : (
    <p className={sf.muted}>Choose a branch to manage its offline selling.</p>
  );
}

function OfflinePolicy({ branchId, onSaved }: { branchId: string; onSaved?: () => void }) {
  const policy = useCounterPolicy(branchId, { onSaved: () => onSaved?.() });
  const [card, setCard] = useState<OfflineCounterCardView | null>(null);

  useEffect(() => {
    let cancelled = false;
    // The backup counter's state is extra detail; the switch works without it.
    apiJson<OfflineCounterCardView>("/terminals/offline-counter").then(
      (result) => {
        if (!cancelled) setCard(result);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [branchId, policy.saved?.version]);

  const { view, saved } = policy;
  if (!view || !saved) {
    return policy.error ? <Alert variant="error">{policy.error}</Alert> : <p className={sf.muted}>Loading…</p>;
  }
  const p = view.policy;
  const disabled = !view.canEdit || policy.saving;
  const changes = p.offlineEnabled !== saved.policy.offlineEnabled ? ["offline selling"] : [];
  const backup = card ? backupCounterState(card, p.offlineEnabled) : null;

  return (
    <>
      {policy.error ? <Alert variant="error">{policy.error}</Alert> : null}
      {policy.justSaved && changes.length === 0 ? (
        <Alert variant="success">Offline selling saved.</Alert>
      ) : null}

      <SettingsSection
        title={`Offline selling — ${view.branchName}`}
        description="Applies to counters after their next sync. Turning it off can't instantly revoke permission already saved on a disconnected counter; that permission still ends at its expiry."
      >
        <SettingsRow
          label="Offline selling"
          hint="One prepared counter keeps selling through an internet outage. Turning it off never stops online selling."
        >
          <SettingsToggle
            checked={p.offlineEnabled}
            onChange={(enabled) =>
              policy.edit({
                ...p,
                offlineEnabled: enabled,
                offlineExternalCardEnabled: enabled && p.offlineExternalCardEnabled,
              })
            }
            label="Allow offline selling for this branch"
            disabled={disabled}
          />
        </SettingsRow>
        <SettingsRow
          label="Backup counter"
          hint="Turning offline selling on doesn't pick the counter: one is assigned in Counters and then activated at that computer."
        >
          <span>{backup?.counter ?? "None chosen yet"}</span>
          <Link href="/settings/counters">Change</Link>
        </SettingsRow>
        {backup ? (
          <SettingsRow
            label="Ready now"
            hint="Renewed at every sync while the counter is online"
            warning={backup.tone === "ok" ? undefined : backup.detail}
          >
            <span>{backup.answer}</span>
          </SettingsRow>
        ) : null}
        {p.offlineEnabled ? (
          <SettingsRow label="Card offline" hint="Whether a card through a terminal is allowed offline">
            <Link href="/settings/payments">{p.offlineExternalCardEnabled ? "Allowed" : "Not allowed"} · Payments</Link>
          </SettingsRow>
        ) : null}
      </SettingsSection>

      <SettingsSection title="What a counter can do offline" description="Fixed for safety; not a setting.">
        {FIXED_RULES.map((rule) => (
          <SettingsRow key={rule.label} label={rule.label} hint={rule.hint}>
            <span className={sf.toggleWord}>Fixed</span>
          </SettingsRow>
        ))}
      </SettingsSection>

      {view.canEdit ? (
        <SaveBar changes={changes} saving={policy.saving} onSave={() => void policy.save()} onDiscard={policy.discard} />
      ) : null}
    </>
  );
}
