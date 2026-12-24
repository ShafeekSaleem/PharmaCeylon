import type { LoyaltyMemberSummary } from "@pharmaceylon/shared";
import { formatMoney } from "../utils";
import { progressPercent } from "./loyalty-display";
import css from "./loyalty.module.css";

/** How far the next tier is, by spend and visits, as a line and a bar. For managers and the owner. */
export function TierProgress({ member }: { member: LoyaltyMemberSummary }) {
  const next = member.nextTier;
  if (!next) return <p className={css.note}>On the top tier.</p>;
  const percent = progressPercent(member.qualifyingSpend, next.spendLeft);
  const needs = [
    Number(next.spendLeft) > 0 ? `${formatMoney(next.spendLeft)} more spend` : null,
    next.visitsLeft > 0 ? `${next.visitsLeft} more ${next.visitsLeft === 1 ? "visit" : "visits"}` : null,
  ].filter(Boolean);
  return (
    <div className={css.progress}>
      <div className={css.progressLabel}>
        <span>
          {needs.join(" and ") || "Next sale"} to {next.tier.name}
        </span>
        <span className={css.progressPercent}>{percent}%</span>
      </div>
      <div
        className={css.progressTrack}
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-label={`Progress to ${next.tier.name}`}
      >
        <div className={css.progressFill} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}
