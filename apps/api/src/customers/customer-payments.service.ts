import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { AuditService } from "../audit/audit.service";
import { nextTenantDocumentNumber } from "../common/document-sequence.util";
import { assertOneScopedMutation } from "../common/scoped-mutation.util";
import { LoyaltyEarningService } from "../loyalty/loyalty-earning.service";
import { PrismaService } from "../prisma/prisma.service";
import { assertBrowserMayPostPhysical } from "../security/browser-counter-cutover";
import type { CommandProvenance } from "../terminals/command-provenance";
import { TillShiftsService } from "../terminals/shifts/till-shifts.service";
import { toMinor } from "../terminals/shifts/till-shift-math";
import {
  RecordCustomerPaymentDto,
  UpdateCustomerCreditDto,
  VoidCustomerPaymentDto,
} from "./dto/customer-payment.dto";
import {
  AGE_BUCKETS,
  type AgeBucket,
  ageReceivables,
  allocateCustomerPayment,
  allocationTarget,
  creditSaleBalances,
  OPENING_BALANCE_LABEL,
  sumUnpaid,
} from "./receivables";

type Tx = Prisma.TransactionClient;
/** Taken at a counter: the cash goes into (or, reversing, out of) the signer's open shift drawer. */
export type CounterCash = Readonly<{ command: CommandProvenance }>;
type Actor = Readonly<{ tenantId: string; branchId: string; userId: string }>;

function requestReused() {
  return new ConflictException({
    code: "CUSTOMER_PAYMENT_REQUEST_REUSED",
    message: "That request id was already used for a different payment. Send a new one for each payment.",
  });
}

function counterAudit(counter: CounterCash, shiftId: string | null) {
  return {
    shiftId,
    commandId: counter.command.commandId,
    terminalId: counter.command.terminalId,
    workSessionId: counter.command.workSessionId,
  };
}

const PAYMENT_SELECT = {
  id: true,
  paymentNo: true,
  amount: true,
  method: true,
  reference: true,
  notes: true,
  createdAt: true,
  voidedAt: true,
  voidReason: true,
  branch: { select: { name: true } },
  creator: { select: { fullName: true } },
  allocations: {
    select: {
      saleId: true,
      openingBalanceId: true,
      amount: true,
      sale: { select: { invoiceNo: true, soldAt: true } },
      openingBalance: { select: { owedSince: true } },
    },
    orderBy: { createdAt: "asc" },
  },
} satisfies Prisma.CustomerPaymentSelect;

type PaymentRow = Prisma.CustomerPaymentGetPayload<{ select: typeof PAYMENT_SELECT }>;

function paymentView(row: PaymentRow) {
  return {
    id: row.id,
    paymentNo: row.paymentNo,
    amount: row.amount.toFixed(2),
    method: row.method,
    reference: row.reference,
    notes: row.notes,
    createdAt: row.createdAt,
    branchName: row.branch.name,
    takenBy: row.creator.fullName,
    voidedAt: row.voidedAt,
    voidReason: row.voidReason,
    allocations: row.allocations.map((a) => ({
      // An opening balance is listed like a sale, under its own id (receivables.ts).
      saleId: (a.saleId ?? a.openingBalanceId)!,
      invoiceNo: a.sale?.invoiceNo ?? OPENING_BALANCE_LABEL,
      soldAt: a.sale?.soldAt ?? a.openingBalance?.owedSince ?? null,
      amount: a.amount.toFixed(2),
    })),
  };
}

/**
 * Customer payments: money a customer pays back against sales bought on credit.
 *
 * Lock order is always the customer row, then the credit sales' rows in id order. Checkout's credit
 * check takes the same customer lock, and refunds and voids take the sale lock, so a payment can't
 * race a refund to credit or a void of the sale it pays.
 */
@Injectable()
export class CustomerPaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly shifts: TillShiftsService,
    @Optional() private readonly loyaltyEarning?: LoyaltyEarningService,
  ) {}

  async list(tenantId: string, customerId: string) {
    await this.customerOrThrow(this.prisma, tenantId, customerId);
    const rows = await this.prisma.customerPayment.findMany({
      where: { tenantId, customerId },
      select: PAYMENT_SELECT,
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return rows.map(paymentView);
  }

  /**
   * The counter's view of a customer's credit: what they owe, the unpaid sales oldest first, and
   * their last ten payments (the counter reverses cash ones). Lean on purpose: a PIN login at a
   * counter sees no purchase history or prescriptions here.
   */
  async account(tenantId: string, customerId: string) {
    const customer = await this.customerOrThrow(this.prisma, tenantId, customerId);
    const [unpaid, recent] = await Promise.all([
      creditSaleBalances(this.prisma, tenantId, { customerId, onlyUnpaid: true }),
      this.prisma.customerPayment.findMany({
        where: { tenantId, customerId },
        select: PAYMENT_SELECT,
        orderBy: { createdAt: "desc" },
        take: 10,
      }),
    ]);
    return {
      customerId,
      fullName: customer.fullName,
      owes: sumUnpaid(unpaid).toFixed(2),
      creditAllowed: customer.creditAllowed,
      creditLimit: customer.creditLimit?.toFixed(2) ?? null,
      unpaidSales: unpaid.map((sale) => ({
        saleId: sale.saleId,
        invoiceNo: sale.invoiceNo,
        soldAt: sale.soldAt,
        unpaidAmount: sale.unpaid.toFixed(2),
      })),
      payments: recent.map(paymentView),
    };
  }

  /**
   * Aged receivables for the whole pharmacy: what each customer owes, by how long it has gone
   * unpaid. Credit belongs to the customer, not a branch, so it is never split by branch.
   */
  async ageing(tenantId: string, asOf = new Date()) {
    const balances = await creditSaleBalances(this.prisma, tenantId, { onlyUnpaid: true });
    const aged = ageReceivables(balances, asOf);
    const people = await this.prisma.customer.findMany({
      where: { tenantId, id: { in: aged.customers.map((c) => c.customerId) } },
      select: { id: true, fullName: true, phone: true, creditLimit: true },
    });
    const byId = new Map(people.map((p) => [p.id, p]));
    const money = (ages: Record<AgeBucket, Prisma.Decimal>) =>
      Object.fromEntries(AGE_BUCKETS.map((key) => [key, ages[key].toFixed(2)])) as Record<AgeBucket, string>;
    return {
      asOf: asOf.toISOString(),
      total: aged.total.toFixed(2),
      customerCount: aged.customers.length,
      ages: money(aged.ages),
      customers: aged.customers.map((row) => {
        const person = byId.get(row.customerId);
        return {
          customerId: row.customerId,
          fullName: person?.fullName ?? "",
          phone: person?.phone ?? null,
          owes: row.owes.toFixed(2),
          creditLimit: person?.creditLimit?.toFixed(2) ?? null,
          oldestSoldAt: row.oldestSoldAt.toISOString(),
          unpaidSales: row.unpaidSales,
          ages: money(row.ages),
        };
      }),
    };
  }

  async record(
    tenantId: string,
    branchId: string,
    userId: string,
    customerId: string,
    dto: RecordCustomerPaymentDto,
  ) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        // Cash at a branch live on PharmaCeylon POS goes into a counter drawer, so this browser
        // route refuses it there (TERMINAL_REQUIRED). Card and mobile wallet carry no drawer cash.
        if (dto.method === "cash") await assertBrowserMayPostPhysical(tx, tenantId, branchId);
        return this.recordInTransaction(tx, { tenantId, branchId, userId }, customerId, dto, null);
      });
    } catch (err) {
      // The same key sent at the same moment for another customer: the unique key refuses the second.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw requestReused();
      throw err;
    }
  }

  /**
   * The payment itself, in the caller's transaction: the browser route's, or a counter's signed
   * command (`counter` set, cash only), which also puts the cash in the signer's open shift drawer.
   */
  async recordInTransaction(
    tx: Tx,
    actor: Actor,
    customerId: string,
    dto: RecordCustomerPaymentDto,
    counter: CounterCash | null,
  ) {
    const { tenantId, branchId, userId } = actor;
    const amount = new Prisma.Decimal(dto.amount);
    const chosen = dto.allocations?.map((line) => ({ saleId: line.saleId, amount: new Prisma.Decimal(line.amount) }));
    if (counter && dto.method !== "cash") throw new BadRequestException("The counter's drawer takes cash only.");
    const customer = await this.lockCustomer(tx, tenantId, customerId);
    const unpaid = await this.lockUnpaidSales(tx, tenantId, customerId);

    // A retry of a payment already recorded (a double click, a dropped connection) returns it
    // instead of taking the money twice. The customer lock above serialises retries for one customer.
    const earlier = await tx.customerPayment.findFirst({
      where: { tenantId, requestId: dto.requestId },
      select: { ...PAYMENT_SELECT, customerId: true },
    });
    if (earlier) {
      if (earlier.customerId !== customerId || !earlier.amount.eq(amount) || earlier.method !== dto.method) {
        throw requestReused();
      }
      return { payment: paymentView(earlier), owes: sumUnpaid(unpaid).toFixed(2), settledSaleIds: [], replayed: true };
    }

    const split = allocateCustomerPayment(unpaid, amount, chosen);

    const paymentNo = await nextTenantDocumentNumber(tx, tenantId, "customer_payment", "CPAY-");
    const payment = await tx.customerPayment.create({
      data: {
        tenantId,
        customerId,
        branchId,
        paymentNo,
        amount,
        method: dto.method,
        reference: dto.reference?.trim() || null,
        notes: dto.notes?.trim() || null,
        createdBy: userId,
        requestId: dto.requestId,
        allocations: {
          // tenantId comes from the payment: it is part of the allocation's key to it.
          create: split.map((line) => ({ ...allocationTarget(unpaid, line.saleId), amount: line.amount })),
        },
      },
      select: PAYMENT_SELECT,
    });

    // At a counter the cash goes into the signer's own open shift drawer, in this transaction.
    const shiftId = counter ? await this.cashMovement(tx, actor, counter, "in", payment.id, amount, `Customer payment · ${paymentNo}`) : null;

    const unpaidBySale = new Map(unpaid.map((sale) => [sale.saleId, sale.unpaid]));
    // Sales this payment finished paying: a member's credit share of each earns points now.
    const openingIds = new Set(unpaid.filter((b) => b.kind === "opening").map((b) => b.saleId));
    const settledSaleIds = split
      .filter((line) => !openingIds.has(line.saleId) && line.amount.eq(unpaidBySale.get(line.saleId)!))
      .map((line) => line.saleId);
    for (const saleId of [...settledSaleIds].sort()) {
      await this.loyaltyEarning?.earnForPaidCredit(tx, {
        tenantId,
        saleId,
        customerPaymentId: payment.id,
        paidAt: payment.createdAt,
        actorUserId: userId,
      });
    }
    const owes = sumUnpaid(unpaid).sub(amount);

    await this.audit.log(
      {
        tenantId,
        branchId,
        actorUserId: userId,
        eventName: "customer_payment.recorded",
        entityName: "customer_payment",
        entityId: payment.id,
        payload: {
          paymentNo,
          customerId,
          customerName: customer.fullName,
          amount: amount.toFixed(2),
          method: dto.method,
          allocations: split.map((line) => ({ saleId: line.saleId, amount: line.amount.toFixed(2) })),
          settledSaleIds,
          owesAfter: owes.toFixed(2),
          ...(counter ? counterAudit(counter, shiftId) : {}),
        },
      },
      tx,
    );

    return { payment: paymentView(payment), owes: owes.toFixed(2), settledSaleIds, replayed: false };
  }

  async void(
    tenantId: string,
    branchId: string,
    userId: string,
    customerId: string,
    paymentId: string,
    dto: VoidCustomerPaymentDto,
  ) {
    return this.prisma.$transaction((tx) =>
      this.voidInTransaction(tx, { tenantId, branchId, userId }, customerId, paymentId, dto.reason, null),
    );
  }

  /**
   * Reverse a payment in the caller's transaction: the browser route's, or a counter's signed
   * command (`counter` set, cash only), which hands the cash back out of the signer's open drawer.
   */
  async voidInTransaction(
    tx: Tx,
    actor: Actor,
    customerId: string,
    paymentId: string,
    rawReason: string,
    counter: CounterCash | null,
  ) {
    const { tenantId, branchId, userId } = actor;
    const reason = rawReason.trim();
    if (reason.length < 3) throw new BadRequestException("Give a reason of at least 3 characters.");

    await this.lockCustomer(tx, tenantId, customerId);
    const payment = await tx.customerPayment.findFirst({
      where: { id: paymentId, tenantId, customerId },
      select: {
        id: true,
        paymentNo: true,
        amount: true,
        method: true,
        branchId: true,
        createdAt: true,
        voidedAt: true,
        allocations: { select: { saleId: true, openingBalanceId: true } },
      },
    });
    if (!payment) throw new NotFoundException("Payment not found");
    if (counter) {
      if (payment.method !== "cash") {
        throw new BadRequestException("Only a cash payment goes back out of the drawer. Reverse card and wallet payments from the customer's account.");
      }
    } else if (payment.method === "cash") {
      // Reversing cash at a live branch hands drawer cash back, which is counter work there.
      await assertBrowserMayPostPhysical(tx, tenantId, payment.branchId);
    }
    if (payment.voidedAt) {
      throw new ConflictException({ code: "CUSTOMER_PAYMENT_VOIDED", message: `${payment.paymentNo} is already reversed.` });
    }
    const saleIds = payment.allocations.flatMap((a) => (a.saleId ? [a.saleId] : []));
    const openingBalanceIds = payment.allocations.flatMap((a) => (a.openingBalanceId ? [a.openingBalanceId] : []));
    await this.lockSales(tx, tenantId, saleIds);
    // Once a sale it paid has been refunded, the refund already gave back the paid part as money,
    // so putting the payment back on what's owed would charge the customer twice.
    const refundedSince = await tx.goodsReturn.count({
      where: { tenantId, saleId: { in: saleIds }, createdAt: { gt: payment.createdAt } },
    });
    if (refundedSince > 0) {
      throw new ConflictException({
        code: "CUSTOMER_PAYMENT_SALE_REFUNDED",
        message: `A sale that ${payment.paymentNo} paid has been refunded since, so the payment can't be reversed.`,
      });
    }

    const now = new Date();
    const result = await tx.customerPayment.updateMany({
      where: { id: paymentId, tenantId, customerId, voidedAt: null },
      data: { voidedAt: now, voidedBy: userId, voidReason: reason },
    });
    assertOneScopedMutation(result, "Payment");
    // At a counter the cash goes back out of the signer's open drawer, which must hold enough.
    const shiftId = counter
      ? await this.cashMovement(tx, actor, counter, "out", payment.id, payment.amount, `Customer payment reversed · ${payment.paymentNo}`)
      : null;

    // The sales it paid are owed again, so points their credit share earned go back.
    await this.loyaltyEarning?.takeBackForCreditReversal(tx, {
      tenantId,
      saleIds,
      customerPaymentId: payment.id,
      actorUserId: userId,
      now,
    });

    const owes = sumUnpaid(await creditSaleBalances(tx, tenantId, { customerId, onlyUnpaid: true }));
    await this.audit.log(
      {
        tenantId,
        branchId,
        actorUserId: userId,
        eventName: "customer_payment.voided",
        entityName: "customer_payment",
        entityId: payment.id,
        payload: {
          paymentNo: payment.paymentNo,
          customerId,
          amount: payment.amount.toFixed(2),
          reason,
          saleIds,
          ...(openingBalanceIds.length ? { openingBalanceIds } : {}),
          owesAfter: owes.toFixed(2),
          ...(counter ? counterAudit(counter, shiftId) : {}),
        },
      },
      tx,
    );

    const row = await tx.customerPayment.findFirstOrThrow({ where: { id: paymentId, tenantId }, select: PAYMENT_SELECT });
    return { payment: paymentView(row), owes: owes.toFixed(2) };
  }

  /** Drawer cash for a counter payment or its reversal, on the signer's own open shift. The shift id
   * goes on the payment when it is taken, so its drawer is the one the cash went into. */
  private async cashMovement(
    tx: Tx,
    actor: Actor,
    counter: CounterCash,
    direction: "in" | "out",
    paymentId: string,
    amount: Prisma.Decimal,
    reason: string,
  ) {
    const movement = await this.shifts.recordCashMovement(tx, {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      tillId: counter.command.tillId,
      userId: actor.userId,
      direction,
      amountMinor: toMinor(amount),
      reason,
      referenceType: direction === "in" ? "customer_payment" : "customer_payment_reversal",
      referenceId: paymentId,
    });
    if (direction === "in") {
      const linked = await tx.customerPayment.updateMany({
        where: { id: paymentId, tenantId: actor.tenantId },
        data: { shiftId: movement.shiftId },
      });
      assertOneScopedMutation(linked, "Payment");
    }
    return movement.shiftId;
  }


  async updateCredit(tenantId: string, branchId: string | undefined, userId: string, customerId: string, dto: UpdateCustomerCreditDto) {
    const creditLimit = dto.creditLimit === undefined || dto.creditLimit === null ? null : new Prisma.Decimal(dto.creditLimit);
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockCustomer(tx, tenantId, customerId);
      const result = await tx.customer.updateMany({
        where: { id: customerId, tenantId },
        data: { creditAllowed: dto.creditAllowed, creditLimit },
      });
      assertOneScopedMutation(result, "Customer");
      await this.audit.log(
        {
          tenantId,
          branchId,
          actorUserId: userId,
          eventName: "customer.credit_changed",
          entityName: "customer",
          entityId: customerId,
          payload: {
            before: { creditAllowed: before.creditAllowed, creditLimit: before.creditLimit?.toFixed(2) ?? null },
            after: { creditAllowed: dto.creditAllowed, creditLimit: creditLimit?.toFixed(2) ?? null },
          },
        },
        tx,
      );
      return { creditAllowed: dto.creditAllowed, creditLimit: creditLimit?.toFixed(2) ?? null };
    });
  }

  private async customerOrThrow(db: Tx | PrismaService, tenantId: string, customerId: string) {
    const customer = await db.customer.findFirst({
      where: { id: customerId, tenantId },
      select: { id: true, fullName: true, creditAllowed: true, creditLimit: true },
    });
    if (!customer) throw new NotFoundException("Customer not found");
    return customer;
  }

  private async lockCustomer(tx: Tx, tenantId: string, customerId: string) {
    await tx.$queryRaw`SELECT id FROM customer WHERE tenant_id = ${tenantId}::uuid AND id = ${customerId}::uuid FOR UPDATE`;
    return this.customerOrThrow(tx, tenantId, customerId);
  }

  private async lockSales(tx: Tx, tenantId: string, saleIds: string[]) {
    const ids = [...new Set(saleIds)].sort();
    if (ids.length === 0) return;
    await tx.$queryRaw`
      SELECT id FROM sale
      WHERE tenant_id = ${tenantId}::uuid AND id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
      ORDER BY id
      FOR UPDATE`;
  }

  /** The customer's unpaid credit sales, read again once their rows are locked. */
  private async lockUnpaidSales(tx: Tx, tenantId: string, customerId: string) {
    const candidates = await creditSaleBalances(tx, tenantId, { customerId, onlyUnpaid: true });
    // Opening balances need no row lock of their own: the customer row is already locked.
    await this.lockSales(
      tx,
      tenantId,
      candidates.filter((sale) => sale.kind === "sale").map((sale) => sale.saleId),
    );
    return creditSaleBalances(tx, tenantId, {
      customerId,
      saleIds: candidates.map((sale) => sale.saleId),
      onlyUnpaid: true,
    });
  }
}
