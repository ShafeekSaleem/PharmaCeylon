"use client";

import { useEffect, useState } from "react";
import type { LoyaltyMemberSummary, LoyaltyTierView } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { FormField, Modal, ModalButton, ModalFooter } from "@/components/ui";
import { loyaltyApi } from "./loyalty-api";
import css from "./loyalty.module.css";

/** `YYYY-MM-DD` for a date input, in local time. */
function dateInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** The last moment of the chosen day, local time, as the API's `until`. */
export function untilFromDate(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = new Date(`${value}T23:59:59`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/**
 * C1 #397: the owner sets a member's tier by hand, with a reason and an end date. After the end
 * date the nightly check decides again. Saved in tier history and the audit log.
 */
export function TierOverrideDialog({
  open,
  customerId,
  customerName,
  member,
  tiers,
  onClose,
  onDone,
}: {
  open: boolean;
  customerId: string;
  customerName: string;
  member: LoyaltyMemberSummary;
  tiers: LoyaltyTierView[];
  onClose: () => void;
  onDone: (member: LoyaltyMemberSummary) => void;
}) {
  const [tierId, setTierId] = useState("");
  const [until, setUntil] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTierId(member.override?.tier.id ?? "");
    setUntil(member.override?.until ? dateInput(new Date(member.override.until)) : "");
    setReason(member.override?.reason ?? "");
    setError(null);
  }, [open, member]);

  const untilIso = untilFromDate(until);
  const ready = tierId !== "" && untilIso !== null && reason.trim().length >= 3;
  const chosen = tiers.find((t) => t.id === tierId);

  async function run(action: () => Promise<LoyaltyMemberSummary>) {
    setSaving(true);
    setError(null);
    try {
      onDone(await action());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't change the tier.");
    } finally {
      setSaving(false);
    }
  }

  const now = member.tier?.name ?? "No tier";
  return (
    <Modal
      open={open}
      onClose={onClose}
      canDismiss={!saving}
      title="Change tier"
      description={`${customerName} · ${now} now${member.override ? ", set by the owner" : ", by 12-month spend"}`}
      footer={
        <ModalFooter>
          {member.override ? (
            <ModalButton variant="danger" onClick={() => run(() => loyaltyApi.endTier(customerId))} disabled={saving}>
              End the owner&apos;s tier now
            </ModalButton>
          ) : null}
          <ModalButton onClick={onClose} disabled={saving}>
            Cancel
          </ModalButton>
          <ModalButton
            variant="primary"
            loading={saving}
            disabled={!ready}
            onClick={() =>
              run(() => loyaltyApi.setTier(customerId, { tierId, reason: reason.trim(), until: untilIso! }))
            }
          >
            {chosen && untilIso ? `Set ${chosen.name} until ${until}` : "Set tier"}
          </ModalButton>
        </ModalFooter>
      }
    >
      <div className={css.form}>
        {error ? <Alert variant="error">{error}</Alert> : null}
        <div>
          <div className={css.readValue}>New tier</div>
          <div className={css.segment} role="group" aria-label="New tier" style={{ marginTop: "0.35rem" }}>
            {tiers.map((t) => (
              <button key={t.id} type="button" aria-pressed={tierId === t.id} onClick={() => setTierId(t.id)}>
                {t.name}
              </button>
            ))}
          </div>
        </div>
        <FormField
          label="Until"
          type="date"
          required
          hint="Within 24 months. After that, the nightly check decides again."
          value={until}
          onChange={(e) => setUntil(e.target.value)}
        />
        <FormField
          as="textarea"
          label="Reason"
          required
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={3}
        />
        <Alert variant="warning">Only the owner can change a tier. It is saved in tier history and the audit log.</Alert>
      </div>
    </Modal>
  );
}
