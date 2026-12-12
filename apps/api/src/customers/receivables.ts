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

/** One sale bought on credit, with what was put on credit, what has been paid and what is left. */
export type CreditSaleBalance = {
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

  const balances = rows.map((row) => {
    const credit = new Prisma.Decimal(row.credit);
    const paid = new Prisma.Decimal(row.paid);
    return { ...row, credit, paid, unpaid: Prisma.Decimal.max(0, credit.sub(paid)) };
  });
  return scope.onlyUnpaid ? balances.filter((b) => b.unpaid.gt(0)) : balances;
}

/** What each customer owes, by customer id, for customers who owe anything. */
export async function owedByCustomer(db: Db, tenantId: string): Promise<Map<string, Prisma.Decimal>> {
  const owed = new Map<string, Prisma.Decimal>();
  for (const sale of await creditSaleBalances(db, tenantId, { onlyUnpaid: true })) {
    owed.set(sale.customerId, (owed.get(sale.customerId) ?? new Prisma.Decimal(0)).add(sale.unpaid));
  }
  return owed;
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
