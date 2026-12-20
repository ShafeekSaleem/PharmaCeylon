import type {
  CustomerLoyaltyResponse,
  LoyaltyLedgerItem,
  LoyaltyMemberSummary,
} from "@pharmaceylon/shared";
import {
  customerSearchHint,
  customerSearchOf,
  expiringLine,
  ledgerDetails,
  ledgerKindWord,
  maskPhone,
  memberSinceLine,
  membershipNote,
  pointsText,
  progressLine,
  progressPercent,
  signedPoints,
  spendLine,
  tierPointsLine,
} from "./loyalty";

const gold = { id: "t3", name: "Gold", rank: 2 };
const platinum = { id: "t4", name: "Platinum", rank: 3 };

function member(overrides: Partial<LoyaltyMemberSummary> = {}): LoyaltyMemberSummary {
  return {
    memberId: "m1",
    customerId: "c1",
    status: "active",
    enrolledAt: "2026-11-18T12:00:00.000Z",
    consentAt: "2026-11-18T12:00:00.000Z",
    leftAt: null,
    tier: gold,
    reachedTier: gold,
    tierSince: "2026-12-01T12:00:00.000Z",
    tierHeldUntil: null,
    override: null,
    perks: {
      earnMultiplier: "1.50",
      memberDiscountPercent: "5.00",
      freeDelivery: true,
      priority: false,
    },
    pointsBalance: 1240,
    pointsValue: "124.00",
    expiringSoon: null,
    qualifyingSpend: "80000.00",
    qualifyingVisits: 9,
    averageBasket: "8888.89",
    nextTier: { tier: platinum, spendLeft: "120000.00", visitsLeft: 0 },
    consent: { text: "I agree", takenBy: null, branch: { id: "b1", name: "Kandy" } },
    ...overrides,
  };
}

function loyalty(overrides: Partial<CustomerLoyaltyResponse> = {}): CustomerLoyaltyResponse {
  return {
    programEnabled: true,
    consentText: "I agree",
    hasMobile: true,
    member: member(),
    ...overrides,
  };
}

describe("loyalty lookup", () => {
  it("tells a phone number from a name, and sends the phone as typed", () => {
    expect(customerSearchOf("071 482 0937")).toEqual({ by: "phone", text: "071 482 0937" });
    expect(customerSearchOf("  +94   71 482 0937 ")).toEqual({
      by: "phone",
      text: "+94 71 482 0937",
    });
    expect(customerSearchOf("0714820")).toEqual({ by: "phone", text: "0714820" });
    expect(customerSearchOf("071482")).toBeNull();
    expect(customerSearchOf("Ruwan")).toEqual({ by: "name", text: "Ruwan" });
    expect(customerSearchOf("  Ru ")).toEqual({ by: "name", text: "Ru" });
    expect(customerSearchOf("R")).toBeNull();
    expect(customerSearchOf("   ")).toBeNull();
  });

  it("explains what to type", () => {
    expect(customerSearchHint(null, "")).toBe("Type a customer's phone number or name.");
    expect(customerSearchHint(null, "0714")).toBe("Type at least 7 digits of the phone number.");
    expect(customerSearchHint(null, "R")).toBe("Type at least 2 letters of the name.");
    expect(customerSearchHint({ by: "name", text: "Ruwan" }, "Ruwan")).toBeNull();
  });

  it("hides a phone but for the last three digits", () => {
    expect(maskPhone("0714820123")).toBe("07•••••123");
    expect(maskPhone("+94 71 482 0123")).toBe("94••••••123");
    expect(maskPhone("4820123")).toBe("••••123");
    expect(maskPhone("123")).toBe("•••");
    expect(maskPhone(null)).toBeNull();
    expect(maskPhone("  ")).toBeNull();
  });

  it("writes points", () => {
    expect(pointsText(1)).toBe("1 point");
    expect(pointsText(1240)).toBe("1,240 points");
    expect(pointsText(1234567)).toBe("1,234,567 points");
    expect(signedPoints(87)).toBe("+87");
    expect(signedPoints(-1500)).toBe("−1,500");
  });

  it("reads the tier, points and their worth", () => {
    expect(tierPointsLine(member())).toBe("Gold · 1,240 points (worth LKR 124.00)");
    expect(tierPointsLine(member({ tier: null, pointsBalance: 0, pointsValue: "0.00" }))).toBe(
      "Member · 0 points (worth LKR 0.00)",
    );
    expect(
      tierPointsLine(member({ status: "left", tier: null, pointsBalance: 1, pointsValue: "0.10" })),
    ).toBe("Former member · 1 point (worth LKR 0.10)");
  });

  it("says when points start to expire", () => {
    expect(expiringLine(member())).toBeNull();
    expect(
      expiringLine(member({ expiringSoon: { points: 300, firstOn: "2027-01-03T12:00:00.000Z" } })),
    ).toBe("300 points expire from 3 Jan");
    expect(
      expiringLine(member({ expiringSoon: { points: 1, firstOn: "2027-01-03T12:00:00.000Z" } })),
    ).toBe("1 point expires from 3 Jan");
  });

  it("shows progress to the next tier", () => {
    expect(progressLine(member())).toBe("To Platinum: LKR 120,000.00 more spend");
    expect(progressPercent(member())).toBe(40);
    expect(
      progressLine(member({ nextTier: { tier: platinum, spendLeft: "500.00", visitsLeft: 2 } })),
    ).toBe("To Platinum: LKR 500.00 more spend and 2 more visits");
    expect(
      progressLine(member({ nextTier: { tier: platinum, spendLeft: "0.00", visitsLeft: 1 } })),
    ).toBe("To Platinum: LKR 0.00 more spend and 1 more visit");
    expect(
      progressPercent(member({ nextTier: { tier: platinum, spendLeft: "0.00", visitsLeft: 1 } })),
    ).toBe(100);
    expect(progressLine(member({ tier: platinum, nextTier: null }))).toBe("On the top tier");
    expect(progressPercent(member({ tier: platinum, nextTier: null }))).toBeNull();
    expect(progressLine(member({ tier: null, nextTier: null }))).toBeNull();
    expect(progressLine(member({ status: "left", tier: null, nextTier: null }))).toBeNull();
  });

  it("says since when and where they joined, and their year's spend", () => {
    expect(memberSinceLine(member())).toBe("Member since 18 Nov 2026 · joined at Kandy");
    expect(memberSinceLine(member({ consent: undefined }))).toBe("Member since 18 Nov 2026");
    expect(spendLine(member())).toBe("Spent LKR 80,000.00 and 9 visits in the last 12 months");
    expect(spendLine(member({ qualifyingVisits: 1 }))).toBe(
      "Spent LKR 80,000.00 and 1 visit in the last 12 months",
    );
  });

  it("explains a customer who isn't an active member, or a programme that is off", () => {
    expect(membershipNote(loyalty())).toBeNull();
    expect(membershipNote(loyalty({ member: null }))).toBe(
      "Not a member yet. Signing up is done at the counter.",
    );
    expect(membershipNote(loyalty({ member: null, programEnabled: false }))).toBe(
      "Not a member. The rewards programme is off in Settings.",
    );
    expect(
      membershipNote(
        loyalty({
          member: member({ status: "left", leftAt: "2026-12-03T12:00:00.000Z", tier: null }),
        }),
      ),
    ).toBe("Left the rewards programme on 3 Dec 2026.");
    expect(membershipNote(loyalty({ programEnabled: false }))).toBe(
      "The rewards programme is off in Settings, so no points are earned or spent now.",
    );
  });

  it("reads a points row", () => {
    const row: LoyaltyLedgerItem = {
      id: "l1",
      kind: "earn",
      points: 87,
      remainingPoints: 87,
      occurredAt: "2026-12-18T12:00:00.000Z",
      expiresAt: "2027-12-18T12:00:00.000Z",
      sale: { id: "s1", invoiceNo: "KDY-0001234" },
      branch: { id: "b1", name: "Kandy" },
      actor: { id: "u1", fullName: "Nimal" },
      reason: null,
    };
    expect(ledgerKindWord("earn")).toBe("Earned");
    expect(ledgerKindWord("redeem_reversal")).toBe("Given back");
    expect(ledgerDetails(row)).toBe("18 Dec · Kandy · KDY-0001234");
    expect(
      ledgerDetails({
        ...row,
        kind: "adjust",
        points: -50,
        sale: null,
        reason: "Duplicate sale",
      }),
    ).toBe("18 Dec · Kandy · Duplicate sale");
    expect(ledgerDetails({ ...row, kind: "expire", sale: null, branch: null, reason: "x" })).toBe(
      "18 Dec",
    );
  });
});
