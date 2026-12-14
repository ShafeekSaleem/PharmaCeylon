import { randomUUID } from "node:crypto";
import { PaymentMethod, StockMovementType } from "@prisma/client";
import { AuditService } from "../../src/audit/audit.service";
import { CustomerPaymentsService } from "../../src/customers/customer-payments.service";
import { CustomersService } from "../../src/customers/customers.service";
import { StockService } from "../../src/inventory/stock/stock.service";
import { TaxService } from "../../src/pricing/tax.service";
import { SalesService } from "../../src/sales/sales.service";
import { actor, createPrisma, createTenant, daysFromToday, type TenantFixture } from "./fixtures";

/**
 * Customer payments: credit needs a customer an owner allowed credit, within their limit; a
 * payment settles the oldest unpaid sales first, or the ones staff chose, and never more than is
 * owed; what was paid can't go back on credit at a refund; a sale with a payment against it can't
 * be voided; and reversing a payment puts what it paid back on what's owed.
 */
const prisma = createPrisma();
const audit = new AuditService(prisma as never);
const stock = new StockService();
const sales = new SalesService(
  prisma as never,
  audit,
  new TaxService({ get: () => "0" } as never),
  {} as never,
  { assertCanSell: async () => undefined } as never,
  stock,
);
const payments = new CustomerPaymentsService(prisma as never, audit, {} as never);
const customers = new CustomersService(prisma as never);

let fx: TenantFixture;
let batchId: string;

async function newCustomer(label: string, credit: { allowed?: boolean; limit?: string } = { allowed: true }) {
  return prisma.customer.create({
    data: {
      tenantId: fx.tenantId,
      fullName: `Credit ${label}`,
      phone: `07${Math.floor(1e8 + Math.random() * 9e8)}`,
      creditAllowed: credit.allowed ?? false,
      creditLimit: credit.limit ?? null,
    },
  });
}

/** One unit at the given price, paid as given. */
function sell(customerId: string | undefined, price: string, pay: Array<{ method: PaymentMethod; amount: string }>) {
  return sales.checkout(fx.tenantId, fx.mainBranchId, fx.ownerId, [], {
    customerId,
    items: [{ productId: fx.productId, batchId, qty: 1, unitPrice: price }],
    payments: pay,
  } as never, undefined);
}
const onCredit = (customerId: string | undefined, price: string) =>
  sell(customerId, price, [{ method: PaymentMethod.credit, amount: price }]);

const pay = (customerId: string, amount: string, extra: Record<string, unknown> = {}) =>
  payments.record(fx.tenantId, fx.mainBranchId, fx.ownerId, customerId, { amount, method: "cash", requestId: randomUUID(), ...extra } as never);

async function owes(customerId: string) {
  return (await customers.getProfile(fx.tenantId, customerId)).account.owes;
}

const ownerAccess = actor("", "all", { canSelfApprove: true });
const ownerRoles = () => [{ branchId: fx.mainBranchId, role: "owner" }] as never;
function refundAll(saleId: string, refundMethod?: PaymentMethod) {
  return sales.refundSale(fx.tenantId, fx.mainBranchId, fx.ownerId, { ...ownerAccess, userId: fx.ownerId }, saleId, {
    reasonCode: "damaged",
    items: [{ productId: fx.productId, batchId, qty: 1 }],
    ...(refundMethod ? { refundMethod } : {}),
  } as never);
}

beforeAll(async () => {
  fx = await createTenant(prisma, "customer-payments");
  const batch = await prisma.batch.create({
    data: {
      tenantId: fx.tenantId,
      branchId: fx.mainBranchId,
      productId: fx.productId,
      batchNo: `CP-${randomUUID().slice(0, 6)}`,
      expiryDate: daysFromToday(365),
      costPrice: "10.00",
      sellingPrice: "1000.00",
      supplierId: fx.supplierId,
    },
  });
  batchId = batch.id;
  await prisma.$transaction((tx) =>
    stock.receive(
      tx,
      { tenantId: fx.tenantId, branchId: fx.mainBranchId, userId: fx.ownerId, referenceType: "adjustment", referenceId: randomUUID() },
      [{ productId: fx.productId, batchId, qty: 500, movementType: StockMovementType.opening_stock }],
    ),
  );
});
afterAll(async () => prisma.$disconnect());

describe("credit at checkout", () => {
  it("needs a named customer", async () => {
    await expect(onCredit(undefined, "500.00")).rejects.toMatchObject({ response: { code: "CREDIT_NEEDS_CUSTOMER" } });
  });

  it("needs an owner or manager to have allowed the customer credit", async () => {
    const customer = await newCustomer("not allowed", { allowed: false });
    await expect(onCredit(customer.id, "500.00")).rejects.toMatchObject({ response: { code: "CREDIT_NOT_ALLOWED" } });

    await payments.updateCredit(fx.tenantId, fx.mainBranchId, fx.ownerId, customer.id, { creditAllowed: true, creditLimit: null });
    await expect(onCredit(customer.id, "500.00")).resolves.toBeTruthy();
    expect(
      await prisma.auditEvent.count({ where: { tenantId: fx.tenantId, entityId: customer.id, eventName: "customer.credit_changed" } }),
    ).toBe(1);
  });

  it("keeps a customer within their limit, counting what they've paid back", async () => {
    const customer = await newCustomer("limit", { allowed: true, limit: "3000.00" });
    await onCredit(customer.id, "2000.00");
    await expect(onCredit(customer.id, "1500.00")).rejects.toMatchObject({ response: { code: "CREDIT_LIMIT" } });
    // A sale partly on credit only counts its credit share.
    await expect(
      sell(customer.id, "1500.00", [
        { method: PaymentMethod.cash, amount: "500.00" },
        { method: PaymentMethod.credit, amount: "1000.00" },
      ]),
    ).resolves.toBeTruthy();
    expect(await owes(customer.id)).toBe("3000.00");

    await pay(customer.id, "1200.00");
    await expect(onCredit(customer.id, "1200.00")).resolves.toBeTruthy();
    expect(await owes(customer.id)).toBe("3000.00");
  });
});

describe("taking a payment", () => {
  it("pays the oldest sales first, lowers what's owed and says which sales it finished", async () => {
    const customer = await newCustomer("oldest first");
    const first = await onCredit(customer.id, "1000.00");
    const second = await onCredit(customer.id, "2500.00");

    const result = await pay(customer.id, "1800.00");

    expect(result.owes).toBe("1700.00");
    expect(result.settledSaleIds).toEqual([first!.id]);
    expect(result.payment.paymentNo).toMatch(/^CPAY-\d{5}$/);
    expect(result.payment.allocations).toEqual([
      expect.objectContaining({ saleId: first!.id, amount: "1000.00" }),
      expect.objectContaining({ saleId: second!.id, amount: "800.00" }),
    ]);
    const profile = await customers.getProfile(fx.tenantId, customer.id);
    expect(profile.account.owes).toBe("1700.00");
    expect(profile.account.creditSales.find((s) => s.id === second!.id)).toMatchObject({
      creditAmount: "2500.00",
      paidAmount: "800.00",
      unpaidAmount: "1700.00",
    });
    const owed = await customers.owedByCustomer(fx.tenantId);
    expect(owed.get(customer.id)).toBe("1700.00");
    expect(
      await prisma.auditEvent.count({ where: { tenantId: fx.tenantId, entityId: result.payment.id, eventName: "customer_payment.recorded" } }),
    ).toBe(1);
  });

  it("pays the sales staff chose, in the amounts they chose", async () => {
    const customer = await newCustomer("chosen");
    await onCredit(customer.id, "1000.00");
    const second = await onCredit(customer.id, "2000.00");

    const result = await pay(customer.id, "2000.00", { allocations: [{ saleId: second!.id, amount: "2000.00" }] });

    expect(result.settledSaleIds).toEqual([second!.id]);
    expect(await owes(customer.id)).toBe("1000.00");
  });

  it("never takes more than the customer owes", async () => {
    const customer = await newCustomer("too much");
    await onCredit(customer.id, "700.00");
    await expect(pay(customer.id, "700.01")).rejects.toMatchObject({ response: { code: "CUSTOMER_PAYMENT_TOO_MUCH" } });
    const nobody = await newCustomer("owes nothing");
    await expect(pay(nobody.id, "10.00")).rejects.toMatchObject({ response: { code: "CUSTOMER_OWES_NOTHING" } });
  });

  it("records a retried payment once, and refuses its key for a different payment", async () => {
    const customer = await newCustomer("retry");
    await onCredit(customer.id, "1000.00");
    const requestId = randomUUID();
    const first = await pay(customer.id, "300.00", { requestId });
    const again = await pay(customer.id, "300.00", { requestId });

    expect(first.replayed).toBe(false);
    expect(again.replayed).toBe(true);
    expect(again.payment.id).toBe(first.payment.id);
    expect(await owes(customer.id)).toBe("700.00");
    expect(await prisma.customerPayment.count({ where: { customerId: customer.id } })).toBe(1);

    await expect(pay(customer.id, "250.00", { requestId })).rejects.toMatchObject({
      response: { code: "CUSTOMER_PAYMENT_REQUEST_REUSED" },
    });
  });

  it("refuses cash on the web at a branch live on PharmaCeylon POS, but takes card", async () => {
    const customer = await newCustomer("live branch");
    await onCredit(customer.id, "1000.00");
    const card = await pay(customer.id, "200.00", { method: "card" });
    const cash = await pay(customer.id, "100.00");
    await prisma.branch.update({
      where: { id: fx.mainBranchId },
      data: { desktopPosRollout: "live", desktopPosLiveAt: new Date(), posFallbackStartedAt: null, posFallbackEndsAt: null },
    });
    try {
      await expect(pay(customer.id, "100.00")).rejects.toMatchObject({ response: { code: "TERMINAL_REQUIRED" } });
      await expect(pay(customer.id, "100.00", { method: "mobile_wallet" })).resolves.toMatchObject({ replayed: false });
      await expect(
        payments.void(fx.tenantId, fx.mainBranchId, fx.ownerId, customer.id, cash.payment.id, { reason: "Wrong customer" }),
      ).rejects.toMatchObject({ response: { code: "TERMINAL_REQUIRED" } });
      await expect(
        payments.void(fx.tenantId, fx.mainBranchId, fx.ownerId, customer.id, card.payment.id, { reason: "Wrong customer" }),
      ).resolves.toBeTruthy();
    } finally {
      await prisma.branch.update({ where: { id: fx.mainBranchId }, data: { desktopPosRollout: "not_live", desktopPosLiveAt: null } });
    }
  });

  it("lists the customer's payments, newest first", async () => {
    const customer = await newCustomer("history");
    await onCredit(customer.id, "900.00");
    await pay(customer.id, "400.00");
    await pay(customer.id, "500.00", { method: "card", reference: "SLIP-77" });

    const list = await payments.list(fx.tenantId, customer.id);
    expect(list.map((p) => [p.amount, p.method])).toEqual([
      ["500.00", "card"],
      ["400.00", "cash"],
    ]);
    expect(list[0].reference).toBe("SLIP-77");
  });
});

describe("aged receivables", () => {
  it("lists who owes what by age, net of payments, for the whole pharmacy", async () => {
    const customer = await newCustomer("ageing");
    const sale = await onCredit(customer.id, "1500.00");
    await prisma.sale.update({ where: { id: sale!.id }, data: { soldAt: daysFromToday(-40) } });
    await onCredit(customer.id, "600.00");
    await pay(customer.id, "500.00");

    const report = await payments.ageing(fx.tenantId);
    const row = report.customers.find((c) => c.customerId === customer.id)!;
    expect(row.owes).toBe("1600.00");
    expect(row.unpaidSales).toBe(2);
    expect(row.ages).toEqual({ d0_30: "600.00", d31_60: "1000.00", d61_90: "0.00", d90_plus: "0.00" });
    expect(Number(report.total)).toBeGreaterThanOrEqual(1600);
  });
});

describe("refunds and voids", () => {
  it("won't refund to credit what the customer already paid, and refunds that part as cash", async () => {
    const customer = await newCustomer("refund");
    const sale = await onCredit(customer.id, "2000.00");
    await pay(customer.id, "1500.00");

    await expect(refundAll(sale!.id, PaymentMethod.credit)).rejects.toMatchObject({ response: { code: "REFUND_CREDIT_PAID" } });

    await refundAll(sale!.id);
    const lines = await prisma.salePayment.findMany({ where: { saleId: sale!.id, amount: { lt: 0 } } });
    expect(lines.map((l) => [l.method, l.amount.toFixed(2)]).sort()).toEqual([
      [PaymentMethod.cash, "-1500.00"],
      [PaymentMethod.credit, "-500.00"],
    ]);
    expect(await owes(customer.id)).toBe("0.00");
  });

  it("won't void a sale the customer has paid towards", async () => {
    const customer = await newCustomer("void sale");
    const sale = await onCredit(customer.id, "1000.00");
    const { payment } = await pay(customer.id, "300.00");

    await expect(sales.voidSale(fx.tenantId, fx.mainBranchId, fx.ownerId, ownerRoles(), sale!.id, "wrong customer")).rejects.toMatchObject({
      response: { code: "SALE_HAS_CUSTOMER_PAYMENTS" },
    });

    await payments.void(fx.tenantId, fx.mainBranchId, fx.ownerId, customer.id, payment.id, { reason: "wrong customer" });
    await sales.voidSale(fx.tenantId, fx.mainBranchId, fx.ownerId, ownerRoles(), sale!.id, "wrong customer");
    expect(await owes(customer.id)).toBe("0.00");
  });

  it("puts a reversed payment back on what's owed, once", async () => {
    const customer = await newCustomer("reverse");
    await onCredit(customer.id, "1000.00");
    const { payment } = await pay(customer.id, "600.00");

    const result = await payments.void(fx.tenantId, fx.mainBranchId, fx.ownerId, customer.id, payment.id, { reason: "keyed twice" });

    expect(result.owes).toBe("1000.00");
    expect(result.payment).toMatchObject({ voidReason: "keyed twice" });
    await expect(
      payments.void(fx.tenantId, fx.mainBranchId, fx.ownerId, customer.id, payment.id, { reason: "again" }),
    ).rejects.toMatchObject({ response: { code: "CUSTOMER_PAYMENT_VOIDED" } });
  });

  it("won't reverse a payment once a sale it paid has been refunded", async () => {
    const customer = await newCustomer("refunded since");
    const sale = await onCredit(customer.id, "1000.00");
    const { payment } = await pay(customer.id, "1000.00");
    await refundAll(sale!.id);

    await expect(
      payments.void(fx.tenantId, fx.mainBranchId, fx.ownerId, customer.id, payment.id, { reason: "mistake" }),
    ).rejects.toMatchObject({ response: { code: "CUSTOMER_PAYMENT_SALE_REFUNDED" } });
  });

  it("keeps payments to one tenant", async () => {
    const other = await createTenant(prisma, "customer-payments-other");
    const customer = await newCustomer("tenant");
    await onCredit(customer.id, "100.00");
    await expect(
      payments.record(other.tenantId, other.mainBranchId, other.ownerId, customer.id, { amount: "50.00", method: "cash", requestId: randomUUID() } as never),
    ).rejects.toThrow("Customer not found");
  });
});

describe("opening balances (OB1 C3)", () => {
  async function opening(customerId: string, amount: string, daysAgo: number) {
    return prisma.customerOpeningBalance.create({
      data: {
        tenantId: fx.tenantId,
        customerId,
        branchId: fx.mainBranchId,
        amount,
        owedSince: daysFromToday(-daysAgo),
        createdBy: fx.ownerId,
      },
    });
  }

  it("counts toward what's owed and the limit, is paid first as the oldest, and comes back on a reversal", async () => {
    const customer = await newCustomer("opening", { allowed: true, limit: "3000.00" });
    const entry = await opening(customer.id, "2000.00", 40);
    expect(await owes(customer.id)).toBe("2000.00");
    await expect(onCredit(customer.id, "1500.00")).rejects.toMatchObject({ response: { code: "CREDIT_LIMIT" } });
    const sale = (await onCredit(customer.id, "1000.00"))!;

    const profile = await customers.getProfile(fx.tenantId, customer.id);
    expect(profile.account.creditSales.map((s) => s.invoiceNo)).toEqual([sale.invoiceNo, "Opening balance"]);

    const result = await pay(customer.id, "2500.00");
    expect(result.owes).toBe("500.00");
    expect(result.settledSaleIds).toEqual([]);
    const allocations = await prisma.customerPaymentAllocation.findMany({
      where: { paymentId: result.payment.id },
      orderBy: { amount: "desc" },
    });
    expect(allocations.map((a) => [a.openingBalanceId, a.saleId, a.amount.toFixed(2)])).toEqual([
      [entry.id, null, "2000.00"],
      [null, sale.id, "500.00"],
    ]);
    expect(result.payment.allocations.map((a) => a.invoiceNo)).toEqual(["Opening balance", sale.invoiceNo]);

    await payments.void(fx.tenantId, fx.mainBranchId, fx.ownerId, customer.id, result.payment.id, { reason: "Wrong customer" });
    expect(await owes(customer.id)).toBe("3000.00");
  });

  it("can be paid on its own when staff choose it", async () => {
    const customer = await newCustomer("opening chosen");
    const entry = await opening(customer.id, "800.00", 10);
    await onCredit(customer.id, "1000.00");
    const result = await pay(customer.id, "300.00", { allocations: [{ saleId: entry.id, amount: "300.00" }] });
    expect(result.owes).toBe("1500.00");
    const account = await payments.account(fx.tenantId, customer.id);
    expect(account.unpaidSales.find((s) => s.saleId === entry.id)?.unpaidAmount).toBe("500.00");
  });
});
