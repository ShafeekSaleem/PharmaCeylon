import { render, screen } from "@testing-library/react";
import type { LoyaltyMemberSummary, LoyaltyTierView } from "@pharmaceylon/shared";
import { MemberPerks } from "./member-perks";

const SILVER = {
  id: "t-silver",
  name: "Silver",
  rank: 1,
  earnMultiplier: "1.25",
  memberDiscountPercent: "5.00",
  freeDelivery: false,
  priority: false,
} as LoyaltyTierView;

function show(perks: LoyaltyMemberSummary["perks"]) {
  const member = {
    tier: { id: "t", name: "Theirs", rank: 0 },
    perks,
    nextTier: { tier: { id: "t-silver", name: "Silver", rank: 1 }, spendLeft: "5000.00", visitsLeft: 0 },
  } as LoyaltyMemberSummary;
  render(<MemberPerks member={member} tiers={[SILVER]} />);
}

it("says what the next tier adds", () => {
  show({ earnMultiplier: "1.00", memberDiscountPercent: "0.00", freeDelivery: false, priority: false });
  expect(screen.getByText("Silver adds: 5% off retail items, Earns 1.25x points.")).toBeInTheDocument();
});

it("leaves that out when a tier set by hand already gives more", () => {
  show({ earnMultiplier: "2.00", memberDiscountPercent: "10.00", freeDelivery: true, priority: true });
  expect(screen.getByText("Earns 2x")).toBeInTheDocument();
  expect(screen.queryByText(/adds:/)).toBeNull();
});
