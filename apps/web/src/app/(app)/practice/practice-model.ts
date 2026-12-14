import type { PracticeView } from "@/lib/practice-api";

export const THINGS_TO_TRY = [
  "Sell 3 items and pay by card",
  "Refund one item and approve the refund",
  "Sell a prescription item and record the prescription",
  "Close the shift and count the drawer",
  "Receive a delivery with one damaged box",
];

/** What the cards say is inside, from the real counts. */
export function insideList(
  practice: NonNullable<PracticeView["practice"]>,
): string[] {
  return [
    `${practice.products} sample products with stock, batches and expiry dates, a few close to expiry or running low`,
    "Two sample suppliers to order from and receive deliveries",
    `${practice.customers} sample customers, some already owing on credit`,
    "Your real staff, so they practise with their own sign-in",
  ];
}

export function usedByText(n: number): string {
  return `used by ${n} ${n === 1 ? "person" : "people"}`;
}
