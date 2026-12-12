/**
 * What the payment and credit dialogs would send, worked out in whole cents so 0.1 + 0.2 never
 * misleads a cashier. Each returns the request or the reason it can't be sent yet.
 */

const MONEY = /^\d{1,9}(\.\d{1,2})?$/;

/** Cents in a typed amount like "1,500" or "1500.5", or null when it isn't one. */
export function toCents(raw: string): number | null {
  const clean = raw.replace(/[,\s]/g, "");
  if (!MONEY.test(clean)) return null;
  const [whole, part = ""] = clean.split(".");
  return Number(whole) * 100 + Number(part.padEnd(2, "0"));
}

export function fromCents(cents: number): string {
  return (cents / 100).toFixed(2);
}

export type UnpaidSale = { id: string; invoiceNo: string; unpaidAmount: string };

export type PaymentPlan =
  | { amount: string; allocations?: { saleId: string; amount: string }[] }
  | { problem: string };

/**
 * The payment to post. "oldest" sends the amount alone and the server pays the oldest sales
 * first. "choose" sends what was typed against each sale, and the amount is their sum.
 */
export function paymentPlan(
  mode: "oldest" | "choose",
  amountRaw: string,
  owes: string,
  sales: UnpaidSale[],
  chosen: Record<string, string>,
): PaymentPlan {
  const owedCents = toCents(owes) ?? 0;
  if (owedCents <= 0) return { problem: "They owe nothing on credit." };

  if (mode === "oldest") {
    const cents = toCents(amountRaw);
    if (!amountRaw.trim() || cents === null || cents <= 0) return { problem: "Enter the amount they're paying." };
    if (cents > owedCents) return { problem: `That's more than the ${fromCents(owedCents)} they owe.` };
    return { amount: fromCents(cents) };
  }

  const allocations: { saleId: string; amount: string }[] = [];
  let total = 0;
  for (const sale of sales) {
    const raw = chosen[sale.id]?.trim();
    if (!raw) continue;
    const cents = toCents(raw);
    if (cents === null) return { problem: `Check the amount for ${sale.invoiceNo}.` };
    if (cents === 0) continue;
    const left = toCents(sale.unpaidAmount) ?? 0;
    if (cents > left) return { problem: `${sale.invoiceNo} has ${fromCents(left)} left to pay.` };
    allocations.push({ saleId: sale.id, amount: fromCents(cents) });
    total += cents;
  }
  if (allocations.length === 0) return { problem: "Enter an amount against at least one sale." };
  return { amount: fromCents(total), allocations };
}

export type CreditPlan = { creditAllowed: boolean; creditLimit: string | null } | { problem: string };

/** Credit on or off, and the most they may owe. A blank limit means no limit. */
export function creditPlan(allowed: boolean, limitRaw: string): CreditPlan {
  if (!allowed) return { creditAllowed: false, creditLimit: null };
  if (!limitRaw.trim()) return { creditAllowed: true, creditLimit: null };
  const cents = toCents(limitRaw);
  if (cents === null) return { problem: "Enter the limit as an amount, like 25000." };
  return { creditAllowed: true, creditLimit: fromCents(cents) };
}
