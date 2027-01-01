import { BadRequestException } from "@nestjs/common";
import { PaymentMethod, Prisma } from "@prisma/client";

type Db = Prisma.TransactionClient;

/** Ways a customer can pay back credit. Never points or credit itself. */
export const CUSTOMER_PAYMENT_METHODS = [
  PaymentMethod.cash,
  PaymentMethod.card,
  PaymentMethod.mobile_wallet,
] as const;
export type CustomerPaymentMethod = (typeof CUSTOMER_PAYMENT_METHODS)[number];

/** What an opening balance shows as in place of an invoice number. */
export const OPENING_BALANCE_LABEL = "Opening balance";

/**
 * One sale bought on credit, with what was put on credit, what has been paid and what is left.
 * An opening balance (OB1 C3, what the customer owed when the pharmacy started) is listed the
 * same way, with `kind: "opening"`: `saleId` is then the opening balance's id and `soldAt` the
 * date it has been owed since, so payments, ageing and every "owed" figure treat it alike.
 */
export type CreditSaleBalance = {
  kind: "sale" | "opening";
  saleId: string;
  customerId: string;
  branchId: string;
  invoiceNo: string;
  soldAt: Date;
  /** Credit on the sale, less any refund placed back on credit. */
  credit: Prisma.Decimal;
  /** What customer payments that still stand have paid against it. */
  paid: Prisma.Decimal;
  unpaid: Prisma.Decimal;
};

/**
 * Credit sales and what is left to pay on each: the one rule behind every "owed" figure (the
 * customer list, the profile's Account tab, the dashboard and checkout's credit limit).
 *
 * A sale counts once it is posted, and while it is part or wholly refunded, because a refund to
 * credit is a negative credit line on the same sale. A voided sale owes nothing. A reversed
 * customer payment pays nothing.
 */
export async function creditSaleBalances(
  db: Db,
  tenantId: string,
  scope: { customerId?: string; branchId?: string; saleIds?: string[]; onlyUnpaid?: boolean } = {},
): Promise<CreditSaleBalance[]> {
  const filters: Prisma.Sql[] = [];
  if (scope.customerId) filters.push(Prisma.sql`AND s.customer_id = ${scope.customerId}::uuid`);
  if (scope.branchId) filters.push(Prisma.sql`AND s.branch_id = ${scope.branchId}::uuid`);
  if (scope.saleIds) {
    if (scope.saleIds.length === 0) return [];
    filters.push(Prisma.sql`AND s.id IN (${Prisma.join(scope.saleIds.map((id) => Prisma.sql`${id}::uuid`))})`);
  }
  const rows = await db.$queryRaw<
    Array<{
      saleId: string;
      customerId: string;
      branchId: string;
      invoiceNo: string;
      soldAt: Date;
      credit: string;
      paid: string;
    }>
  >`
    WITH credit AS (
      SELECT s.id AS sale_id, s.customer_id, s.branch_id, s.invoice_no, s.sold_at,
             SUM(p.amount) AS credit
      FROM sale s
      JOIN sale_payment p ON p.sale_id = s.id AND p.tenant_id = s.tenant_id
      WHERE s.tenant_id = ${tenantId}::uuid
        AND p.method = 'credit'
        AND s.customer_id IS NOT NULL
        AND s.status IN ('posted', 'partially_refunded', 'refunded')
        ${filters.length > 0 ? Prisma.join(filters, " ") : Prisma.empty}
      GROUP BY s.id
    ),
    paid AS (
      SELECT a.sale_id, SUM(a.amount) AS paid
      FROM customer_payment_allocation a
      JOIN customer_payment cp ON cp.id = a.payment_id AND cp.tenant_id = a.tenant_id
      WHERE a.tenant_id = ${tenantId}::uuid
        AND cp.voided_at IS NULL
        AND a.sale_id IN (SELECT sale_id FROM credit)
      GROUP BY a.sale_id
    )
    SELECT c.sale_id AS "saleId", c.customer_id AS "customerId", c.branch_id AS "branchId",
           c.invoice_no AS "invoiceNo", c.sold_at AS "soldAt",
           c.credit::numeric(14, 2)::text AS credit,
           COALESCE(p.paid, 0)::numeric(14, 2)::text AS paid
    FROM credit c
    LEFT JOIN paid p ON p.sale_id = c.sale_id
    ORDER BY c.sold_at ASC, c.invoice_no ASC`;

  const opening = await openingBalanceRows(db, tenantId, scope);
  const balances = [...rows.map((row) => ({ ...row, kind: "sale" as const })), ...opening]
    .map((row) => {
      const credit = new Prisma.Decimal(row.credit);
      const paid = new Prisma.Decimal(row.paid);
      return { ...row, credit, paid, unpaid: Prisma.Decimal.max(0, credit.sub(paid)) };
    })
    .sort((a, b) => a.soldAt.getTime() - b.soldAt.getTime() || a.invoiceNo.localeCompare(b.invoiceNo));
  return scope.onlyUnpaid ? balances.filter((b) => b.unpaid.gt(0)) : balances;
}

/** Opening balances in the same shape as credit sales, with what payments have settled. */
async function openingBalanceRows(
  db: Db,
  tenantId: string,
  scope: { customerId?: string; branchId?: string; saleIds?: string[] },
) {
  const filters: Prisma.Sql[] = [];
  if (scope.customerId) filters.push(Prisma.sql`AND o.customer_id = ${scope.customerId}::uuid`);
  if (scope.branchId) filters.push(Prisma.sql`AND o.branch_id = ${scope.branchId}::uuid`);
  if (scope.saleIds) filters.push(Prisma.sql`AND o.id IN (${Prisma.join(scope.saleIds.map((id) => Prisma.sql`${id}::uuid`))})`);
  const rows = await db.$queryRaw<
    Array<{ saleId: string; customerId: string; branchId: string | null; soldAt: Date; credit: string; paid: string }>
  >`
    SELECT o.id AS "saleId", o.customer_id AS "customerId", o.branch_id AS "branchId",
           o.owed_since AS "soldAt", o.amount::numeric(14, 2)::text AS credit,
           COALESCE((
             SELECT SUM(a.amount)
             FROM customer_payment_allocation a
             JOIN customer_payment cp ON cp.id = a.payment_id AND cp.tenant_id = a.tenant_id
             WHERE a.tenant_id = o.tenant_id AND a.opening_balance_id = o.id AND cp.voided_at IS NULL
           ), 0)::numeric(14, 2)::text AS paid
    FROM customer_opening_balance o
    WHERE o.tenant_id = ${tenantId}::uuid AND o.amount > 0
      ${filters.length > 0 ? Prisma.join(filters, " ") : Prisma.empty}`;
  // A mocked client in a unit test may answer with nothing at all.
  return (rows ?? []).map((row) => ({
    ...row,
    kind: "opening" as const,
    branchId: row.branchId ?? "",
    invoiceNo: OPENING_BALANCE_LABEL,
  }));
}

/** The allocation row for one line of a payment: a sale, or an opening balance. */
export function allocationTarget(
  balances: ReadonlyArray<Pick<CreditSaleBalance, "kind" | "saleId">>,
  id: string,
): { saleId: string } | { openingBalanceId: string } {
  const kind = balances.find((b) => b.saleId === id)?.kind;
  return kind === "opening" ? { openingBalanceId: id } : { saleId: id };
}

/** What each customer owes, by customer id, for customers who owe anything. */
export async function owedByCustomer(db: Db, tenantId: string): Promise<Map<string, Prisma.Decimal>> {
  const owed = new Map<string, Prisma.Decimal>();
  for (const sale of await creditSaleBalances(db, tenantId, { onlyUnpaid: true })) {
    owed.set(sale.customerId, (owed.get(sale.customerId) ?? new Prisma.Decimal(0)).add(sale.unpaid));
  }
  return owed;
}

/** What customers owe, split by how long ago the credit sale was made (Dec 20): under 30 days,
 * 30 to 60 days, and over 60 days. For the dashboard's Money today card. */
export function receivablesByAge(
  balances: ReadonlyArray<Pick<CreditSaleBalance, "soldAt" | "unpaid">>,
  now: Date,
): { under30: number; from30To60: number; over60: number } {
  const day = 24 * 60 * 60 * 1000;
  const age = { under30: 0, from30To60: 0, over60: 0 };
  for (const sale of balances) {
    const owed = Number(sale.unpaid);
    if (owed <= 0) continue;
    const days = (now.getTime() - sale.soldAt.getTime()) / day;
    if (days < 30) age.under30 += owed;
    else if (days <= 60) age.from30To60 += owed;
    else age.over60 += owed;
  }
  return age;
}

export function sumUnpaid(balances: readonly CreditSaleBalance[]): Prisma.Decimal {
  return balances.reduce((sum, sale) => sum.add(sale.unpaid), new Prisma.Decimal(0));
}

/**
 * Split a payment across credit sales: the sales staff chose, in the amounts they chose, or else
 * the oldest unpaid sales first. Pure, so the rule is tested on its own.
 */
export function allocateCustomerPayment(
  unpaidSales: ReadonlyArray<Pick<CreditSaleBalance, "saleId" | "invoiceNo" | "unpaid">>,
  amount: Prisma.Decimal,
  chosen?: ReadonlyArray<{ saleId: string; amount: Prisma.Decimal }>,
): Array<{ saleId: string; amount: Prisma.Decimal }> {
  const owed = sumUnpaid(unpaidSales as CreditSaleBalance[]);
  if (amount.lte(0)) throw new BadRequestException("The payment must be more than zero.");
  if (owed.lte(0)) {
    throw new BadRequestException({ code: "CUSTOMER_OWES_NOTHING", message: "This customer doesn't owe anything on credit." });
  }
  if (amount.gt(owed)) {
    throw new BadRequestException({
      code: "CUSTOMER_PAYMENT_TOO_MUCH",
      message: `The customer owes ${owed.toFixed(2)}, so the payment can't be more than that.`,
    });
  }

  if (chosen && chosen.length > 0) {
    const byId = new Map(unpaidSales.map((sale) => [sale.saleId, sale]));
    const seen = new Set<string>();
    let total = new Prisma.Decimal(0);
    for (const line of chosen) {
      const sale = byId.get(line.saleId);
      if (!sale) {
        throw new BadRequestException({
          code: "CUSTOMER_PAYMENT_SALE",
          message: "One of the chosen sales isn't an unpaid credit sale of this customer.",
        });
      }
      if (seen.has(line.saleId)) throw new BadRequestException("Choose each sale once.");
      seen.add(line.saleId);
      if (line.amount.lte(0)) throw new BadRequestException("Each amount must be more than zero.");
      if (line.amount.gt(sale.unpaid)) {
        throw new BadRequestException({
          code: "CUSTOMER_PAYMENT_SALE_TOO_MUCH",
          message: `Only ${sale.unpaid.toFixed(2)} is left to pay on ${sale.invoiceNo}.`,
        });
      }
      total = total.add(line.amount);
    }
    if (!total.eq(amount)) {
      throw new BadRequestException({
        code: "CUSTOMER_PAYMENT_SPLIT",
        message: `The amounts for the chosen sales add up to ${total.toFixed(2)}, not ${amount.toFixed(2)}.`,
      });
    }
    return chosen.map((line) => ({ saleId: line.saleId, amount: line.amount }));
  }

  const out: Array<{ saleId: string; amount: Prisma.Decimal }> = [];
  let remaining = amount;
  for (const sale of unpaidSales) {
    if (remaining.lte(0)) break;
    if (sale.unpaid.lte(0)) continue;
    const take = Prisma.Decimal.min(sale.unpaid, remaining);
    out.push({ saleId: sale.saleId, amount: take });
    remaining = remaining.sub(take);
  }
  return out;
}

/**
 * Checkout's credit rules, in the sale's transaction: credit needs a named customer whom an owner
 * or manager has allowed credit, and may not take them over their limit. The customer row is
 * locked so two credit sales at once can't both squeeze under the limit.
 */
export async function assertCreditSaleAllowed(
  db: Db,
  tenantId: string,
  customerId: string | null | undefined,
  creditAmount: Prisma.Decimal,
): Promise<void> {
  if (creditAmount.lte(0)) return;
  if (!customerId) {
    throw new BadRequestException({
      code: "CREDIT_NEEDS_CUSTOMER",
      message: "Choose the customer before putting a sale on credit.",
    });
  }
  await db.$queryRaw`SELECT id FROM customer WHERE tenant_id = ${tenantId}::uuid AND id = ${customerId}::uuid FOR UPDATE`;
  const customer = await db.customer.findFirst({
    where: { id: customerId, tenantId },
    select: { fullName: true, isActive: true, creditAllowed: true, creditLimit: true },
  });
  if (!customer) throw new BadRequestException("Customer not found");
  if (!customer.creditAllowed || !customer.isActive) {
    throw new BadRequestException({
      code: "CREDIT_NOT_ALLOWED",
      message: `${customer.fullName} can't buy on credit. An owner or manager can allow it on the customer's Account tab.`,
    });
  }
  if (customer.creditLimit !== null) {
    const owes = sumUnpaid(await creditSaleBalances(db, tenantId, { customerId, onlyUnpaid: true }));
    const after = owes.add(creditAmount);
    if (after.gt(customer.creditLimit)) {
      const room = Prisma.Decimal.max(0, customer.creditLimit.sub(owes));
      throw new BadRequestException({
        code: "CREDIT_LIMIT",
        message: `${customer.fullName} owes ${owes.toFixed(2)} of a ${customer.creditLimit.toFixed(2)} limit, so at most ${room.toFixed(2)} more can go on credit.`,
      });
    }
  }
}

/** The four age bands of the aged receivables report, by whole days since the sale. */
export const AGE_BUCKETS = ["d0_30", "d31_60", "d61_90", "d90_plus"] as const;
export type AgeBucket = (typeof AGE_BUCKETS)[number];

const DAY_MS = 86_400_000;

export function ageBucket(soldAt: Date, asOf: Date): AgeBucket {
  const days = Math.max(
    0,
    Math.floor((asOf.getTime() - soldAt.getTime()) / DAY_MS),
  );
  if (days <= 30) return "d0_30";
  if (days <= 60) return "d31_60";
  if (days <= 90) return "d61_90";
  return "d90_plus";
}

export type CustomerAgeing = {
  customerId: string;
  owes: Prisma.Decimal;
  oldestSoldAt: Date;
  unpaidSales: number;
  ages: Record<AgeBucket, Prisma.Decimal>;
};

/** One customer's unpaid credit by age: how much is in each band, and how many sales it is. */
export function unpaidByAge(
  balances: ReadonlyArray<Pick<CreditSaleBalance, "soldAt" | "unpaid">>,
  asOf: Date,
): Record<AgeBucket, { amount: string; sales: number }> {
  const amounts = zeroAges();
  const counts: Record<AgeBucket, number> = { d0_30: 0, d31_60: 0, d61_90: 0, d90_plus: 0 };
  for (const sale of balances) {
    if (sale.unpaid.lte(0)) continue;
    const bucket = ageBucket(sale.soldAt, asOf);
    amounts[bucket] = amounts[bucket].add(sale.unpaid);
    counts[bucket] += 1;
  }
  return Object.fromEntries(
    AGE_BUCKETS.map((key) => [key, { amount: amounts[key].toFixed(2), sales: counts[key] }]),
  ) as Record<AgeBucket, { amount: string; sales: number }>;
}

const zeroAges = (): Record<AgeBucket, Prisma.Decimal> => ({
  d0_30: new Prisma.Decimal(0),
  d31_60: new Prisma.Decimal(0),
  d61_90: new Prisma.Decimal(0),
  d90_plus: new Prisma.Decimal(0),
});

/**
 * What each customer owes, split by how long it has gone unpaid. Each unpaid sale lands whole in
 * the band of its sale date, so a part-paid sale's remainder ages with the sale. Most owed first.
 */
export function ageReceivables(
  balances: readonly CreditSaleBalance[],
  asOf: Date,
): {
  customers: CustomerAgeing[];
  ages: Record<AgeBucket, Prisma.Decimal>;
  total: Prisma.Decimal;
} {
  const byCustomer = new Map<string, CustomerAgeing>();
  const ages = zeroAges();
  let total = new Prisma.Decimal(0);
  for (const sale of balances) {
    if (sale.unpaid.lte(0)) continue;
    const bucket = ageBucket(sale.soldAt, asOf);
    let row = byCustomer.get(sale.customerId);
    if (!row) {
      row = {
        customerId: sale.customerId,
        owes: new Prisma.Decimal(0),
        oldestSoldAt: sale.soldAt,
        unpaidSales: 0,
        ages: zeroAges(),
      };
      byCustomer.set(sale.customerId, row);
    }
    row.owes = row.owes.add(sale.unpaid);
    row.unpaidSales += 1;
    row.ages[bucket] = row.ages[bucket].add(sale.unpaid);
    if (sale.soldAt < row.oldestSoldAt) row.oldestSoldAt = sale.soldAt;
    ages[bucket] = ages[bucket].add(sale.unpaid);
    total = total.add(sale.unpaid);
  }
  const customers = [...byCustomer.values()].sort(
    (a, b) =>
      b.owes.comparedTo(a.owes) ||
      a.oldestSoldAt.getTime() - b.oldestSoldAt.getTime(),
  );
  return { customers, ages, total };
}
