import type { LoyaltySettings } from "@pharmaceylon/shared";

/** C1 #397: saved settings as the API returns them, for the loyalty settings specs. */
export const SETTINGS: LoyaltySettings = {
  enabled: false,
  pointsPerSpendUnit: 1,
  spendUnit: "100.00",
  pointValue: "1.00",
  expiryMonths: 12,
  minRedeemPoints: 100,
  maxRedeemPercent: 50,
  earnRetail: true,
  earnOtc: true,
  earnPrescriptionOnly: false,
  earnControlled: false,
  creditEarnsWhenPaid: true,
  smsCodeLength: 6,
  smsCodeTtlSeconds: 300,
  smsCodeMaxAttempts: 5,
  smsProvider: null,
  updatedAt: null,
  consentText: "I agree.",
  tiers: [
    { id: "t0", rank: 0, name: "Member", qualifyingSpend: "0.00", minVisits: 0, earnMultiplier: "1.00", memberDiscountPercent: "0.00", freeDelivery: false, priority: false },
    { id: "t1", rank: 1, name: "Silver", qualifyingSpend: "25000.00", minVisits: 0, earnMultiplier: "1.25", memberDiscountPercent: "0.00", freeDelivery: false, priority: false },
    { id: "t2", rank: 2, name: "Gold", qualifyingSpend: "75000.00", minVisits: 4, earnMultiplier: "1.50", memberDiscountPercent: "0.00", freeDelivery: true, priority: true },
  ],
};
