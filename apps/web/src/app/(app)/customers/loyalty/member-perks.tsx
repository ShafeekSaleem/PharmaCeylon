import type { ReactNode } from "react";
import type { LoyaltyMemberSummary, LoyaltyTierView } from "@pharmaceylon/shared";
import { IconGift, IconTag, IconTruck, IconUsers } from "@/components/icons";
import { perkList, perksLine, type PerkKey } from "./loyalty-display";
import { TierBadge } from "./tier-badge";
import recordCss from "../customers.module.css";
import css from "./loyalty.module.css";

const ICONS: Record<PerkKey, ReactNode> = {
  discount: <IconTag size={16} />,
  delivery: <IconTruck size={16} />,
  points: <IconGift size={16} />,
  priority: <IconUsers size={16} />,
};

/**
 * What the member's tier entitles them to, for staff to act on. Every perk is listed, the ones
 * they don't have too, so "do I get free delivery?" has an answer either way.
 */
export function MemberPerks({
  member,
  tiers = [],
}: {
  member: LoyaltyMemberSummary;
  /** With the pharmacy's tiers, says what the next one adds. */
  tiers?: readonly LoyaltyTierView[];
}) {
  if (!member.perks) return null;
  const now = new Set(perksLine(member.perks));
  const next = tiers.find((tier) => tier.id === member.nextTier?.tier.id);
  const gains = next ? perksLine(next).filter((perk) => !now.has(perk)) : [];
  return (
    <section className={recordCss.box} aria-label="What they get">
      <div className={recordCss.sectionHead}>
        <h3 className={recordCss.sectionTitle}>What they get</h3>
        <TierBadge tier={member.tier} />
      </div>
      <ul className={css.perks}>
        {perkList(member.perks).map((perk) => (
          <li key={perk.key} className={perk.included ? css.perk : css.perkOff}>
            <span className={css.perkIcon} aria-hidden>
              {ICONS[perk.key]}
            </span>
            <span className={css.perkText}>
              <span className={css.perkLabel}>{perk.label}</span>
              <span className={css.perkValue}>{perk.value}</span>
            </span>
          </li>
        ))}
      </ul>
      {next && gains.length > 0 ? (
        <p className={css.perksNext}>
          {next.name} adds: {gains.join(", ")}.
        </p>
      ) : null}
    </section>
  );
}
