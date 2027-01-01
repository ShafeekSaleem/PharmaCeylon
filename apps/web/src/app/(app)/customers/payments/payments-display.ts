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

/** What is left to pay across some sales. */
export function leftToPay(sales: UnpaidSale[]): string {
  return fromCents(sales.reduce((sum, sale) => sum + (toCents(sale.unpaidAmount) ?? 0), 0));
}

/**
 * The payment to post. "oldest" sends the amount alone and the server pays the oldest sales
 * first. "choose" shares the amount over the chosen sales only, oldest first, each filled before
 * the next. `sales` comes oldest first.
 */
export function paymentPlan(
  mode: "oldest" | "choose",
  amountRaw: string,
  owes: string,
  sales: UnpaidSale[],
  chosen: ReadonlySet<string>,
): PaymentPlan {
  const owedCents = toCents(owes) ?? 0;
  if (owedCents <= 0) return { problem: "They owe nothing on credit." };

  const picked = sales.filter((sale) => chosen.has(sale.id));
  if (mode === "choose" && picked.length === 0) return { problem: "Choose at least one sale." };

  const cents = toCents(amountRaw);
  if (!amountRaw.trim() || cents === null || cents <= 0) return { problem: "Enter the amount they're paying." };

  if (mode === "oldest") {
    if (cents > owedCents) return { problem: `That's more than the ${fromCents(owedCents)} they owe.` };
    return { amount: fromCents(cents) };
  }

  const left = leftToPay(picked);
  if (cents > (toCents(left) ?? 0)) return { problem: `That's more than the ${left} left on the chosen sales.` };
  const allocations: { saleId: string; amount: string }[] = [];
  let remaining = cents;
  for (const sale of picked) {
    const part = Math.min(remaining, toCents(sale.unpaidAmount) ?? 0);
    if (part <= 0) continue;
    allocations.push({ saleId: sale.id, amount: fromCents(part) });
    remaining -= part;
  }
  return { amount: fromCents(cents), allocations };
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

type AccountSale = UnpaidSale & { soldAt: string };

/** The sales with credit still owed, oldest first, as the take-a-payment dialog lists them. */
export function unpaidSales(account: {
  creditSales: { id: string; invoiceNo: string; soldAt: string; creditAmount: string; unpaidAmount?: string }[];
}): AccountSale[] {
  return account.creditSales
    .map((sale) => ({
      id: sale.id,
      invoiceNo: sale.invoiceNo,
      soldAt: sale.soldAt,
      // On an older API, all of its credit.
      unpaidAmount: sale.unpaidAmount ?? sale.creditAmount,
    }))
    .filter((sale) => Number(sale.unpaidAmount) > 0)
    .sort((a, b) => a.soldAt.localeCompare(b.soldAt));
}

export type CreditRoom = {
  /** What they owe as a share of the limit, 0 to 100. */
  percent: number;
  /** What is left of the limit, or by how much they are over it. */
  amount: string;
  over: boolean;
  /** 90% of the limit or more is used. */
  close: boolean;
};

/**
 * How much of a customer's credit limit is used, or null when no limit is set. A limit of 0 is a
 * limit: nothing more may go on credit, and anything they still owe is over it.
 */
export function creditRoom(owes: string, creditLimit: string | null | undefined): CreditRoom | null {
  const limit = creditLimit ? toCents(creditLimit) : null;
  const owed = toCents(owes);
  if (limit === null || owed === null || limit < 0) return null;
  const left = limit - owed;
  return {
    percent: limit === 0 ? (owed > 0 ? 100 : 0) : Math.min(100, Math.round((owed / limit) * 100)),
    amount: fromCents(Math.abs(left)),
    over: left < 0,
    close: owed > 0 && owed >= limit * 0.9,
  };
}
