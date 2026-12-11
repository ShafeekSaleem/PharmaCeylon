import type { LoyaltyTierRef } from "@pharmaceylon/shared";
import { tierTone } from "./loyalty-display";
import css from "./loyalty.module.css";

const TONE_CLASS = { 1: css.tone1, 2: css.tone2, 3: css.tone3, 4: css.tone4 } as const;

/** A member's tier as a coloured pill; nothing for a customer with no tier. */
export function TierBadge({ tier, large }: { tier: LoyaltyTierRef | null | undefined; large?: boolean }) {
  if (!tier) return null;
  const cls = [css.tier, TONE_CLASS[tierTone(tier.rank)], large ? css.large : ""].filter(Boolean).join(" ");
  return <span className={cls}>{tier.name}</span>;
}
