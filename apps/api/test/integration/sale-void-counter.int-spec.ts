import { randomUUID } from "node:crypto";
import * as bcrypt from "bcrypt";
import type {
  OnlineTerminalCommand,
  SignedOperationResult,
  TerminalEnrollmentCommand,
  TerminalSessionCommand,
} from "@pharmaceylon/shared";
import { PaymentMethod, Prisma, PrismaClient } from "@prisma/client";
import { AuditService } from "../../src/audit/audit.service";
import { StockService } from "../../src/inventory/stock/stock.service";
import { TaxService } from "../../src/pricing/tax.service";
import { createTenantAwarePrismaProxy } from "../../src/prisma/tenant-aware-prisma.proxy";
import { ApproverCoSignService } from "../../src/sales/approver-cosign.service";
import { PharmacistApprovalService } from "../../src/sales/pharmacist-approval.service";
import { SaleVoidService } from "../../src/sales/sale-void.service";
import { SalesService } from "../../src/sales/sales.service";
import { AccessService } from "../../src/security/access.service";
import type { RequestUser } from "../../src/security/interfaces/authenticated-request.interface";
import { ManagementApprovalsService } from "../../src/security/management-approvals.service";
import { MandatoryOperationEvidence } from "../../src/security/mandatory-operation-evidence";
import { OperationAuthorizationService } from "../../src/security/operation-authorization.service";
import { PermissionsService } from "../../src/security/permissions.service";
import { SignedOperations } from "../../src/terminal-commands/signed-operations";
import { TerminalCommandExecutor } from "../../src/terminal-commands/terminal-command.executor";
import { LocalAttendanceVerifier, type AttendanceExpectation } from "../../src/terminals/local-attendance.verifier";
import { OperatingHoursEvidence } from "../../src/terminals/operating-hours.evidence";
import { TillShiftsService } from "../../src/terminals/shifts/till-shifts.service";
import { TerminalTrustService } from "../../src/terminals/terminal-trust.service";
import { boundedCanonical, sha256 } from "../../src/terminals/terminal-wire";
import { terminalDevice } from "../fixtures/terminal-device";
import { createPrisma, createStockedBatch, createTenant, openTestShift, type TenantFixture, withoutRandomIds } from "./fixtures";

/**
 * SH1 #530: voiding a sale at the counter. The seller's own open shift only, always with a
 * manager's PIN, bound to this sale and reason; the stock goes back and the drawer's expected cash
 * leaves the sale out.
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
const permissions = new PermissionsService(proxy as never, { get: () => 300 } as never);
const pins = new PharmacistApprovalService(proxy as never, audit, permissions, {} as never, {
  switchedOff: async () => undefined,
} as never);
const coSign = new ApproverCoSignService(proxy as never, access, pins);
const stock = new StockService();
const sales = new SalesService(
  proxy as never, audit, new TaxService({ get: () => "0" } as never), pins,
  { assertCanSell: async () => undefined } as never, stock,
);
const voids = new SaleVoidService(proxy as never, audit, access, approvals, sales, shifts, coSign);
const none = {} as never;
const operations = new SignedOperations(
  none, none, none, none, none, none, none, none, none, none, none, none, none, none, voids,
);
const executor = new TerminalCommandExecutor(proxy as never, trust, authorization, operations, audit, access);

const VOID = "POST /api/v1/sales/:id/void" as const;
const PIN = "2468";
const REASON = "Rung up by mistake";

let fx: TenantFixture;
let batchId: string;
let counter: Counter;
const branch = () => fx.mainBranchId;
const user = (userId: string): RequestUser => ({
  userId, tenantId: fx.tenantId, tokenVersion: 0, branchRoles: [], email: "void@it.test",
  fullName: "Void actor", authMethod: "bearer",
});
const tx = <T>(run: (c: Prisma.TransactionClient) => Promise<T>) => prisma.$transaction(run, { timeout: 15_000 });
const code = (promise: Promise<unknown>) =>
  promise.then(
    () => "ok",
    (e: { response?: { code?: string } }) => e.response?.code ?? String(e),
  );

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

/** Two units at 100.00, rung up by the counter's seller in its open shift. */
async function sell(at: Counter, payments: { method: PaymentMethod; amount: string }[] = [{ method: PaymentMethod.cash, amount: "500.00" }]) {
  const sale = await sales.checkout(fx.tenantId, branch(), at.staff.userId, [], {
    items: [{ productId: fx.productId, batchId, qty: 2, unitPrice: "100.00" }],
    payments,
  } as never, randomUUID());
  await prisma.sale.update({ where: { id: sale!.id }, data: { shiftId: at.shiftId } });
  await prisma.salePayment.updateMany({ where: { saleId: sale!.id }, data: { shiftId: at.shiftId } });
  return sale!.id;
}
const approve = (at: Counter, saleId: string, approverUserId = fx.managerId, pin = PIN, reason = REASON) =>
  voids.approve(at.staff, branch(), saleId, { reason, coSign: { approverUserId, pin } });
async function signed(at: Counter, body: { saleId: string; reason: string; reversalConfirmed: boolean }, approvalId: string | null) {
  const payload = await executor.prepare(at.staff, branch(), {
    workSessionId: at.session.workSessionId, operation: VOID, body,
    approvalEvidenceId: approvalId, pharmacistEvidenceId: null, operatingHoursExceptionId: null,
  }) as OnlineTerminalCommand<unknown>;
  return { command: at.device.sign(payload, at.identity.keyId), attendanceProofId: attendance.allow(payload, "command") };
}
async function run(at: Counter, saleId: string, approvalId: string, over: { reason?: string; reversalConfirmed?: boolean } = {}) {
  const receipt = await executor.execute(at.staff, branch(),
    await signed(at, { saleId, reason: REASON, reversalConfirmed: false, ...over }, approvalId));
  return receipt.result as SignedOperationResult[typeof VOID];
}
const onHand = async () => (await prisma.batchStock.findUniqueOrThrow({ where: { batchId } })).onHandQty;
const statusOf = async (id: string) => (await prisma.sale.findUniqueOrThrow({ where: { id } })).status;
const expectedCash = async (at: Counter) =>
  (await shifts.current(at.staff, branch(), at.session.workSessionId)).current!.summary.expectedCashMinor;

beforeAll(async () => {
  fx = await createTenant(prisma, "sale-void-counter");
  await prisma.userBranchRole.createMany({ data: [
    { tenantId: fx.tenantId, branchId: branch(), userId: fx.ownerId, role: "owner" },
    { tenantId: fx.tenantId, branchId: branch(), userId: fx.managerId, role: "manager" },
    { tenantId: fx.tenantId, branchId: branch(), userId: fx.clerkId, role: "cashier" },
  ] });
  await prisma.appUser.updateMany({
    where: { id: { in: [fx.managerId, fx.clerkId] } },
    data: { posPinHash: await bcrypt.hash(PIN, 4) },
  });
  batchId = await createStockedBatch(prisma, stock, fx, { qty: 500 });
  counter = await counterFor(fx.clerkId, true, 100_000);
});
afterEach(async () => {
  await prisma.tenantSettings.updateMany({ where: { tenantId: fx.tenantId }, data: { selfApprovalRoleKeys: ["owner", "manager"] } });
  await prisma.appUser.updateMany({ where: { tenantId: fx.tenantId }, data: { failedPosPinAttempts: 0, posPinLockedUntil: null } });
});
afterAll(() => prisma.$disconnect());

describe("voiding a sale at the counter", () => {
  it("puts the stock back, takes the cash off the drawer and records who approved it and why", async () => {
    const [stockBefore, cashBefore] = [await onHand(), await expectedCash(counter)];
    const saleId = await sell(counter);
    expect(await onHand()).toBe(stockBefore - 2);
    expect(await expectedCash(counter)).toBe(cashBefore + 20_000);

    const { approvalId } = await approve(counter, saleId);
    // The approval alone moves nothing.
    expect(await statusOf(saleId)).toBe("posted");
    // Paid with 500.00, 300.00 change given: 200.00 comes back out of the drawer.
    expect(await run(counter, saleId, approvalId)).toMatchObject({
      type: "sale.voided", saleId, approvalId, amountMinor: 20_000,
      paidBack: [{ method: "cash", amountMinor: 20_000 }], effect: "applied",
    });

    expect(await statusOf(saleId)).toBe("voided");
    expect(await onHand()).toBe(stockBefore);
    expect(await expectedCash(counter)).toBe(cashBefore);
    const event = await prisma.auditEvent.findFirstOrThrow({ where: { tenantId: fx.tenantId, eventName: "sale.voided", entityId: saleId } });
    expect(event.actorUserId).toBe(fx.clerkId);
    expect(event.payload).toMatchObject({ reason: REASON, approvedByUserId: fx.managerId, approvalId, shiftId: counter.shiftId });
    const trail = await prisma.auditEvent.findMany({ where: { tenantId: fx.tenantId } });
    expect(withoutRandomIds(JSON.stringify(trail))).not.toContain(`"${PIN}"`);

    expect(await code(approve(counter, saleId))).toBe("SALE_ALREADY_VOIDED");
    expect(await onHand()).toBe(stockBefore);
  });

  it("answers a resend with the first receipt and voids once", async () => {
    const saleId = await sell(counter);
    const { approvalId } = await approve(counter, saleId);
    const request = await signed(counter, { saleId, reason: REASON, reversalConfirmed: false }, approvalId);
    const first = await executor.execute(counter.staff, branch(), request);
    const stockAfter = await onHand();
    const again = await executor.execute(counter.staff, branch(), request);
    expect(again).toMatchObject({ replayed: true, receiptId: first.receiptId });
    expect(await onHand()).toBe(stockAfter);
  });

  it("needs a manager's PIN: not a cashier's, not a wrong one, and no approval means no void", async () => {
    const saleId = await sell(counter);
    expect(await code(approve(counter, saleId, fx.managerId, "1111"))).toBe("APPROVER_PIN_INCORRECT");
    expect(await code(approve(counter, saleId, fx.clerkId))).toBe("APPROVER_IS_SELF");
    await expect(signed(counter, { saleId, reason: REASON, reversalConfirmed: false }, null)).rejects.toBeDefined();
    expect(await statusOf(saleId)).toBe("posted");
  });

  it("spends an approval only on the sale and reason it was given for, and only in time", async () => {
    const [saleId, other] = [await sell(counter), await sell(counter)];
    const { approvalId } = await approve(counter, saleId);
    expect(await code(run(counter, other, approvalId))).not.toBe("ok");
    expect(await code(run(counter, saleId, approvalId, { reason: "Something quite different" }))).toBe("APPROVAL_INVALID");
    await prisma.managementApproval.update({
      where: { id: approvalId },
      data: { approvedAt: new Date(Date.now() - 600_000), expiresAt: new Date(Date.now() - 1_000) },
    }).then(
      async () => expect(await code(run(counter, saleId, approvalId))).toBe("APPROVAL_EXPIRED"),
      // Evidence is immutable in the database: nobody can lengthen an approval either.
      (error: unknown) => expect(String(error)).toMatch(/immutable|append|management_approval/i),
    );
    expect([await statusOf(saleId), await statusOf(other)]).toEqual(["posted", "posted"]);
  });

  it("asks for a card payment to be reversed first", async () => {
    const saleId = await sell(counter, [{ method: PaymentMethod.card, amount: "200.00" }]);
    const { approvalId } = await approve(counter, saleId);
    expect(await code(run(counter, saleId, approvalId))).toBe("VOID_REVERSAL_NOT_CONFIRMED");
    expect(await run(counter, saleId, approvalId, { reversalConfirmed: true }))
      .toMatchObject({ paidBack: [{ method: "card", amountMinor: 20_000 }] });
  });

  it("refuses a sale with a refund waiting", async () => {
    const saleId = await sell(counter);
    const request = await prisma.saleRefundRequest.create({ data: {
      tenantId: fx.tenantId, branchId: branch(), saleId, requestNumber: "RFR-VOID-1", amount: "100.00", reason: "Changed mind",
      lines: [{ productId: fx.productId, batchId, qty: 1, unitPrice: "100.00", disposition: "restock" }],
      approvalRequired: false, requestedBy: fx.clerkId,
    } });
    expect(await code(approve(counter, saleId))).toBe("VOID_REFUND_WAITING");
    await prisma.saleRefundRequest.update({ where: { id: request.id }, data: { status: "cancelled", cancelledBy: fx.clerkId, cancelledAt: new Date() } });
    expect(await code(approve(counter, saleId))).toBe("ok");
  });

  it("voids only in the seller's own shift, until it closes", async () => {
    const saleId = await sell(counter);
    const { approvalId } = await approve(counter, saleId);
    // Someone else's counter, even with an approval in hand.
    const manager = await counterFor(fx.managerId, true, 100_000);
    expect(await code(approve(manager, saleId))).toBe("VOID_NOT_THIS_SHIFT");
    expect(await code(run(manager, saleId, approvalId))).toBe("VOID_NOT_THIS_SHIFT");
    // The drawer is counted: too late, though the approval is still in date.
    await shifts.close(counter.staff, branch(), counter.session.workSessionId, counter.shiftId!, {
      commandId: randomUUID(), closingCount: { totalMinor: 0, lines: [] },
    } as never);
    expect(await code(run(counter, saleId, approvalId))).toBe("VOID_NOT_THIS_SHIFT");
    expect(await code(approve(counter, saleId))).toBe("VOID_NOT_THIS_SHIFT");
    expect(await statusOf(saleId)).toBe("posted");
  });

  it("lets a manager void their own sale with their own PIN, unless the tenant says otherwise", async () => {
    const manager = await counterFor(fx.managerId, true, 100_000);
    const saleId = await sell(manager);
    await prisma.tenantSettings.upsert({
      where: { tenantId: fx.tenantId },
      create: { tenantId: fx.tenantId, selfApprovalRoleKeys: ["owner"] },
      update: { selfApprovalRoleKeys: ["owner"] },
    });
    expect(await code(approve(manager, saleId))).toBe("APPROVER_IS_SELF");
    await prisma.tenantSettings.update({ where: { tenantId: fx.tenantId }, data: { selfApprovalRoleKeys: ["owner", "manager"] } });
    const { approvalId } = await approve(manager, saleId);
    expect((await run(manager, saleId, approvalId)).type).toBe("sale.voided");
  });
});
