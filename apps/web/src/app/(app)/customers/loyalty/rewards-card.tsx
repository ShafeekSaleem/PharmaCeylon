"use client";

import type { CustomerLoyaltyResponse } from "@pharmaceylon/shared";
import { formatDayMonth } from "@pharmaceylon/shared";
import { IconCheck, IconGift } from "@/components/icons";
import { ActionButton } from "@/components/ui";
import { formatDate } from "../utils";
import { formatPoints, perksLine } from "./loyalty-display";
import { TierBadge } from "./tier-badge";
import { TierProgress } from "./tier-progress";
import css from "./loyalty.module.css";

/**
 * Rewards beside a customer's record: their tier, what it gives them and how far the next one is,
 * or how to join. `null` handlers hide what the person signed in may not do.
 */
export function RewardsCard({
  loyalty,
  seesSpend,
  onJoin,
  onAdjust,
  onChangeTier,
}: {
  loyalty: CustomerLoyaltyResponse;
  /** The 12-month spend behind a tier is for managers and the owner. */
  seesSpend: boolean;
  onJoin: (() => void) | null;
  onAdjust: (() => void) | null;
  onChangeTier: (() => void) | null;
}) {
  const { member } = loyalty;

  if (!member || member.status === "left") {
    return (
      <section className={css.card} aria-label="Rewards">
        <h2 className={css.cardTitle}>Rewards</h2>
        <p className={css.cardText}>
          {member?.leftAt
            ? `Left rewards on ${formatDate(member.leftAt)}. Their points history is kept.`
            : loyalty.programEnabled
              ? "Not a member yet. Points start from their next sale after they join."
              : "Rewards are switched off in Settings."}
        </p>
        {onJoin ? (
          <div className={css.cardActions}>
            <ActionButton icon={<IconGift size={15} />} onClick={onJoin}>
              {member ? "Join again" : "Join rewards"}
            </ActionButton>
          </div>
        ) : null}
      </section>
    );
  }

  const perks = member.perks ? perksLine(member.perks) : [];
  return (
    <section className={css.card} aria-label="Rewards">
      <div className={css.cardHead}>
        <h2 className={css.cardTitle}>Rewards</h2>
        <TierBadge tier={member.tier} large />
      </div>
      {seesSpend ? <TierProgress member={member} /> : null}
      {member.expiringSoon ? (
        <p className={css.expiring}>
          {formatPoints(member.expiringSoon.points)} expire from {formatDayMonth(member.expiringSoon.firstOn)}. Mention it
          at their next visit.
        </p>
      ) : null}
      {perks.length > 0 ? (
        <ul className={css.perks} aria-label="Perks">
          {perks.map((perk) => (
            <li key={perk}>
              <IconCheck size={14} />
              {perk}
            </li>
          ))}
        </ul>
      ) : null}
      <p className={css.note}>
        Member since {formatDate(member.enrolledAt)}
        {member.tier && member.tierSince ? `, ${member.tier.name} since ${formatDate(member.tierSince)}` : ""}
      </p>
      {member.override ? (
        <p className={css.note}>
          Set by the owner{member.override.until ? ` until ${formatDate(member.override.until)}` : ""}:{" "}
          {member.override.reason}
        </p>
      ) : null}
      {onAdjust || onChangeTier ? (
        <div className={css.cardActions}>
          {onAdjust ? (
            <ActionButton variant="secondary" onClick={onAdjust}>
              Adjust points
            </ActionButton>
          ) : null}
          {onChangeTier ? (
            <ActionButton variant="secondary" onClick={onChangeTier}>
              Change tier
            </ActionButton>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
