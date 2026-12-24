"use client";

import { useEffect, useState } from "react";
import type { LoyaltyMemberSummary } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import { IconGift, IconReceipt, IconRefresh, IconTrophy } from "@/components/icons";
import { FormField, Modal, ModalButton, ModalFooter } from "@/components/ui";
import { formatMoney } from "../utils";
import { loyaltyApi } from "./loyalty-api";
import { formatPoints } from "./loyalty-display";
import css from "./loyalty.module.css";

/**
 * Take a customer out of rewards at their own request, which the joining words promise they can
 * ask for at any time. Their points and tier end at once; what they bought and owe stays.
 */
export function LeaveDialog({
  open,
  customerId,
  customerName,
  member,
  onClose,
  onLeft,
}: {
  open: boolean;
  customerId: string;
  customerName: string;
  member: LoyaltyMemberSummary;
  onClose: () => void;
  onLeft: (member: LoyaltyMemberSummary) => void;
}) {
  const [reason, setReason] = useState("");
  const [asked, setAsked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setReason("");
      setAsked(false);
      setError(null);
    }
  }, [open]);

  async function leave() {
    setSaving(true);
    setError(null);
    try {
      onLeft(await loyaltyApi.leave(customerId, reason.trim() || undefined));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't take them out of rewards.");
    } finally {
      setSaving(false);
    }
  }

  const tier = member.tier?.name;
  return (
    <Modal
      open={open}
      onClose={onClose}
      canDismiss={!saving}
      size="sm"
      title="Leave rewards"
      description={[customerName, [tier, formatPoints(member.pointsBalance)].filter(Boolean).join(", ")].join(" · ")}
      footer={
        <ModalFooter>
          <ModalButton onClick={onClose} disabled={saving}>
            Cancel
          </ModalButton>
          <ModalButton variant="danger" onClick={leave} loading={saving} disabled={!asked}>
            Leave rewards
          </ModalButton>
        </ModalFooter>
      }
    >
      <div className={css.form}>
        {error ? <Alert variant="error">{error}</Alert> : null}
        <ul className={css.effects}>
          <li>
            <IconGift size={16} />
            {member.pointsBalance > 0 ? (
              <span>
                They lose <b>{formatPoints(member.pointsBalance)}</b>, worth {formatMoney(member.pointsValue)}.
              </span>
            ) : (
              <span>They have no points to lose.</span>
            )}
          </li>
          <li>
            <IconTrophy size={16} />
            <span>{tier ? `${tier} and its perks end today.` : "Their perks end today."}</span>
          </li>
          <li>
            <IconReceipt size={16} />
            <span>Purchases, prescriptions and what they owe stay.</span>
          </li>
          <li>
            <IconRefresh size={16} />
            <span>They can join again later, starting from 0 pts.</span>
          </li>
        </ul>
        <FormField
          label="Reason (optional)"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={500}
          disabled={saving}
        />
        <label className={css.check}>
          <input type="checkbox" checked={asked} onChange={(e) => setAsked(e.target.checked)} disabled={saving} />
          The customer asked to leave
        </label>
      </div>
    </Modal>
  );
}
