import type { LoyaltyReport } from "@pharmaceylon/shared";

const silver = { id: "t2", name: "Silver", rank: 1 };
const gold = { id: "t3", name: "Gold", rank: 2 };

/** C1 #397 phase 6: one loyalty report for the report section's and the dashboard card's specs. */
export const loyaltyReport: LoyaltyReport = {
  from: "2026-11-11T00:00:00.000Z",
  to: "2026-12-11T00:00:00.000Z",
  members: { active: 1240, joined: 38, left: 2 },
  byTier: [
    { tier: { id: "t1", name: "Member", rank: 0 }, members: 900 },
    { tier: silver, members: 250 },
    { tier: gold, members: 90 },
  ],
  points: { earned: 5200, redeemed: 1800, expired: 300, reversed: 40, adjusted: 0 },
  outstanding: { points: 48_500, value: "48500.00" },
  memberSales: { count: 410, eligibleSpend: "820000.00" },
  byMonth: [
    { month: "2026-07", earned: 3000, used: 900, expired: 0 },
    { month: "2026-08", earned: 3500, used: 1200, expired: 100 },
    { month: "2026-09", earned: 4000, used: 1500, expired: 0 },
    { month: "2026-10", earned: 4200, used: 1600, expired: 200 },
    { month: "2026-11", earned: 4800, used: 1700, expired: 0 },
    { month: "2026-12", earned: 1900, used: 600, expired: 100 },
  ],
  tierMovements: {
    up: 1,
    down: 1,
    items: [
      {
        customerId: "c1",
        customerName: "Nimal Perera",
        from: silver,
        to: gold,
        direction: "up",
        reason: "upgrade",
        note: null,
        occurredAt: "2026-12-05T04:00:00.000Z",
      },
      {
        customerId: "c2",
        customerName: "Kumari Silva",
        from: gold,
        to: silver,
        direction: "down",
        reason: "override",
        note: "Moved back after a refund",
        occurredAt: "2026-12-01T04:00:00.000Z",
      },
    ],
  },
  salesShare: { allSales: "2000000.00", memberSales: "820000.00" },
  basketByTier: [
    { tier: null, walkIn: true, sales: 1200, average: "980.00" },
    { tier: silver, walkIn: false, sales: 300, average: "1850.00" },
    { tier: gold, walkIn: false, sales: 110, average: "2600.00" },
  ],
  byBranch: [
    { branch: { id: "b1", name: "Kandy" }, earned: 3200, used: 1100 },
    { branch: { id: "b2", name: "Colombo 7" }, earned: 2000, used: 700 },
  ],
  lapsing: { days: 90, total: 64, byBranch: [{ branch: { id: "b1", name: "Kandy" }, members: 40 }, { branch: { id: "b2", name: "Colombo 7" }, members: 24 }] },
  expiringSoon: { days: 30, members: 12, points: 1500 },
};
