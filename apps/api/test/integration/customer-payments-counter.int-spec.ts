import { randomUUID } from "node:crypto";
import type {
  OnlineTerminalCommand,
  SignedPhysicalOperation,
  TerminalEnrollmentCommand,
  TerminalSessionCommand,
} from "@pharmaceylon/shared";
import { DesktopPosRollout, PaymentMethod, Prisma, PrismaClient, StockMovementType } from "@prisma/client";
import { AuditService } from "../../src/audit/audit.service";
import { CustomerPaymentsService } from "../../src/customers/customer-payments.service";
import { StockService } from "../../src/inventory/stock/stock.service";
import { createTenantAwarePrismaProxy } from "../../src/prisma/tenant-aware-prisma.proxy";
import { TaxService } from "../../src/pricing/tax.service";
import { SalesService } from "../../src/sales/sales.service";
import { AccessService } from "../../src/security/access.service";
import type { RequestUser } from "../../src/security/interfaces/authenticated-request.interface";
import { ManagementApprovalsService } from "../../src/security/management-approvals.service";
import { MandatoryOperationEvidence } from "../../src/security/mandatory-operation-evidence";
import { OperationAuthorizationService } from "../../src/security/operation-authorization.service";
import { SignedOperations } from "../../src/terminal-commands/signed-operations";
import { TerminalCommandExecutor } from "../../src/terminal-commands/terminal-command.executor";
import { LocalAttendanceVerifier, type AttendanceExpectation } from "../../src/terminals/local-attendance.verifier";
import { OperatingHoursEvidence } from "../../src/terminals/operating-hours.evidence";
import { TillShiftsService } from "../../src/terminals/shifts/till-shifts.service";
import { TerminalTrustService } from "../../src/terminals/terminal-trust.service";
import { boundedCanonical, sha256 } from "../../src/terminals/terminal-wire";
import { terminalDevice } from "../fixtures/terminal-device";
import { createPrisma, createTenant, daysFromToday, openTestShift, type TenantFixture } from "./fixtures";

/**
 * Customer payments at the counter: cash a customer pays back against credit goes into the
 * signer's open shift drawer through a signed command, also at a branch live on PharmaCeylon POS
 * where the browser refuses cash; reversing one hands the cash back out of the drawer.
 */
const prisma: PrismaClient = createPrisma();
const proxy = createTenantAwarePrismaProxy(prisma);

class FixtureAttendance extends LocalAttendanceVerifier {
  readonly proofs = new Map<string, AttendanceExpectation>();
  allow(
    p: TerminalEnrollmentCommand | TerminalSessionCommand | OnlineTerminalCommand<unknown>,
    purpose: AttendanceExpectation["purpose"],
  ) {
    const id = randomUUID();
    this.proofs.set(id, {
      purpose,
      identity: p.identity,
      actorUserId: "requestedByUserId" in p ? p.requestedByUserId : p.session.staffUserId,
      registerId: "registerId" in p ? p.registerId : p.session.registerId,
      tillId: "tillId" in p ? p.tillId : p.session.tillId,
      payloadDigest: sha256(boundedCanonical(p)),
    });
    return id;
  }
  override async verify(_tx: Prisma.TransactionClient, proofId: string, expected: AttendanceExpectation) {
    if (boundedCanonical(this.proofs.get(proofId) ?? {}) !== boundedCanonical(expected))
      throw new Error("Unverified attendance");
    return proofId;
  }
}
class OpenHours extends MandatoryOperationEvidence {
  override async hours() {}
}

const audit = new AuditService(proxy as never);
const access = new AccessService(proxy as never, {} as never);
const approvals = new ManagementApprovalsService(access, audit);
const attendance = new FixtureAttendance();
const trust = new TerminalTrustService(access, audit, attendance);
const authorization = new OperationAuthorizationService(access, trust, new OpenHours(), approvals);
const shifts = new TillShiftsService(proxy as never, trust, new OperatingHoursEvidence(), access, audit, {} as never);
const payments = new CustomerPaymentsService(proxy as never, audit, shifts);
const operations = new SignedOperations(
  {} as never, {} as never, {} as never, {} as never, {} as never, {} as never,
  {} as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never, payments,
);
const executor = new TerminalCommandExecutor(proxy as never, trust, authorization, operations, audit, access);
const stock = new StockService();
const sales = new SalesService(
  prisma as never,
  audit,
  new TaxService({ get: () => "0" } as never),
  {} as never,
  { assertCanSell: async () => undefined } as never,
  stock,
);

const PAY = "POST /api/v1/customers/:id/payments" satisfies SignedPhysicalOperation;
const REVERSE = "POST /api/v1/customers/:id/payments/:paymentId/void" satisfies SignedPhysicalOperation;

let fx: TenantFixture;
let batchId: string;
const branch = () => fx.mainBranchId;
const user = (userId: string): RequestUser => ({
  userId, tenantId: fx.tenantId, tokenVersion: 0, branchRoles: [], email: "counter-pay@it.test",
  fullName: "Counter payment actor", authMethod: "bearer",
});
const tx = <T>(run: (c: Prisma.TransactionClient) => Promise<T>) => prisma.$transaction(run, { timeout: 15_000 });

async function counterFor(who: string, openShift = true, openingCashMinor = 0) {
  const owner = user(fx.ownerId);
  const device = terminalDevice();
  const counter = await tx((c) => trust.createCounter(c, owner, branch(), `Counter ${randomUUID()}`));
  const enrollment = await tx((c) => trust.beginEnrollment(c, owner, branch(), {
    registerId: counter.id, label: "Desk", keyId: randomUUID(), publicKeyHex: device.publicKeyHex,
  }));
  const identity = await tx((c) => trust.finishEnrollment(c, owner, branch(),
    device.sign(enrollment, enrollment.identity.keyId), attendance.allow(enrollment, "enrollment")));
  const staff = user(who);
  const sessionPayload = await tx((c) => trust.beginSession(c, staff, branch(), identity));
  const session = await tx((c) => trust.finishSession(c, staff, branch(),
    device.sign(sessionPayload, identity.keyId), attendance.allow(sessionPayload, "session")));
  const shiftId = openShift ? await openTestShift(prisma, fx.tenantId, session.workSessionId, openingCashMinor) : null;
  return { device, identity, session, staff, shiftId };
}
type Counter = Awaited<ReturnType<typeof counterFor>>;

async function run(counter: Counter, operation: SignedPhysicalOperation, body: unknown) {
  const payload = await executor.prepare(counter.staff, branch(), {
    workSessionId: counter.session.workSessionId, operation, body,
    approvalEvidenceId: null, pharmacistEvidenceId: null, operatingHoursExceptionId: null,
  }) as OnlineTerminalCommand<unknown>;
  return executor.execute(counter.staff, branch(), {
    command: counter.device.sign(payload, counter.identity.keyId),
    attendanceProofId: attendance.allow(payload, "command"),
  });
}
const payBody = (customerId: string, amountMinor: number, allocations: Array<{ saleId: string; amountMinor: number }> = []) =>
  ({ customerId, amountMinor, allocations, reference: null, notes: null });

async function customerOwing(label: string, ...prices: string[]) {
  const customer = await prisma.customer.create({
    data: {
      tenantId: fx.tenantId,
      fullName: `Counter credit ${label}`,
      phone: `07${Math.floor(1e8 + Math.random() * 9e8)}`,
      creditAllowed: true,
    },
  });
  const saleIds: string[] = [];
  for (const price of prices) {
    const sale = await sales.checkout(fx.tenantId, branch(), fx.ownerId, [], {
      customerId: customer.id,
      items: [{ productId: fx.productId, batchId, qty: 1, unitPrice: price }],
      payments: [{ method: PaymentMethod.credit, amount: price }],
    } as never, undefined);
    saleIds.push((sale as { id: string }).id);
  }
  return { customerId: customer.id, saleIds };
}
const movements = (shiftId: string | null) =>
  prisma.tillCashMovement.findMany({ where: { tenantId: fx.tenantId, shiftId: shiftId! }, orderBy: { recordedAt: "asc" } });
const setRollout = (rollout: DesktopPosRollout) =>
  prisma.branch.update({
    where: { id: branch() },
    data: rollout === DesktopPosRollout.live
      ? { desktopPosRollout: rollout, desktopPosLiveAt: new Date(), posFallbackStartedAt: null, posFallbackEndsAt: null }
      : { desktopPosRollout: rollout, desktopPosLiveAt: null },
  });

beforeAll(async () => {
  fx = await createTenant(prisma, "customer-payments-counter");
  await prisma.userBranchRole.createMany({ data: [
    { tenantId: fx.tenantId, branchId: branch(), userId: fx.ownerId, role: "owner" },
    { tenantId: fx.tenantId, branchId: branch(), userId: fx.managerId, role: "manager" },
    { tenantId: fx.tenantId, branchId: branch(), userId: fx.clerkId, role: "cashier" },
  ] });
  const batch = await prisma.batch.create({
    data: {
      tenantId: fx.tenantId,
      branchId: branch(),
      productId: fx.productId,
      batchNo: `CPC-${randomUUID().slice(0, 6)}`,
      expiryDate: daysFromToday(365),
      costPrice: "10.00",
      sellingPrice: "1000.00",
      supplierId: fx.supplierId,
    },
  });
  batchId = batch.id;
  await prisma.$transaction((c) =>
    stock.receive(
      c,
      { tenantId: fx.tenantId, branchId: branch(), userId: fx.ownerId, referenceType: "adjustment", referenceId: randomUUID() },
      [{ productId: fx.productId, batchId, qty: 200, movementType: StockMovementType.opening_stock }],
    ),
  );
});
afterAll(async () => {
  await setRollout(DesktopPosRollout.not_live).catch(() => undefined);
  await prisma.$disconnect();
});

describe("customer payments at the counter", () => {
  it("puts a cashier's cash payment in their shift drawer, at a branch live on PharmaCeylon POS", async () => {
    const { customerId, saleIds } = await customerOwing("drawer", "1000.00", "500.00");
    const counter = await counterFor(fx.clerkId);
    await setRollout(DesktopPosRollout.live);
    try {
      // The browser route refuses cash here; the counter takes it.
      await expect(
        payments.record(fx.tenantId, branch(), fx.clerkId, customerId, { amount: "600.00", method: "cash", requestId: randomUUID() } as never),
      ).rejects.toMatchObject({ response: { code: "TERMINAL_REQUIRED" } });

      const receipt = await run(counter, PAY, payBody(customerId, 60_000));
      expect(receipt.result).toMatchObject({
        type: "customer_payment.recorded",
        customerId,
        amountMinor: 60_000,
        owesMinor: 90_000,
        settledSaleIds: [],
        allocations: [{ saleId: saleIds[0], amountMinor: 60_000 }],
        effect: "applied",
      });
      const payment = await prisma.customerPayment.findFirstOrThrow({
        where: { tenantId: fx.tenantId, id: (receipt.result as { customerPaymentId: string }).customerPaymentId },
      });
      expect(payment).toMatchObject({ method: "cash", shiftId: counter.shiftId, createdBy: fx.clerkId });
      expect(await movements(counter.shiftId)).toMatchObject([
        { direction: "in", amountMinor: 60_000, referenceType: "customer_payment", referenceId: payment.id },
      ]);
      const recorded = await prisma.auditEvent.findFirstOrThrow({
        where: { tenantId: fx.tenantId, entityId: payment.id, eventName: "customer_payment.recorded" },
      });
      expect(recorded.payload).toMatchObject({ shiftId: counter.shiftId, terminalId: counter.identity.terminalId });
    } finally {
      await setRollout(DesktopPosRollout.not_live);
    }
  });

  it("shows the counter what a customer owes, oldest sale first, and their recent payments", async () => {
    const { customerId, saleIds } = await customerOwing("account", "700.00", "300.00");
    const counter = await counterFor(fx.clerkId);
    await run(counter, PAY, payBody(customerId, 70_000));
    const account = await payments.account(fx.tenantId, customerId);
    expect(account).toMatchObject({
      customerId,
      owes: "300.00",
      creditAllowed: true,
      creditLimit: null,
      unpaidSales: [{ saleId: saleIds[1], unpaidAmount: "300.00" }],
      payments: [{ amount: "700.00", method: "cash", voidedAt: null }],
    });
  });

  it("pays the sales staff chose, and refuses chosen lines that don't add up", async () => {
    const { customerId, saleIds } = await customerOwing("chosen", "300.00", "200.00");
    const counter = await counterFor(fx.clerkId);
    await expect(run(counter, PAY, payBody(customerId, 20_000, [{ saleId: saleIds[1], amountMinor: 10_000 }])))
      .rejects.toMatchObject({ response: { code: "INVALID_COMMAND" } });
    const receipt = await run(counter, PAY, payBody(customerId, 20_000, [{ saleId: saleIds[1], amountMinor: 20_000 }]));
    expect(receipt.result).toMatchObject({ settledSaleIds: [saleIds[1]], owesMinor: 30_000 });
  });

  it("needs an open shift on the till", async () => {
    const { customerId } = await customerOwing("no shift", "100.00");
    const counter = await counterFor(fx.clerkId, false);
    await expect(run(counter, PAY, payBody(customerId, 5_000))).rejects.toMatchObject({ response: { code: "SHIFT_REQUIRED" } });
    expect(await prisma.customerPayment.count({ where: { tenantId: fx.tenantId, customerId } })).toBe(0);
  });

  it("lets a manager reverse a cash payment out of the drawer, but not a cashier", async () => {
    const { customerId } = await customerOwing("reverse", "800.00");
    const cashier = await counterFor(fx.clerkId);
    const taken = await run(cashier, PAY, payBody(customerId, 80_000));
    const customerPaymentId = (taken.result as { customerPaymentId: string }).customerPaymentId;

    await expect(run(cashier, REVERSE, { customerId, customerPaymentId, reason: "Wrong customer" }))
      .rejects.toMatchObject({ response: { code: "PERMISSION_DENIED" } });

    // The drawer at the manager's till has to hold the cash it hands back.
    const shortManager = await counterFor(fx.managerId, true, 1_000);
    await expect(run(shortManager, REVERSE, { customerId, customerPaymentId, reason: "Wrong customer" }))
      .rejects.toMatchObject({ response: { code: "INSUFFICIENT_DRAWER_CASH" } });

    const manager = await counterFor(fx.managerId, true, 100_000);
    const reversed = await run(manager, REVERSE, { customerId, customerPaymentId, reason: "Wrong customer" });
    expect(reversed.result).toMatchObject({ type: "customer_payment.reversed", amountMinor: 80_000, owesMinor: 80_000 });
    expect(await movements(manager.shiftId)).toMatchObject([
      { direction: "out", amountMinor: 80_000, referenceType: "customer_payment_reversal", referenceId: customerPaymentId },
    ]);
    await expect(run(manager, REVERSE, { customerId, customerPaymentId, reason: "Again" }))
      .rejects.toMatchObject({ response: { code: "CUSTOMER_PAYMENT_VOIDED" } });
  });

  it("leaves card and wallet reversals to the customer's account", async () => {
    const { customerId } = await customerOwing("card", "400.00");
    const card = await payments.record(fx.tenantId, branch(), fx.ownerId, customerId,
      { amount: "400.00", method: "card", requestId: randomUUID() } as never);
    const manager = await counterFor(fx.managerId, true, 100_000);
    await expect(run(manager, REVERSE, { customerId, customerPaymentId: card.payment.id, reason: "Card declined" }))
      .rejects.toMatchObject({ status: 400 });
  });
});
