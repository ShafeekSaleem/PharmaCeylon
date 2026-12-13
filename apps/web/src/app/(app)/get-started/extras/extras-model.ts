import { DISPLAY_LOCALE, type LoyaltySettings } from "@pharmaceylon/shared";
import type { NotificationPreferences } from "@/lib/notifications-client";

/** What each optional extra starts with, in the words of the OB1 "Optional extras" board. */
const n = (value: number | string) =>
  Number(value).toLocaleString(DISPLAY_LOCALE);

export function loyaltyRows(s: LoyaltySettings): string[] {
  const rows = [
    `${n(s.pointsPerSpendUnit)} ${Number(s.pointsPerSpendUnit) === 1 ? "point" : "points"} for every LKR ${n(s.spendUnit)} spent`,
    `1 point is worth LKR ${n(s.pointValue)}`,
    `Points expire after ${n(s.expiryMonths)} months`,
  ];
  const excluded = [
    s.earnPrescriptionOnly ? null : "prescription",
    s.earnControlled ? null : "controlled",
  ].filter(Boolean);
  if (excluded.length)
    rows.push(`Not earned on ${excluded.join(" or ")} items`);
  return rows;
}

const CATEGORY_LABELS: Record<string, string> = {
  inventory: "stock",
  expiry: "expiry",
  purchasing: "purchasing",
  transfers: "transfers",
  stocktakes: "stocktakes",
  sales: "sales",
  compliance: "compliance",
  system: "system",
};

export function emailRows(p: NotificationPreferences): string[] {
  const categories = p.emailCategories.map((c) => CATEGORY_LABELS[c] ?? c);
  return [
    categories.length === 0
      ? "You: alerts in the app only"
      : categories.length >= Object.keys(CATEGORY_LABELS).length - 2
        ? "You: critical alerts by email and in the app"
        : `You: critical ${categories.join(", ")} alerts by email and in the app`,
    p.emailDigestEnabled
      ? p.emailDigestFrequency === "weekly"
        ? "Weekly summary email, Mondays at 07:00"
        : `Daily summary email at ${p.emailDigestTime}`
      : "Daily summary email at 20:00, off",
    p.desktopBannerEnabled
      ? "Counter banner for new critical alerts"
      : "No banner on the counter",
  ];
}
