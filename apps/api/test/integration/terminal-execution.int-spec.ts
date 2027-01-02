import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as bcrypt from "bcrypt";
import { Prisma, PrismaClient } from "@prisma/client";
import type {
  LocalAttendanceAttestation,
  OnlineCommandReceipt,
  OnlineTerminalCommand,
  SignedPhysicalOperation,
  TerminalEnrollmentCommand,
  TerminalSessionCommand,
  WindowsSessionEvidence,
} from "@pharmaceylon/shared";
import { AuditService, type AuditInput } from "../../src/audit/audit.service";
import { CategoryTaxonomyService } from "../../src/catalog/category-taxonomy.service";
import { PharmacistCosignService } from "../../src/clinical/pharmacist-cosign.service";
import { PharmacistRegistrationService } from "../../src/clinical/pharmacist-registration.service";
import { businessDateKey } from "../../src/common/business-date.util";
import { PrescriptionLifecycleService } from "../../src/customers/prescription-lifecycle.service";
import { PrescriptionsService } from "../../src/customers/prescriptions.service";
import { AdjustmentService } from "../../src/inventory/adjustment.service";
import { InventoryController } from "../../src/inventory/inventory.controller";
import { InventoryService } from "../../src/inventory/inventory.service";
import { StockService } from "../../src/inventory/stock/stock.service";
import { StockReadService } from "../../src/inventory/stock/stock-read.service";
import { createTenantAwarePrismaProxy } from "../../src/prisma/tenant-aware-prisma.proxy";
import { ImportStockService } from "../../src/product-import/import-stock.service";
import { ProductImportService } from "../../src/product-import/product-import.service";
import { HeldDeliveryService } from "../../src/purchasing/held-delivery.service";
import { PurchasingService } from "../../src/purchasing/purchasing.service";
import { PharmacistApprovalService } from "../../src/sales/pharmacist-approval.service";
import { AccessService } from "../../src/security/access.service";
import { PermissionsService } from "../../src/security/permissions.service";
import { WorkerAuthority } from "../../src/security/worker-authority";
import type { RequestUser } from "../../src/security/interfaces/authenticated-request.interface";
import { ManagementApprovalsService } from "../../src/security/management-approvals.service";
import { MandatoryOperationEvidence } from "../../src/security/mandatory-operation-evidence";
import { OperationAuthorizationService } from "../../src/security/operation-authorization.service";
import { StocktakesService } from "../../src/stocktakes/stocktakes.service";
import { CounterWorkService } from "../../src/terminal-commands/counter-work.service";
import { PharmacistCosigns } from "../../src/terminal-commands/pharmacist-cosigns.service";
import { SignedOperations } from "../../src/terminal-commands/signed-operations";
import { TerminalCommandExecutor } from "../../src/terminal-commands/terminal-command.executor";
import { AttendanceProofsService } from "../../src/terminals/attendance-proofs.service";
import {
  LocalAttendanceVerifier,
  type AttendanceExpectation,
} from "../../src/terminals/local-attendance.verifier";
import { TerminalTrustService } from "../../src/terminals/terminal-trust.service";
import { boundedCanonical, sha256 } from "../../src/terminals/terminal-wire";
import { terminalDevice } from "../fixtures/terminal-device";
import {
  actor,
  batchTotals,
  createPrisma,
  createStockedBatch,
  createTenant,
  daysFromToday,
  type TenantFixture,
} from "./fixtures";

const prisma: PrismaClient = createPrisma();
const proxy = createTenantAwarePrismaProxy(prisma);

/** Test-only: fail one named audit event, to prove audit failures roll back everything. */
class InjectableAudit extends AuditService {
  failOn: string | null = null;
  override async log(input: AuditInput, client?: Prisma.TransactionClient) {
    if (input.eventName === this.failOn) throw new Error(`Injected ${input.eventName} audit failure`);
    return super.log(input, client);
  }
}
/** Test-only independent attendance authority, as in terminal-verification.int-spec.ts. */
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
/** Test-only hours provider; production still fails closed with BRANCH_HOURS_NOT_CONFIGURED. */
class OpenHours extends MandatoryOperationEvidence {
  override async hours() {}
}

const audit = new InjectableAudit(proxy as never);
const stock = new StockService();
const read = new StockReadService(proxy as never);
const access = new AccessService(proxy as never, {} as never);
const approvals = new ManagementApprovalsService(access, audit);
const attendance = new FixtureAttendance();
const trust = new TerminalTrustService(access, audit, attendance);
const registrations = new PharmacistRegistrationService(proxy as never, access, audit);
const cosignEvidence = new PharmacistCosignService(registrations, audit);
const authorization = new OperationAuthorizationService(access, trust,
  new OpenHours(undefined, undefined, registrations, cosignEvidence), approvals);
const prescriptions = new PrescriptionsService(proxy as never, audit);
const prescriptionLifecycle = new PrescriptionLifecycleService(proxy as never, audit, access, prescriptions);
const notifications = { notifyByPermission: jest.fn().mockResolvedValue(1), refreshApprovers: jest.fn().mockResolvedValue(1), notifyUser: jest.fn().mockResolvedValue(undefined) };
const stocktakes = new StocktakesService(proxy as never, audit, stock, access, approvals);
const inventory = new InventoryService(proxy as never, audit, stock, read);
const adjustments = new AdjustmentService(proxy as never, inventory, notifications as never, audit, access, approvals);
const deliveries = new HeldDeliveryService(proxy as never,
  new PurchasingService(proxy as never, audit, stock, read), notifications as never, audit, access, approvals);
const importStock = new ImportStockService(proxy as never, stock, audit, access);
let runImport: (() => Promise<void>) | undefined;
const imports = new ProductImportService(proxy as never, audit, new CategoryTaxonomyService(proxy as never),
  { start: (_j: string, _t: string, id: string, work: (ctx: unknown) => Promise<void>) => {
    runImport = () => work({ jobId: id, importId: id, progress: () => {} });
  } } as never, { refresh: async () => {} } as never, stock, new WorkerAuthority(access));
const operations = new SignedOperations(stocktakes, adjustments, inventory, deliveries, importStock, imports, {} as never, {} as never, {} as never, {} as never, {} as never, prescriptions,
  undefined, undefined, undefined, prescriptionLifecycle);
const executor = new TerminalCommandExecutor(proxy as never, trust, authorization, operations, audit, access);
const pinApprovals = new PharmacistApprovalService(proxy as never, audit,
  new PermissionsService(proxy as never, { get: () => 30 } as never), registrations,
  { switchedOff: async () => undefined } as never);
const cosigns = new PharmacistCosigns(proxy as never, trust, access, pinApprovals, cosignEvidence, operations);

let fx: TenantFixture;
let foreign: TenantFixture;
const branch = () => fx.mainBranchId;
const user = (userId: string, tenantId = fx.tenantId): RequestUser => ({
  userId, tenantId, tokenVersion: 0, branchRoles: [], email: "exec@it.test", fullName: "Executor",
  authMethod: "bearer",
});
const tx = <T>(run: (c: Prisma.TransactionClient) => Promise<T>) => prisma.$transaction(run, { timeout: 15_000 });

/** An enrolled counter with an authorized staff session for `who`, through the real trust service. */
async function counterFor(who: string) {
  const owner = user(fx.ownerId);
  const device = terminalDevice();
  const counter = await tx(c => trust.createCounter(c, owner, branch(), `Counter ${randomUUID()}`));
  const enrollment = await tx(c => trust.beginEnrollment(c, owner, branch(), {
    registerId: counter.id, label: "Desk", keyId: randomUUID(), publicKeyHex: device.publicKeyHex,
  }));
  const identity = await tx(c => trust.finishEnrollment(c, owner, branch(),
    device.sign(enrollment, enrollment.identity.keyId), attendance.allow(enrollment, "enrollment")));
  const staff = user(who);
  const sessionPayload = await tx(c => trust.beginSession(c, staff, branch(), identity));
  const session = await tx(c => trust.finishSession(c, staff, branch(),
    device.sign(sessionPayload, identity.keyId), attendance.allow(sessionPayload, "session")));
  return { device, identity, session, staff };
}
type Counter = Awaited<ReturnType<typeof counterFor>>;

async function signedCommand(counter: Counter, operation: SignedPhysicalOperation, body: unknown,
  approvalEvidenceId: string | null, pharmacistEvidenceId: string | null = null) {
  const payload = await executor.prepare(counter.staff, branch(), {
    workSessionId: counter.session.workSessionId, operation, body, approvalEvidenceId,
    pharmacistEvidenceId, operatingHoursExceptionId: null,
  }) as OnlineTerminalCommand<unknown>;
  return {
    payload,
    request: {
      command: counter.device.sign(payload, counter.identity.keyId),
      attendanceProofId: attendance.allow(payload, "command"),
    },
  };
}
const run = (counter: Counter, request: unknown, who = counter.staff, branchId = branch()) =>
  executor.execute(who, branchId, request);

// ── domain fixtures ─────────────────────────────────────────────────────────────
async function approvedStocktake(countedQty = 47, stocked = 50, approverId = fx.ownerId) {
  const batchId = await createStockedBatch(prisma, stock, fx, { qty: stocked });
  const counter = actor(fx.clerkId, ["stocktakes.use"]);
  const reviewer = actor(fx.managerId, "all", { canSelfApprove: true });
  const created = await stocktakes.create(fx.tenantId, branch(), fx.clerkId,
    { scope: "custom", batchIds: [batchId], counterIds: [fx.clerkId] }, counter);
  await stocktakes.start(fx.tenantId, branch(), fx.clerkId, created.id, counter);
  await stocktakes.upsertLines(fx.tenantId, branch(), fx.clerkId, created.id,
    { lines: [{ batchId, countedQty }] }, counter);
  await stocktakes.submit(fx.tenantId, branch(), fx.clerkId, created.id, counter);
  await stocktakes.startReview(fx.tenantId, branch(), fx.managerId, created.id, reviewer);
  const detail = await stocktakes.getOne(fx.tenantId, branch(), created.id, reviewer);
  await stocktakes.reviewLines(fx.tenantId, branch(), fx.managerId, created.id,
    { lines: [{ lineId: detail.lines[0]!.id, reviewReason: "counting_error" }] }, reviewer);
  const fresh = await stocktakes.getOne(fx.tenantId, branch(), created.id, reviewer);
  const approved = await stocktakes.approve(user(approverId), branch(), created.id,
    { approvalId: randomUUID(), ...fresh.approvalReview! });
  return { id: created.id, batchId, approvalId: approved.executionApprovalId as string };
}
async function approvedHeldAdjustment() {
  const batchId = await createStockedBatch(prisma, stock, fx, { qty: 20 });
  const held = await adjustments.request(user(fx.clerkId), branch(), {
    productId: fx.productId, batchId, qty: 2, kind: "lost", reason: "Missing during count",
  });
  const id = held.heldAdjustment.id;
  const review = (await adjustments.listHeld(fx.tenantId, branch(), true)).find(row => row.id === id)!.approvalReview;
  const accepted = await adjustments.accept(user(fx.ownerId), branch(), id, { approvalId: randomUUID(), ...review });
  return { id, batchId, approvalId: accepted.executionApprovalId! };
}
async function approvedHeldDelivery() {
  const batchId = await createStockedBatch(prisma, stock, fx, { qty: 20 });
  const batch = await prisma.batch.findFirstOrThrow({ where: { tenantId: fx.tenantId, id: batchId } });
  const po = await prisma.purchaseOrder.create({ data: {
    tenantId: fx.tenantId, branchId: branch(), supplierId: fx.supplierId, createdBy: fx.clerkId,
    poNumber: randomUUID(), status: "issued", items: { create: { tenantId: fx.tenantId,
      productId: fx.productId, orderedQty: 1, unitCost: "10.00", taxPercent: 0 } },
  } });
  const held = await deliveries.hold(fx.tenantId, branch(), fx.clerkId, po.id, {
    reasons: ["over_delivery"], detail: "Two delivered, one ordered", delivery: { purchaseOrderId: po.id,
      receivedOn: daysFromToday(0).toISOString().slice(0, 10), lines: [{ productId: fx.productId,
        batchNo: batch.batchNo, expiryDate: batch.expiryDate.toISOString(), receivedQty: 2, costPrice: "10.00", sellingPrice: "15.00" }] },
  });
  const review = (await deliveries.list(fx.tenantId, branch(), { canViewCost: true })).find(row => row.id === held.held.id)!.approvalReview;
  const accepted = await deliveries.accept(user(fx.ownerId), branch(), held.held.id, { approvalId: randomUUID(), ...review });
  return { id: held.held.id, batchId, poId: po.id, approvalId: accepted.executionApprovalId! };
}
async function stagedImport(qty = 12) {
  return prisma.productImport.create({ data: {
    tenantId: fx.tenantId, branchId: branch(), createdBy: fx.managerId, filename: "stock.csv",
    stockStaged: true, status: "completed",
    stagedStock: [{ rowNumber: 2, productId: fx.productId, name: "Opening", categoryName: "Medicines",
      qty, costPrice: 10.25, sellingPrice: 15, batchNo: randomUUID(), expiryDate: "2028-01-01T00:00:00.000Z" }] as never,
  } });
}
async function legacyImportWithStock() {
  const file = { buffer: Buffer.from(`Name,Qty,Cost,Sell,Batch\nImported ${randomUUID()},5,8,12,${randomUUID()}\n`),
    originalname: "opening.csv" } as Express.Multer.File;
  const started = await imports.startImport(fx.tenantId, { userId: fx.managerId, tokenVersion: 0 }, branch(), file,
    { name: "Name", qty: "Qty", costPrice: "Cost", sellingPrice: "Sell", batchNo: "Batch" }, [], {}, randomUUID());
  await runImport!();
  return started.importId;
}

// ── observation helpers ─────────────────────────────────────────────────────────
const receiptsFor = (commandId: string) =>
  prisma.terminalCommandReceipt.count({ where: { tenantId: fx.tenantId, commandId } });
const auditsFor = (eventName: string, entityId: string) =>
  prisma.auditEvent.count({ where: { tenantId: fx.tenantId, eventName, entityId } });
const executionAudits = (commandId: string) => prisma.auditEvent.count({ where: {
  tenantId: fx.tenantId, eventName: "terminal.command_executed", payload: { path: ["commandId"], equals: commandId },
} });
const challengeConsumed = async (nonce: string) =>
  (await prisma.terminalChallenge.findFirstOrThrow({ where: { tenantId: fx.tenantId, nonceHash: sha256(nonce) } })).consumedAt !== null;

beforeAll(async () => {
  fx = await createTenant(prisma, "signed-exec");
  foreign = await createTenant(prisma, "signed-exec-foreign");
  await prisma.userBranchRole.createMany({ data: [
    { tenantId: fx.tenantId, branchId: fx.mainBranchId, userId: fx.ownerId, role: "owner" },
    { tenantId: fx.tenantId, branchId: fx.mainBranchId, userId: fx.managerId, role: "manager" },
    { tenantId: fx.tenantId, branchId: fx.mainBranchId, userId: fx.clerkId, role: "inventory_clerk" },
    { tenantId: fx.tenantId, branchId: fx.otherBranchId, userId: fx.managerId, role: "manager" },
    { tenantId: foreign.tenantId, branchId: foreign.mainBranchId, userId: foreign.ownerId, role: "owner" },
  ] });
});
afterAll(() => prisma.$disconnect());
afterEach(() => {
  audit.failOn = null;
  jest.restoreAllMocks();
});

describe("signed stocktake posting with original-result receipts", () => {
  it("lost response: retry returns the identical original result with one effect and one audit chain", async () => {
    const counter = await counterFor(fx.managerId);
    const st = await approvedStocktake(47, 50);
    const { payload, request } = await signedCommand(counter, "POST /api/v1/stocktakes/:id/post",
      { stocktakeId: st.id }, st.approvalId);
    const first = await run(counter, request);
    const retried = await run(counter, request); // the device never saw `first`
    expect(first).toMatchObject({
      kind: "online_command_receipt", commandId: payload.commandId, replayed: false,
      requestDigest: sha256(boundedCanonical(payload)), actorUserId: fx.managerId,
      workSessionId: counter.session.workSessionId,
      result: { type: "stocktake.posted", stocktakeId: st.id, approvalId: st.approvalId, effect: "applied" },
    });
    expect({ ...retried, replayed: false }).toEqual(first);
    expect(retried.replayed).toBe(true);
    expect((await batchTotals(prisma, st.batchId)).onHand).toBe(47);
    expect(await receiptsFor(payload.commandId)).toBe(1);
    expect(await auditsFor("stocktake.posted", st.id)).toBe(1);
    expect(await executionAudits(payload.commandId)).toBe(1);
    const posted = await prisma.auditEvent.findFirstOrThrow({ where: { tenantId: fx.tenantId, eventName: "stocktake.posted", entityId: st.id } });
    expect(posted.payload).toMatchObject({
      approvedByUserId: fx.ownerId, executedByUserId: fx.managerId,
      command: { commandId: payload.commandId, enrollmentId: counter.identity.enrollmentId,
        workSessionId: counter.session.workSessionId, requestDigest: first.requestDigest },
    });
  });

  it("concurrent identical retries produce one effect and the same receipt", async () => {
    const counter = await counterFor(fx.managerId);
    const st = await approvedStocktake(40, 50);
    const { payload, request } = await signedCommand(counter, "POST /api/v1/stocktakes/:id/post",
      { stocktakeId: st.id }, st.approvalId);
    const results = await Promise.all([run(counter, request), run(counter, request), run(counter, request)]);
    expect(new Set(results.map(r => r.receiptId)).size).toBe(1);
    expect(results.filter(r => !r.replayed)).toHaveLength(1);
    expect((await batchTotals(prisma, st.batchId)).onHand).toBe(40);
    expect(await receiptsFor(payload.commandId)).toBe(1);
    expect(await auditsFor("stocktake.posted", st.id)).toBe(1);
    expect(await executionAudits(payload.commandId)).toBe(1);
  });

  it("rejects an altered replay of a committed command and an altered unexecuted command", async () => {
    const counter = await counterFor(fx.managerId);
    const st = await approvedStocktake(45, 50);
    const other = await approvedStocktake(44, 50);
    const { payload, request } = await signedCommand(counter, "POST /api/v1/stocktakes/:id/post",
      { stocktakeId: st.id }, st.approvalId);
    await run(counter, request);
    const altered = { ...payload, body: { stocktakeId: other.id }, approvalEvidenceId: other.approvalId };
    await expect(run(counter, { command: counter.device.sign(altered, counter.identity.keyId),
      attendanceProofId: attendance.allow(altered, "command") })).rejects.toMatchObject({
      status: 409, response: { code: "REPLAY_CONFLICT" } });
    // Changing a prepared-but-unexecuted command breaks its challenge digest.
    const fresh = await signedCommand(counter, "POST /api/v1/stocktakes/:id/post", { stocktakeId: other.id }, other.approvalId);
    const tampered = { ...fresh.payload, approvalEvidenceId: st.approvalId };
    await expect(run(counter, { command: counter.device.sign(tampered, counter.identity.keyId),
      attendanceProofId: attendance.allow(tampered, "command") })).rejects.toMatchObject({
      response: { code: "CHALLENGE_INVALID" } });
    expect((await batchTotals(prisma, other.batchId)).onHand).toBe(50);
    expect(await receiptsFor(fresh.payload.commandId)).toBe(0);
  });
});

describe("identity and device rejection, including owners", () => {
  let counter: Counter;
  beforeAll(async () => { counter = await counterFor(fx.ownerId); });

  async function command() {
    const st = await approvedStocktake(48, 50);
    return { st, ...(await signedCommand(counter, "POST /api/v1/stocktakes/:id/post", { stocktakeId: st.id }, st.approvalId)) };
  }
  async function expectNoEffect(st: { id: string; batchId: string }, commandId: string) {
    expect((await batchTotals(prisma, st.batchId)).onHand).toBe(50);
    expect(await receiptsFor(commandId)).toBe(0);
    expect(await auditsFor("stocktake.posted", st.id)).toBe(0);
  }

  it("rejects another tenant's owner and a different branch header", async () => {
    const { st, payload, request } = await command();
    await expect(run(counter, request, user(foreign.ownerId, foreign.tenantId), foreign.mainBranchId))
      .rejects.toMatchObject({ response: { code: "IDENTITY_MISMATCH" } });
    await expect(run(counter, request, user(fx.ownerId), fx.otherBranchId))
      .rejects.toMatchObject({ response: { code: "IDENTITY_MISMATCH" } });
    await expectNoEffect(st, payload.commandId);
    expect(await challengeConsumed(payload.serverNonce)).toBe(false);
  });

  it("rejects another enrollment's identity and another device's signature", async () => {
    const other = await counterFor(fx.ownerId);
    const { st, payload } = await command();
    const borrowed = { ...payload, identity: other.identity };
    await expect(run(counter, { command: other.device.sign(borrowed, other.identity.keyId),
      attendanceProofId: attendance.allow(borrowed, "command") })).rejects.toMatchObject({
      response: { code: expect.stringMatching(/IDENTITY_MISMATCH|SESSION_INVALID/) } });
    await expect(run(counter, { command: other.device.sign(payload, counter.identity.keyId),
      attendanceProofId: attendance.allow(payload, "command") })).rejects.toMatchObject({
      response: { code: "INVALID_SIGNATURE" } });
    await expectNoEffect(st, payload.commandId);
  });

  it("rejects unverified attendance for the owner", async () => {
    const { st, payload, request } = await command();
    await expect(run(counter, { ...request, attendanceProofId: randomUUID() })).rejects.toThrow(/Unverified attendance/);
    await expectNoEffect(st, payload.commandId);
    expect(await challengeConsumed(payload.serverNonce)).toBe(false);
  });

  it("rejects execution and replay from a revoked device", async () => {
    const device = await counterFor(fx.ownerId);
    const st = await approvedStocktake(46, 50);
    const done = await signedCommand(device, "POST /api/v1/stocktakes/:id/post", { stocktakeId: st.id }, st.approvalId);
    await run(device, done.request);
    const pendingSt = await approvedStocktake(48, 50);
    const pending = await signedCommand(device, "POST /api/v1/stocktakes/:id/post", { stocktakeId: pendingSt.id }, pendingSt.approvalId);
    await tx(c => trust.revokeEnrollment(c, user(fx.ownerId), branch(), device.identity.enrollmentId, "Stolen"));
    await expect(run(device, pending.request)).rejects.toMatchObject({ response: { code: "TERMINAL_REVOKED" } });
    await expect(run(device, done.request)).rejects.toMatchObject({ response: { code: "TERMINAL_REVOKED" } });
    await expectNoEffect(pendingSt, pending.payload.commandId);
  });

  it("refuses to replay another staff member's receipt", async () => {
    const st = await approvedStocktake(43, 50);
    const { request } = await signedCommand(counter, "POST /api/v1/stocktakes/:id/post", { stocktakeId: st.id }, st.approvalId);
    await run(counter, request);
    await expect(run(counter, request, user(fx.managerId))).rejects.toMatchObject({ response: { code: "IDENTITY_MISMATCH" } });
  });
});

describe("live authority and lock scope", () => {
  const setManagerRole = (data: Prisma.UserBranchRoleUncheckedUpdateManyInput) =>
    prisma.userBranchRole.updateMany({ where: { tenantId: fx.tenantId, branchId: branch(), userId: fx.managerId }, data });
  afterEach(() => setManagerRole({ role: "manager", roleId: null }));

  it("refuses execution and replay after the operation permission is removed", async () => {
    const counter = await counterFor(fx.managerId);
    const done = await approvedStocktake(39, 50);
    const committed = await signedCommand(counter, "POST /api/v1/stocktakes/:id/post", { stocktakeId: done.id }, done.approvalId);
    await run(counter, committed.request);
    const pendingSt = await approvedStocktake(38, 50);
    const pending = await signedCommand(counter, "POST /api/v1/stocktakes/:id/post", { stocktakeId: pendingSt.id }, pendingSt.approvalId);
    await setManagerRole({ role: "cashier" });
    await expect(run(counter, committed.request)).rejects.toMatchObject({ status: 403 });
    await expect(run(counter, pending.request)).rejects.toMatchObject({ status: 403 });
    expect((await batchTotals(prisma, pendingSt.batchId)).onHand).toBe(50);
    expect(await receiptsFor(pending.payload.commandId)).toBe(0);
    await setManagerRole({ role: "manager" });
    expect((await run(counter, committed.request)).replayed).toBe(true);
  });

  it("refuses execution and replay to a custom role without terminal.execute", async () => {
    const counter = await counterFor(fx.managerId);
    const done = await approvedStocktake(37, 50);
    const committed = await signedCommand(counter, "POST /api/v1/stocktakes/:id/post", { stocktakeId: done.id }, done.approvalId);
    await run(counter, committed.request);
    const pendingSt = await approvedStocktake(36, 50);
    const pending = await signedCommand(counter, "POST /api/v1/stocktakes/:id/post", { stocktakeId: pendingSt.id }, pendingSt.approvalId);
    // Migrations seed only migration-added keys; the catalog rows come from the app seed.
    await prisma.permission.createMany({ skipDuplicates: true, data: ["stocktakes.use", "stocktakes.review"]
      .map(key => ({ key, module: "stocktakes", label: key, description: key })) });
    const role = await prisma.role.create({ data: {
      tenantId: fx.tenantId, key: `reviewer-${randomUUID().slice(0, 8)}`, name: "Count reviewer",
      permissions: { create: ["stocktakes.use", "stocktakes.review"].map(permissionKey => ({ tenantId: fx.tenantId, permissionKey })) },
    } });
    await setManagerRole({ role: "custom", roleId: role.id });
    await expect(run(counter, committed.request)).rejects.toMatchObject({ response: { code: "PERMISSION_DENIED" } });
    await expect(run(counter, pending.request)).rejects.toMatchObject({ response: { code: "PERMISSION_DENIED" } });
    expect((await batchTotals(prisma, pendingSt.batchId)).onHand).toBe(50);
    expect(await challengeConsumed(pending.payload.serverNonce)).toBe(false);
  });

  it("replays a committed command while unrelated work holds the enrollment lock", async () => {
    const counter = await counterFor(fx.managerId);
    const st = await approvedStocktake(35, 50);
    const { request } = await signedCommand(counter, "POST /api/v1/stocktakes/:id/post", { stocktakeId: st.id }, st.approvalId);
    const first = await run(counter, request);
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let locked!: () => void;
    const held = new Promise<void>(resolve => { locked = resolve; });
    const blocker = tx(async c => {
      await c.$queryRaw`SELECT id FROM terminal_enrollment WHERE tenant_id = ${fx.tenantId}::uuid
        AND id = ${counter.identity.enrollmentId}::uuid FOR UPDATE`;
      locked();
      await gate;
    });
    try {
      await held;
      const replay = await Promise.race([
        run(counter, request),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Replay queued behind the enrollment lock")), 5_000)),
      ]);
      expect(replay).toEqual({ ...first, replayed: true });
    } finally {
      release();
      await blocker;
    }
  });
});

describe("injected failures roll back business effects, audit, receipt and nonce", () => {
  const failures: Array<[string, (commandId: string) => Promise<void>]> = [
    ["business", async () => {
      const original = stocktakes.postInTransaction.bind(stocktakes);
      jest.spyOn(stocktakes, "postInTransaction").mockImplementationOnce(async (...args) => {
        await original(...args);
        throw new Error("Injected business failure after stock effects");
      });
    }],
    ["domain audit", async () => { audit.failOn = "stocktake.posted"; }],
    ["execution audit", async () => { audit.failOn = "terminal.command_executed"; }],
    ["receipt", async (commandId) => {
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS it_fail_receipt (command_id uuid PRIMARY KEY)`);
      await prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION it_fail_receipt() RETURNS trigger AS $$
        BEGIN IF EXISTS (SELECT 1 FROM it_fail_receipt WHERE command_id = NEW.command_id) THEN
          RAISE EXCEPTION 'Injected receipt failure'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql`);
      await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS it_fail_receipt ON terminal_command_receipt`);
      await prisma.$executeRawUnsafe(`CREATE TRIGGER it_fail_receipt BEFORE INSERT ON terminal_command_receipt
        FOR EACH ROW EXECUTE FUNCTION it_fail_receipt()`);
      await prisma.$executeRaw`INSERT INTO it_fail_receipt (command_id) VALUES (${commandId}::uuid)`;
    }],
  ];

  it.each(failures)("%s failure leaves no trace and the same signed command then succeeds once", async (_name, inject) => {
    const counter = await counterFor(fx.managerId);
    const st = await approvedStocktake(41, 50);
    const { payload, request } = await signedCommand(counter, "POST /api/v1/stocktakes/:id/post",
      { stocktakeId: st.id }, st.approvalId);
    await inject(payload.commandId);
    await expect(run(counter, request)).rejects.toThrow(/Injected/);
    expect((await batchTotals(prisma, st.batchId)).onHand).toBe(50);
    expect((await prisma.stocktake.findFirstOrThrow({ where: { id: st.id } })).status).toBe("approved");
    expect(await receiptsFor(payload.commandId)).toBe(0);
    expect(await auditsFor("stocktake.posted", st.id)).toBe(0);
    expect(await executionAudits(payload.commandId)).toBe(0);
    expect(await challengeConsumed(payload.serverNonce)).toBe(false);

    audit.failOn = null;
    await prisma.$executeRawUnsafe(`DELETE FROM it_fail_receipt WHERE TRUE`).catch(() => undefined);
    const receipt = await run(counter, request);
    expect(receipt.replayed).toBe(false);
    expect((await batchTotals(prisma, st.batchId)).onHand).toBe(41);
    expect(await auditsFor("stocktake.posted", st.id)).toBe(1);
    expect(await executionAudits(payload.commandId)).toBe(1);
  });
});

describe("held and import physical operations through signed commands", () => {
  let counter: Counter;
  beforeAll(async () => { counter = await counterFor(fx.managerId); });
  beforeEach(() => { notifications.notifyUser.mockClear(); });

  it("posts a held write-off once, notifies after commit and replays the original result", async () => {
    const held = await approvedHeldAdjustment();
    const { payload, request } = await signedCommand(counter, "POST /api/v1/inventory/held-adjustments/:id/post",
      { heldAdjustmentId: held.id }, held.approvalId);
    const [a, b] = await Promise.all([run(counter, request), run(counter, request)]);
    expect(a.receiptId).toBe(b.receiptId);
    expect(a.result).toMatchObject({ type: "held_adjustment.posted", heldAdjustmentId: held.id, effect: "applied" });
    expect((await batchTotals(prisma, held.batchId)).onHand).toBe(18);
    expect(await auditsFor("inventory.write_off_posted", held.id)).toBe(1);
    expect(await executionAudits(payload.commandId)).toBe(1);
    const posted = notifications.notifyUser.mock.calls.filter(call => call[3]?.title === "Write-off posted");
    expect(posted).toHaveLength(1);
    const saved = await prisma.heldAdjustment.findFirstOrThrow({ where: { id: held.id } });
    expect(saved).toMatchObject({ status: "accepted", executedBy: fx.managerId,
      referenceId: (a.result as { stockReferenceId: string }).stockReferenceId });
  });

  it("refuses a held write-off command pinned to a replaced approval", async () => {
    const held = await approvedHeldAdjustment();
    const review = (await adjustments.listHeld(fx.tenantId, branch(), true)).find(row => row.id === held.id)!.approvalReview;
    await adjustments.accept(user(fx.ownerId), branch(), held.id, { approvalId: randomUUID(), ...review });
    const { request, payload } = await signedCommand(counter, "POST /api/v1/inventory/held-adjustments/:id/post",
      { heldAdjustmentId: held.id }, held.approvalId);
    await expect(run(counter, request)).rejects.toThrow();
    expect((await batchTotals(prisma, held.batchId)).onHand).toBe(20);
    expect(await receiptsFor(payload.commandId)).toBe(0);
  });

  it("posts a held delivery once and replays the goods receipt", async () => {
    const held = await approvedHeldDelivery();
    const { request } = await signedCommand(counter, "POST /api/v1/purchasing/held-deliveries/:id/post",
      { heldDeliveryId: held.id }, held.approvalId);
    const first = await run(counter, request);
    const again = await run(counter, request);
    expect(again).toEqual({ ...first, replayed: true });
    expect(first.result).toMatchObject({ type: "held_delivery.posted", effect: "applied" });
    expect((await batchTotals(prisma, held.batchId)).onHand).toBe(22);
    expect(await prisma.goodsReceipt.count({ where: { tenantId: fx.tenantId, purchaseOrderId: held.poId } })).toBe(1);
    expect(await auditsFor("purchase_order.held_delivery_posted", held.id)).toBe(1);
  });

  it("posts staged import stock once and reports a later distinct command as already applied", async () => {
    const draft = await stagedImport(12);
    const body = { importId: draft.id, version: draft.stockVersion, selection: "all", categoryName: null };
    const { request } = await signedCommand(counter, "POST /api/v1/products/import/:importId/stock/post", body, null);
    const first = await run(counter, request);
    expect(first.result).toMatchObject({ type: "import_stock.posted", batchesPosted: 1, unitsPosted: 12, effect: "applied" });
    expect((await run(counter, request)).replayed).toBe(true);
    const second = await signedCommand(counter, "POST /api/v1/products/import/:importId/stock/post", body, null);
    expect((await run(counter, second.request)).result).toMatchObject({ batchesPosted: 0, effect: "already_applied" });
    expect(await prisma.stockLedger.count({ where: { tenantId: fx.tenantId, referenceId: draft.id } })).toBe(1);
    expect(await auditsFor("products.import_stock_posted", draft.id)).toBe(1);
  });

  it("undoes untouched legacy import stock once through a signed command", async () => {
    const importId = await legacyImportWithStock();
    const { request } = await signedCommand(counter, "POST /api/v1/products/import/:importId/undo-stock", { importId }, null);
    const first = await run(counter, request);
    expect(first.result).toMatchObject({ type: "import.undone", importId, batchesRemoved: 1, productsRemoved: 1 });
    expect((await run(counter, request)).result).toEqual(first.result);
    expect((await prisma.productImport.findFirstOrThrow({ where: { id: importId } })).status).toBe("undone");
    expect(await prisma.stockLedger.count({ where: { tenantId: fx.tenantId, referenceId: importId } })).toBe(0);
    expect(await auditsFor("products.import_undone", importId)).toBe(1);
  });

  it("rejects approval evidence on an import command and a missing one on a held command", async () => {
    const draft = await stagedImport(3);
    await expect(signedCommand(counter, "POST /api/v1/products/import/:importId/stock/post",
      { importId: draft.id, version: 1, selection: "all", categoryName: null }, randomUUID()))
      .rejects.toMatchObject({ response: { code: "INVALID_COMMAND" } });
    await expect(signedCommand(counter, "POST /api/v1/inventory/held-adjustments/:id/post",
      { heldAdjustmentId: randomUUID() }, null)).rejects.toMatchObject({ response: { code: "INVALID_COMMAND" } });
  });
});

describe("direct adjustments through signed commands", () => {
  const DIRECT = "POST /api/v1/inventory/adjustments" as const;
  const writeOff = (batchId: string, qty = 2) => ({
    kind: "damaged", movementType: null, productId: fx.productId, batchId, newBatch: null,
    qty, reason: "Dropped", fromQuarantine: false,
  });
  afterEach(() => prisma.tenantSettings.updateMany({ where: { tenantId: fx.tenantId },
    data: { approvalRequiredWriteOffThreshold: null, selfApprovalRoleKeys: ["owner", "manager"] } }));

  it("posts a write-off once, replays the original result and records the command in the audit", async () => {
    const counter = await counterFor(fx.managerId);
    const batchId = await createStockedBatch(prisma, stock, fx, { qty: 10 });
    const { payload, request } = await signedCommand(counter, DIRECT, writeOff(batchId), null);
    const [a, b] = await Promise.all([run(counter, request), run(counter, request)]);
    expect(a.receiptId).toBe(b.receiptId);
    expect(a.result).toEqual({ type: "stock_adjustment.posted", productId: fx.productId, batchId,
      movementType: "adjustment_out", qty: 2, stockReferenceId: expect.any(String) });
    expect((await batchTotals(prisma, batchId)).onHand).toBe(8);
    const event = await prisma.auditEvent.findFirstOrThrow({ where: { tenantId: fx.tenantId, eventName: "inventory.adjustment",
      payload: { path: ["referenceId"], equals: (a.result as { stockReferenceId: string }).stockReferenceId } } });
    expect(event.payload).toMatchObject({ kind: "damaged", qty: 2, command: { commandId: payload.commandId,
      terminalId: counter.identity.terminalId, workSessionId: counter.session.workSessionId } });
    expect(await executionAudits(payload.commandId)).toBe(1);
    // A distinct command is a second adjustment, not a replay.
    const second = await signedCommand(counter, DIRECT, writeOff(batchId), null);
    await run(counter, second.request);
    expect((await batchTotals(prisma, batchId)).onHand).toBe(6);
  });

  it("opens a new batch with opening stock for someone who may add, but not write off, stock", async () => {
    const counter = await counterFor(fx.clerkId);
    const batchNo = `OPEN-${randomUUID().slice(0, 8)}`;
    const body = { kind: "opening", movementType: null, productId: fx.productId, batchId: null,
      newBatch: { batchNo, expiryDate: daysFromToday(400).toISOString().slice(0, 10), costPriceMinor: 1250,
        sellingPriceMinor: 1899, supplierId: null }, qty: 7, reason: null, fromQuarantine: false };
    const { request } = await signedCommand(counter, DIRECT, body, null);
    const receipt = await run(counter, request);
    const batch = await prisma.batch.findFirstOrThrow({ where: { tenantId: fx.tenantId, branchId: branch(), batchNo } });
    expect(receipt.result).toMatchObject({ batchId: batch.id, movementType: "adjustment_in", qty: 7 });
    expect([batch.costPrice.toFixed(2), batch.sellingPrice.toFixed(2)]).toEqual(["12.50", "18.99"]);
    expect((await batchTotals(prisma, batch.id)).onHand).toBe(7);

    const batchId = await createStockedBatch(prisma, stock, fx, { qty: 4 });
    await expect(signedCommand(counter, DIRECT, writeOff(batchId), null))
      .rejects.toMatchObject({ response: { code: "PERMISSION_DENIED" } });
  });

  it("refuses a write-off that needs approval with no effect, receipt, held request or spent nonce", async () => {
    await prisma.tenantSettings.upsert({ where: { tenantId: fx.tenantId },
      update: { approvalRequiredWriteOffThreshold: 1, selfApprovalRoleKeys: ["owner"] },
      create: { tenantId: fx.tenantId, approvalRequiredWriteOffThreshold: 1, selfApprovalRoleKeys: ["owner"] } });
    const counter = await counterFor(fx.managerId);
    const batchId = await createStockedBatch(prisma, stock, fx, { qty: 10 });
    const heldBefore = await prisma.heldAdjustment.count({ where: { tenantId: fx.tenantId } });
    const { payload, request } = await signedCommand(counter, DIRECT, writeOff(batchId), null);
    await expect(run(counter, request)).rejects.toMatchObject({ response: { code: "WRITE_OFF_APPROVAL_REQUIRED" } });
    expect((await batchTotals(prisma, batchId)).onHand).toBe(10);
    expect(await receiptsFor(payload.commandId)).toBe(0);
    expect(await prisma.heldAdjustment.count({ where: { tenantId: fx.tenantId } })).toBe(heldBefore);
    expect(await challengeConsumed(payload.serverNonce)).toBe(false);
  });

  it("takes no approval evidence and rolls everything back when the adjustment audit fails", async () => {
    const counter = await counterFor(fx.managerId);
    const batchId = await createStockedBatch(prisma, stock, fx, { qty: 5 });
    await expect(signedCommand(counter, DIRECT, writeOff(batchId), randomUUID()))
      .rejects.toMatchObject({ response: { code: "INVALID_COMMAND" } });
    const { payload, request } = await signedCommand(counter, DIRECT, writeOff(batchId), null);
    audit.failOn = "inventory.adjustment";
    await expect(run(counter, request)).rejects.toThrow("Injected inventory.adjustment audit failure");
    expect((await batchTotals(prisma, batchId)).onHand).toBe(5);
    expect(await receiptsFor(payload.commandId)).toBe(0);
    expect(await executionAudits(payload.commandId)).toBe(0);
  });
});

describe("quarantine and release through signed commands (P6 #173)", () => {
  const QUARANTINE = "POST /api/v1/inventory/batches/:id/quarantine" as const;
  const RELEASE = "POST /api/v1/inventory/batches/:id/release-quarantine" as const;

  it("refuses browser quarantine, release and bulk-expired with TERMINAL_REQUIRED", () => {
    const controller = new InventoryController(inventory, {} as never, {} as never);
    const batchId = "00000000-0000-4000-8000-000000000099";
    for (const call of [
      () => controller.quarantine(batchId, { qty: 1, reasonCode: "damaged" }),
      () => controller.releaseQuarantine(batchId, {}),
      () => controller.quarantineExpired(),
    ]) {
      expect(call).toThrow(/Terminal authorization failed/);
      try {
        call();
      } catch (error) {
        expect(error).toMatchObject({ response: { code: "TERMINAL_REQUIRED" } });
      }
    }
  });

  it("still quarantines expired sellable units through the service (future signed bulk route)", async () => {
    const batchId = await createStockedBatch(prisma, stock, fx, { qty: 6, expiryInDays: -3 });
    const result = await inventory.quarantineExpired(fx.tenantId, fx.mainBranchId, fx.managerId);
    expect(result).toMatchObject({ quarantined: 1, units: expect.any(Number), batchIds: [batchId] });
    expect(await batchTotals(prisma, batchId)).toMatchObject({ quarantined: 6, available: 0 });
  });

  it("quarantines once, records command provenance and replays the original result", async () => {
    const counter = await counterFor(fx.managerId);
    const batchId = await createStockedBatch(prisma, stock, fx, { qty: 12 });
    const body = { batchId, qty: 5, reasonCode: "damaged" as const, reason: "Crushed box" };
    const { payload, request } = await signedCommand(counter, QUARANTINE, body, null);
    const [a, b] = await Promise.all([run(counter, request), run(counter, request)]);
    expect(a.receiptId).toBe(b.receiptId);
    expect(a.result).toMatchObject({
      type: "batch.quarantined",
      batchId,
      productId: fx.productId,
      qty: 5,
      reasonCode: "damaged",
      stockReferenceId: expect.any(String),
    });
    expect(await batchTotals(prisma, batchId)).toMatchObject({ onHand: 12, quarantined: 5, available: 7 });
    const event = await prisma.auditEvent.findFirstOrThrow({
      where: { tenantId: fx.tenantId, eventName: "batch.quarantined", entityId: batchId },
    });
    expect(event.payload).toMatchObject({
      command: { commandId: payload.commandId, terminalId: counter.identity.terminalId },
    });
  });

  it("releases held units and refuses to release an expired batch", async () => {
    const counter = await counterFor(fx.managerId);
    const batchId = await createStockedBatch(prisma, stock, fx, { qty: 8 });
    await signedCommand(counter, QUARANTINE, { batchId, qty: 3, reasonCode: "inspection", reason: null }, null)
      .then(({ request }) => run(counter, request));
    const { request } = await signedCommand(counter, RELEASE, { batchId, qty: 2, reason: "OK" }, null);
    const receipt = await run(counter, request);
    expect(receipt.result).toMatchObject({ type: "batch.quarantine_released", qty: 2 });
    expect(await batchTotals(prisma, batchId)).toMatchObject({ quarantined: 1, available: 7 });

    await prisma.batch.update({ where: { id: batchId }, data: { expiryDate: daysFromToday(-1) } });
    const expired = await signedCommand(counter, RELEASE, { batchId, qty: null, reason: null }, null);
    await expect(run(counter, expired.request)).rejects.toThrow(/can't go back on sale/);
    expect(await receiptsFor(expired.payload.commandId)).toBe(0);
  });

  it("refuses signed quarantine when the batch belongs to another branch or tenant", async () => {
    const counter = await counterFor(fx.managerId);
    for (const batchId of [
      await createStockedBatch(prisma, stock, fx, { qty: 9, branchId: fx.otherBranchId }),
      await createStockedBatch(prisma, stock, foreign, { qty: 9, branchId: foreign.mainBranchId }),
    ]) {
      const { payload, request } = await signedCommand(counter, QUARANTINE,
        { batchId, qty: 1, reasonCode: "damaged", reason: null }, null);
      const before = await batchTotals(prisma, batchId);
      await expect(run(counter, request)).rejects.toThrow(/Batch not found/);
      expect(await batchTotals(prisma, batchId)).toEqual(before);
      expect(await receiptsFor(payload.commandId)).toBe(0);
    }
  });

  it("refuses signed release when the batch belongs to another branch or tenant", async () => {
    const counter = await counterFor(fx.managerId);
    const otherBranchBatch = await createStockedBatch(prisma, stock, fx, { qty: 6, branchId: fx.otherBranchId });
    await inventory.quarantineBatch(fx.tenantId, fx.otherBranchId, fx.managerId, otherBranchBatch, { qty: 2, reasonCode: "damaged" });
    const foreignBatch = await createStockedBatch(prisma, stock, foreign, { qty: 6, branchId: foreign.mainBranchId });
    await inventory.quarantineBatch(foreign.tenantId, foreign.mainBranchId, foreign.managerId, foreignBatch, { qty: 2, reasonCode: "damaged" });
    for (const batchId of [otherBranchBatch, foreignBatch]) {
      const { payload, request } = await signedCommand(counter, RELEASE, { batchId, qty: 1, reason: null }, null);
      const before = await batchTotals(prisma, batchId);
      await expect(run(counter, request)).rejects.toThrow(/Batch not found/);
      expect(await batchTotals(prisma, batchId)).toEqual(before);
      expect(await receiptsFor(payload.commandId)).toBe(0);
    }
  });

  it("quarantines with reasonCode other and refuses qty beyond available", async () => {
    const counter = await counterFor(fx.managerId);
    const batchId = await createStockedBatch(prisma, stock, fx, { qty: 6 });
    const { request } = await signedCommand(counter, QUARANTINE, {
      batchId, qty: 2, reasonCode: "other", reason: "Supplier recall notice",
    }, null);
    await run(counter, request);
    expect(await batchTotals(prisma, batchId)).toMatchObject({ quarantined: 2, available: 4 });

    const over = await signedCommand(counter, QUARANTINE, { batchId, qty: 100, reasonCode: "damaged", reason: null }, null);
    const before = await batchTotals(prisma, batchId);
    await expect(run(counter, over.request)).rejects.toThrow(/Only 4 available/);
    expect(await batchTotals(prisma, batchId)).toEqual(before);
    expect(await receiptsFor(over.payload.commandId)).toBe(0);
  });

  it("refuses quarantine without inventory.quarantine", async () => {
    const batchId = await createStockedBatch(prisma, stock, fx, { qty: 6 });
    await prisma.userBranchRole.updateMany({
      where: { tenantId: fx.tenantId, branchId: branch(), userId: fx.managerId },
      data: { role: "cashier", roleId: null },
    });
    try {
      const counter = await counterFor(fx.managerId);
      await expect(signedCommand(counter, QUARANTINE, { batchId, qty: 1, reasonCode: "damaged", reason: null }, null))
        .rejects.toMatchObject({ response: { code: "PERMISSION_DENIED" } });
    } finally {
      await prisma.userBranchRole.updateMany({
        where: { tenantId: fx.tenantId, branchId: branch(), userId: fx.managerId },
        data: { role: "manager", roleId: null },
      });
    }
  });
});

describe("remote callers, stale commands and stale authority (P1 #47 acceptance)", () => {
  const POST = "POST /api/v1/stocktakes/:id/post" as const;
  const setRole = (userId: string, data: Prisma.UserBranchRoleUncheckedUpdateManyInput) =>
    prisma.userBranchRole.updateMany({ where: { tenantId: fx.tenantId, branchId: branch(), userId }, data });
  const setTokenVersion = (userId: string, tokenVersion: number) =>
    prisma.appUser.update({ where: { id: userId }, data: { tokenVersion } });
  async function expectUnposted(st: { id: string; batchId: string }, commandId: string) {
    expect((await batchTotals(prisma, st.batchId)).onHand).toBe(50);
    expect((await prisma.stocktake.findFirstOrThrow({ where: { id: st.id } })).status).toBe("approved");
    expect(await receiptsFor(commandId)).toBe(0);
    expect(await auditsFor("stocktake.posted", st.id)).toBe(0);
  }
  afterEach(async () => {
    await setRole(fx.managerId, { role: "manager", roleId: null });
    await setTokenVersion(fx.managerId, 0);
  });

  it("an owner's browser session cannot post stock: no terminal proof, no borrowed session, no unenrolled key", async () => {
    const st = await approvedStocktake(30, 50);
    const owner = user(fx.ownerId);
    const body = { stocktakeId: st.id };
    await expect(tx(c => authorization.authorize(c, owner, branch(), operations.get(POST).descriptor, { body })))
      .rejects.toMatchObject({ response: { code: "TERMINAL_REQUIRED" } });
    // Another person's counter session is not the owner's to sign with.
    const managers = await counterFor(fx.managerId);
    await expect(executor.prepare(owner, branch(), { workSessionId: managers.session.workSessionId, operation: POST,
      body, approvalEvidenceId: st.approvalId, pharmacistEvidenceId: null, operatingHoursExceptionId: null }))
      .rejects.toMatchObject({ response: { code: "SESSION_INVALID" } });
    // Nor is the manager's prepared command, re-signed by a key the owner made up.
    const { payload } = await signedCommand(managers, POST, body, st.approvalId);
    const ownKey = terminalDevice();
    await expect(run(managers, { command: ownKey.sign(payload, managers.identity.keyId),
      attendanceProofId: attendance.allow(payload, "command") }, owner)).rejects.toMatchObject({
      response: { code: "SESSION_INVALID" } });
    const invented = { ...payload, identity: { ...payload.identity, keyId: randomUUID() },
      session: { ...payload.session, staffUserId: fx.ownerId } };
    await expect(run(managers, { command: ownKey.sign(invented, invented.identity.keyId),
      attendanceProofId: attendance.allow(invented, "command") }, owner)).rejects.toMatchObject({
      response: { code: "IDENTITY_MISMATCH" } });
    await expectUnposted(st, payload.commandId);
    expect(await challengeConsumed(payload.serverNonce)).toBe(false);
  });

  it("refuses an expired command without spending its nonce; the same command still runs once in time", async () => {
    const counter = await counterFor(fx.managerId);
    const st = await approvedStocktake(31, 50);
    const { payload, request } = await signedCommand(counter, POST, { stocktakeId: st.id }, st.approvalId);
    jest.spyOn(Date, "now").mockReturnValue(payload.expiresAt + 1);
    await expect(run(counter, request)).rejects.toMatchObject({ response: { code: "CHALLENGE_EXPIRED" } });
    jest.restoreAllMocks();
    await expectUnposted(st, payload.commandId);
    expect(await challengeConsumed(payload.serverNonce)).toBe(false);
    expect((await run(counter, request)).replayed).toBe(false);
    expect((await batchTotals(prisma, st.batchId)).onHand).toBe(31);
  });

  it("a spent nonce cannot carry a new command ID", async () => {
    const counter = await counterFor(fx.managerId);
    const st = await approvedStocktake(32, 50);
    const { payload, request } = await signedCommand(counter, POST, { stocktakeId: st.id }, st.approvalId);
    await run(counter, request);
    const reused = { ...payload, commandId: randomUUID() };
    await expect(run(counter, { command: counter.device.sign(reused, counter.identity.keyId),
      attendanceProofId: attendance.allow(reused, "command") })).rejects.toMatchObject({
      response: { code: "CHALLENGE_INVALID" } });
    expect((await batchTotals(prisma, st.batchId)).onHand).toBe(32);
    expect(await receiptsFor(reused.commandId)).toBe(0);
    expect(await auditsFor("stocktake.posted", st.id)).toBe(1);
  });

  it("refuses a command signed before the executor's sign-in changed, and its replay", async () => {
    const counter = await counterFor(fx.managerId);
    const done = await approvedStocktake(33, 50);
    const committed = await signedCommand(counter, POST, { stocktakeId: done.id }, done.approvalId);
    await run(counter, committed.request);
    const pendingSt = await approvedStocktake(34, 50);
    const pending = await signedCommand(counter, POST, { stocktakeId: pendingSt.id }, pendingSt.approvalId);
    await setTokenVersion(fx.managerId, 1); // password change, logout-all or role edit
    await expect(run(counter, pending.request)).rejects.toThrow("Live branch authentication required");
    await expect(run(counter, committed.request)).rejects.toThrow("Live branch authentication required");
    await expectUnposted(pendingSt, pending.payload.commandId);
    expect(await challengeConsumed(pending.payload.serverNonce)).toBe(false);
  });

  it("refuses an approval whose approver has since lost the right to approve; a sign-in change alone does not void it", async () => {
    const counter = await counterFor(fx.ownerId);
    const st = await approvedStocktake(29, 50, fx.managerId);
    const { payload, request } = await signedCommand(counter, POST, { stocktakeId: st.id }, st.approvalId);
    await setRole(fx.managerId, { role: "cashier" });
    await expect(run(counter, request)).rejects.toMatchObject({ response: { code: "APPROVAL_INVALID" } });
    await expectUnposted(st, payload.commandId);
    expect(await challengeConsumed(payload.serverNonce)).toBe(false);
    // Approval evidence is held to the approver's current rights, not to their old access token.
    await setRole(fx.managerId, { role: "manager" });
    await setTokenVersion(fx.managerId, 5);
    const receipt = await run(counter, request);
    expect(receipt.result).toMatchObject({ type: "stocktake.posted", approvalId: st.approvalId, effect: "applied" });
    expect((await batchTotals(prisma, st.batchId)).onHand).toBe(29);
    const posted = await prisma.auditEvent.findFirstOrThrow({ where: { tenantId: fx.tenantId, eventName: "stocktake.posted", entityId: st.id } });
    expect(posted.payload).toMatchObject({ approvedByUserId: fx.managerId, executedByUserId: fx.ownerId });
  });
});

describe("prescriptions through signed commands (clinical)", () => {
  const RX = "POST /api/v1/prescriptions" as const;
  let pharmacistId: string;
  const prescription = (rxNumber: string | null) => ({
    rxNumber, patientName: "Nimal Perera", doctorName: "Dr. Silva", doctorRegNo: "SLMC 9921",
    issuedOn: businessDateKey("Asia/Colombo", new Date()), validUntil: null, customerId: null, notes: null,
  });
  const rxNumber = () => `RX-IT-${randomUUID().slice(0, 8)}`;
  const registered = () => registrations.record(user(fx.ownerId), branch(), {
    userId: pharmacistId, slmcNumber: `PH-${randomUUID().slice(0, 8).toUpperCase()}`,
    expiresOn: businessDateKey("Asia/Colombo", new Date(Date.now() + 365 * 86_400_000)),
  });
  const recorded = (number: string) =>
    prisma.prescription.count({ where: { tenantId: fx.tenantId, branchId: branch(), rxNumber: number } });

  beforeAll(async () => {
    const pharmacist = await prisma.appUser.create({ data: { tenantId: fx.tenantId,
      email: `rx-pharmacist-${randomUUID().slice(0, 8)}@it.test`, fullName: "Rx Pharmacist", passwordHash: "x" } });
    pharmacistId = pharmacist.id;
    await prisma.tenantMembership.create({ data: { tenantId: fx.tenantId, userId: pharmacistId } });
    await prisma.userBranchRole.create({ data: { tenantId: fx.tenantId, branchId: branch(), userId: pharmacistId,
      role: "pharmacist" } });
  });
  afterEach(() => prisma.pharmacistRegistration.updateMany({
    where: { tenantId: fx.tenantId, revokedAt: null },
    data: { revokedAt: new Date(Date.now() + 3_600_000), revokedByUserId: fx.ownerId, revocationReason: "test reset" },
  }));

  it("records once for a registered pharmacist, replays the original result and audits the registration", async () => {
    const registration = await registered();
    const counter = await counterFor(pharmacistId);
    const number = rxNumber();
    const { payload, request } = await signedCommand(counter, RX, prescription(number), null);
    const [a, b] = await Promise.all([run(counter, request), run(counter, request)]);
    expect(a.receiptId).toBe(b.receiptId);
    expect(a.result).toEqual({ type: "prescription.recorded", prescriptionId: expect.any(String), rxNumber: number,
      pharmacistRegistrationId: registration.id });
    expect(await recorded(number)).toBe(1);
    const row = await prisma.prescription.findFirstOrThrow({ where: { tenantId: fx.tenantId, rxNumber: number } });
    expect(row).toMatchObject({ createdBy: pharmacistId, doctorRegNo: "SLMC 9921",
      // None was written, so the pharmacy's rule set it.
      validUntil: expect.any(Date), validUntilByRule: true,
      checkedBy: pharmacistId, checkedRegistrationId: registration.id });
    const event = await prisma.auditEvent.findFirstOrThrow({ where: { tenantId: fx.tenantId,
      eventName: "prescription.recorded", entityId: row.id } });
    expect(event.payload).toMatchObject({ rxNumber: number, command: { commandId: payload.commandId,
      terminalId: counter.identity.terminalId, pharmacistRegistrationId: registration.id } });
    expect(await executionAudits(payload.commandId)).toBe(1);
    // A distinct command is another prescription; with no number the branch sequence allocates one.
    const second = await signedCommand(counter, RX, prescription(null), null);
    expect((await run(counter, second.request)).result).toMatchObject({ rxNumber: expect.stringMatching(/^RX-/) });
  });

  it("refuses an owner or manager with no registration: no prescription, receipt or spent nonce", async () => {
    for (const who of [fx.ownerId, fx.managerId]) {
      const counter = await counterFor(who);
      const number = rxNumber();
      const { payload, request } = await signedCommand(counter, RX, prescription(number), null);
      await expect(run(counter, request)).rejects.toMatchObject({ response: { code: "PHARMACIST_REQUIRED" } });
      expect(await recorded(number)).toBe(0);
      expect(await receiptsFor(payload.commandId)).toBe(0);
      expect(await challengeConsumed(payload.serverNonce)).toBe(false);
    }
  });

  it("refuses a command prepared before the registration was revoked", async () => {
    const registration = await registered();
    const counter = await counterFor(pharmacistId);
    const number = rxNumber();
    const { payload, request } = await signedCommand(counter, RX, prescription(number), null);
    await registrations.revoke(user(fx.ownerId), branch(), registration.id, "Struck off");
    await expect(run(counter, request)).rejects.toMatchObject({ response: { code: "PHARMACIST_REQUIRED" } });
    expect(await recorded(number)).toBe(0);
    expect(await receiptsFor(payload.commandId)).toBe(0);
  });

  it("takes no approval evidence and rolls everything back when its audit fails", async () => {
    await registered();
    const counter = await counterFor(pharmacistId);
    await expect(signedCommand(counter, RX, prescription(rxNumber()), randomUUID()))
      .rejects.toMatchObject({ response: { code: "INVALID_COMMAND" } });
    const number = rxNumber();
    const { payload, request } = await signedCommand(counter, RX, prescription(number), null);
    audit.failOn = "prescription.recorded";
    await expect(run(counter, request)).rejects.toThrow("Injected prescription.recorded audit failure");
    expect(await recorded(number)).toBe(0);
    expect(await receiptsFor(payload.commandId)).toBe(0);
    expect(await executionAudits(payload.commandId)).toBe(0);
    audit.failOn = null;
    expect((await run(counter, request)).result).toMatchObject({ rxNumber: number });
  });

  describe("a cashier recording with a registered pharmacist's PIN co-sign", () => {
    const PIN = "735190";
    let cashierId: string;
    let cashier: Counter;
    const issue = (body: unknown, overrides: Record<string, unknown> = {}, counter = cashier) =>
      cosigns.issue(counter.staff, branch(), {
        workSessionId: counter.session.workSessionId, operation: RX, body,
        pharmacistUserId: pharmacistId, pin: PIN, ...overrides,
      });
    const evidence = (id: string) =>
      prisma.pharmacistCosignEvidence.findFirstOrThrow({ where: { tenantId: fx.tenantId, id } });
    const evidenceCount = () => prisma.pharmacistCosignEvidence.count({ where: { tenantId: fx.tenantId } });

    beforeAll(async () => {
      const row = await prisma.appUser.create({ data: { tenantId: fx.tenantId,
        email: `rx-cashier-${randomUUID().slice(0, 8)}@it.test`, fullName: "Rx Cashier", passwordHash: "x" } });
      cashierId = row.id;
      await prisma.tenantMembership.create({ data: { tenantId: fx.tenantId, userId: cashierId } });
      await prisma.userBranchRole.create({ data: { tenantId: fx.tenantId, branchId: branch(), userId: cashierId,
        role: "cashier" } });
      await prisma.appUser.update({ where: { id: pharmacistId }, data: { posPinHash: await bcrypt.hash(PIN, 4) } });
      cashier = await counterFor(cashierId);
    });
    afterEach(() => prisma.appUser.update({ where: { id: pharmacistId },
      data: { failedPosPinAttempts: 0, posPinLockedUntil: null, posPinLockouts: 0 } }));

    it("records with the co-signer's registration, keeps both people in the provenance and replays a lost response without the spent co-sign", async () => {
      const registration = await registered();
      const number = rxNumber();
      const body = prescription(number);
      const cosign = await issue(body);
      expect(cosign).toEqual({ pharmacistEvidenceId: expect.any(String), pharmacistUserId: pharmacistId,
        pharmacistRegistrationId: registration.id, expiresAt: expect.any(Number) });
      const { payload, request } = await signedCommand(cashier, RX, body, null, cosign.pharmacistEvidenceId);
      expect(payload.pharmacistEvidenceId).toBe(cosign.pharmacistEvidenceId);
      const [a, b] = await Promise.all([run(cashier, request), run(cashier, request)]);
      expect(a.receiptId).toBe(b.receiptId);
      expect(a.result).toEqual({ type: "prescription.recorded", prescriptionId: expect.any(String), rxNumber: number,
        pharmacistRegistrationId: registration.id });
      expect(await recorded(number)).toBe(1);
      const row = await prisma.prescription.findFirstOrThrow({ where: { tenantId: fx.tenantId, rxNumber: number } });
      expect(row).toMatchObject({ createdBy: cashierId, checkedBy: pharmacistId, checkedRegistrationId: registration.id });
      // The register, the lookup and the record all say who typed it and which pharmacist checked it.
      const people = { recordedBy: { id: cashierId, fullName: "Rx Cashier" },
        checkedBy: { id: pharmacistId, fullName: "Rx Pharmacist", slmcNumber: registration.slmcNumber } };
      const register = await prescriptions.list(fx.tenantId, branch(), { q: number });
      expect(register.items).toEqual([expect.objectContaining({ rxNumber: number, ...people })]);
      expect(await prescriptions.getOne(fx.tenantId, branch(), row.id)).toMatchObject(people);
      expect(await prescriptions.search(fx.tenantId, branch(), { q: number })).toEqual([expect.objectContaining(people)]);
      const provenance = { commandId: payload.commandId, pharmacistRegistrationId: registration.id,
        pharmacistUserId: pharmacistId, pharmacistEvidenceId: cosign.pharmacistEvidenceId };
      const recordedEvent = await prisma.auditEvent.findFirstOrThrow({ where: { tenantId: fx.tenantId,
        eventName: "prescription.recorded", entityId: row.id } });
      expect(recordedEvent).toMatchObject({ actorUserId: cashierId, payload: { command: provenance } });
      const executed = await prisma.auditEvent.findFirstOrThrow({ where: { tenantId: fx.tenantId,
        eventName: "terminal.command_executed", payload: { path: ["commandId"], equals: payload.commandId } } });
      expect(executed).toMatchObject({ actorUserId: cashierId, payload: provenance });
      expect(await evidence(cosign.pharmacistEvidenceId)).toMatchObject({ staffUserId: cashierId,
        pharmacistUserId: pharmacistId, workSessionId: cashier.session.workSessionId,
        commandId: payload.commandId, registrationId: registration.id, consumedAt: expect.any(Date) });
      // The PIN is in no co-sign, command, receipt or audit.
      const issued = await prisma.auditEvent.findFirstOrThrow({ where: { tenantId: fx.tenantId,
        eventName: "pharmacist_cosign.issued", entityId: cosign.pharmacistEvidenceId } });
      const receipt = await prisma.terminalCommandReceipt.findFirstOrThrow({ where: { tenantId: fx.tenantId,
        commandId: payload.commandId } });
      for (const stored of [issued, recordedEvent, executed, receipt, await evidence(cosign.pharmacistEvidenceId)])
        expect(JSON.stringify(stored)).not.toMatch(/"pin"|735190/i);
      // The response was lost: the identical resend replays the receipt; the spent co-sign isn't needed again.
      const resent = await run(cashier, request);
      expect(resent).toMatchObject({ receiptId: a.receiptId, replayed: true, result: a.result });
      expect(await recorded(number)).toBe(1);
      expect(await executionAudits(payload.commandId)).toBe(1);
    });

    it("checks a recorded one with a pharmacist's PIN, once, and only for the details they saw", async () => {
      const CHECK = "POST /api/v1/prescriptions/:id/check" as const;
      const registration = await registered();
      const rx = await prisma.prescription.create({ data: { tenantId: fx.tenantId, branchId: branch(),
        rxNumber: rxNumber(), patientName: "Nimal Perera", doctorName: "Silva",
        issuedOn: new Date(`${businessDateKey("Asia/Colombo", new Date())}T00:00:00Z`), createdBy: cashierId } });
      const check = async (revision: number) => {
        const body = { prescriptionId: rx.id, revision };
        const cosign = await issue(body, { operation: CHECK });
        const { request } = await signedCommand(cashier, CHECK, body, null, cosign.pharmacistEvidenceId);
        return run(cashier, request);
      };
      const row = () => prisma.prescription.findFirstOrThrow({ where: { tenantId: fx.tenantId, id: rx.id } });
      // A cashier can't check it alone, whoever asks.
      await expect(signedCommand(cashier, CHECK, { prescriptionId: rx.id, revision: 1 }, null))
        .rejects.toMatchObject({ response: { code: "PERMISSION_DENIED" } });
      // Someone corrected it after the counter showed it.
      await prisma.prescription.updateMany({ where: { tenantId: fx.tenantId, id: rx.id }, data: { revision: 2 } });
      await expect(check(1)).rejects.toMatchObject({ response: { code: "PRESCRIPTION_CHANGED" } });
      expect((await row()).checkedBy).toBeNull();
      expect((await check(2)).result).toEqual({ type: "prescription.checked", prescriptionId: rx.id,
        rxNumber: rx.rxNumber, pharmacistRegistrationId: registration.id });
      expect(await row()).toMatchObject({ checkedBy: pharmacistId, checkedRegistrationId: registration.id });
      expect(await prisma.prescriptionEvent.findFirstOrThrow({ where: { tenantId: fx.tenantId, prescriptionId: rx.id } }))
        .toMatchObject({ kind: "checked", createdBy: cashierId,
          details: { fullName: "Rx Pharmacist", slmcNumber: registration.slmcNumber } });
      await expect(check(2)).rejects.toMatchObject({ response: { code: "PRESCRIPTION_ALREADY_CHECKED" } });
    });

    it("backfills who checked a prescription recorded before this was stored, from its audit provenance", async () => {
      const registration = await registered();
      const body = prescription(rxNumber());
      const cosign = await issue(body);
      const cosigned = await signedCommand(cashier, RX, body, null, cosign.pharmacistEvidenceId);
      const a = (await run(cashier, cosigned.request)).result as { prescriptionId: string };
      const own = await counterFor(pharmacistId);
      const alone = await signedCommand(own, RX, prescription(rxNumber()), null);
      const b = (await run(own, alone.request)).result as { prescriptionId: string };
      // Before the co-sign change the provenance had no pharmacistUserId: the recorder checked it.
      await prisma.$executeRaw`UPDATE audit_event SET payload = payload #- '{command,pharmacistUserId}'
        WHERE tenant_id = ${fx.tenantId}::uuid AND entity_id = ${b.prescriptionId}::uuid`;
      const ids = [a.prescriptionId, b.prescriptionId];
      await prisma.prescription.updateMany({ where: { tenantId: fx.tenantId, id: { in: ids } },
        data: { checkedBy: null, checkedRegistrationId: null } });
      const sql = readFileSync(join(__dirname, "../../prisma/migrations/20261105300000_prescription_checked_by/migration.sql"), "utf8");
      await prisma.$executeRawUnsafe(sql.slice(sql.indexOf("UPDATE prescription p")));
      const rows = await prisma.prescription.findMany({ where: { tenantId: fx.tenantId, id: { in: ids } },
        select: { id: true, checkedBy: true, checkedRegistrationId: true } });
      expect(rows.sort((x, y) => ids.indexOf(x.id) - ids.indexOf(y.id))).toEqual([
        { id: a.prescriptionId, checkedBy: pharmacistId, checkedRegistrationId: registration.id },
        { id: b.prescriptionId, checkedBy: pharmacistId, checkedRegistrationId: registration.id },
      ]);
      // The database pins the registration to the checker, and needs both or neither.
      await expect(prisma.prescription.updateMany({ where: { tenantId: fx.tenantId, id: a.prescriptionId },
        data: { checkedBy: cashierId } })).rejects.toThrow();
      await expect(prisma.prescription.updateMany({ where: { tenantId: fx.tenantId, id: a.prescriptionId },
        data: { checkedRegistrationId: null } })).rejects.toThrow();
      // A registration that isn't the checker's is never copied.
      await prisma.prescription.updateMany({ where: { tenantId: fx.tenantId, id: a.prescriptionId },
        data: { checkedBy: null, checkedRegistrationId: null } });
      await prisma.$executeRaw`UPDATE audit_event SET payload = jsonb_set(payload, '{command,pharmacistUserId}',
        to_jsonb(${cashierId}::text)) WHERE tenant_id = ${fx.tenantId}::uuid AND entity_id = ${a.prescriptionId}::uuid`;
      await prisma.$executeRawUnsafe(sql.slice(sql.indexOf("UPDATE prescription p")));
      expect(await prisma.prescription.findFirstOrThrow({ where: { tenantId: fx.tenantId, id: a.prescriptionId } }))
        .toMatchObject({ checkedBy: null, checkedRegistrationId: null });
    });

    it("still refuses a cashier recording alone, whose role has no prescriptions.create", async () => {
      await registered();
      await expect(signedCommand(cashier, RX, prescription(rxNumber()), null))
        .rejects.toMatchObject({ response: { code: "PERMISSION_DENIED" } });
    });

    it("refuses an unregistered, expired or revoked co-signer with APPROVER_NOT_QUALIFIED and records nothing", async () => {
      const before = await evidenceCount();
      // No registration: refused after the PIN, with no co-sign issued.
      await expect(issue(prescription(rxNumber()))).rejects.toMatchObject({ response: { code: "APPROVER_NOT_QUALIFIED" } });
      // Expired yesterday (in the branch's timezone).
      const expired = await prisma.pharmacistRegistration.create({ data: { tenantId: fx.tenantId, userId: pharmacistId,
        slmcNumber: `EXP-${randomUUID().slice(0, 8).toUpperCase()}`, recordedByUserId: fx.ownerId,
        recordedAt: new Date(Date.now() - 400 * 86_400_000),
        expiresOn: new Date(`${businessDateKey("Asia/Colombo", new Date(Date.now() - 86_400_000))}T00:00:00Z`) } });
      await expect(issue(prescription(rxNumber()))).rejects.toMatchObject({ response: { code: "APPROVER_NOT_QUALIFIED" } });
      expect(await evidenceCount()).toBe(before);
      await registrations.revoke(user(fx.ownerId), branch(), expired.id, "test reset");
      // Revoked between the co-sign and the command: the command is refused and leaves no trace.
      const registration = await registered();
      const number = rxNumber();
      const cosign = await issue(prescription(number));
      const { payload, request } = await signedCommand(cashier, RX, prescription(number), null, cosign.pharmacistEvidenceId);
      await registrations.revoke(user(fx.ownerId), branch(), registration.id, "Struck off");
      await expect(run(cashier, request)).rejects.toMatchObject({ response: { code: "APPROVER_NOT_QUALIFIED" } });
      expect(await recorded(number)).toBe(0);
      expect(await receiptsFor(payload.commandId)).toBe(0);
      expect(await challengeConsumed(payload.serverNonce)).toBe(false);
      expect((await evidence(cosign.pharmacistEvidenceId)).consumedAt).toBeNull();
    });

    it("counts a wrong PIN towards the co-signer's own lock, and a locked PIN refuses the right one", async () => {
      await registered();
      const before = await evidenceCount();
      for (let attempt = 1; attempt <= 5; attempt++)
        await expect(issue(prescription(rxNumber()), { pin: "000000" }))
          .rejects.toMatchObject({ response: { code: "APPROVER_PIN_INCORRECT" } });
      const locked = await prisma.appUser.findUniqueOrThrow({ where: { id: pharmacistId } });
      expect(locked.posPinLockedUntil?.getTime()).toBeGreaterThan(Date.now());
      await expect(issue(prescription(rxNumber()))).rejects.toMatchObject({ response: { code: "APPROVER_PIN_LOCKED" } });
      expect(await evidenceCount()).toBe(before);
      expect(await prisma.auditEvent.count({ where: { tenantId: fx.tenantId, eventName: "sale.pharmacist_pin_failed",
        entityId: pharmacistId, actorUserId: cashierId } })).toBe(5);
      // Only someone signed in at a counter may try: a closed or another person's session is refused first.
      await expect(cosigns.issue(user(fx.managerId), branch(), { workSessionId: cashier.session.workSessionId,
        operation: RX, body: prescription(rxNumber()), pharmacistUserId: pharmacistId, pin: "000000" }))
        .rejects.toMatchObject({ response: { code: "SESSION_INVALID" } });
      expect((await prisma.appUser.findUniqueOrThrow({ where: { id: pharmacistId } })).failedPosPinAttempts).toBe(0);
    });

    it("spends a co-sign once, only on the counter session and exact body it was given for, and keeps it", async () => {
      await registered();
      const body = prescription(null);
      const cosign = await issue(body);
      // Another body, or another counter session, can't use it.
      const other = await signedCommand(cashier, RX, prescription(rxNumber()), null, cosign.pharmacistEvidenceId);
      await expect(run(cashier, other.request)).rejects.toMatchObject({ response: { code: "COSIGN_INVALID" } });
      expect(await challengeConsumed(other.payload.serverNonce)).toBe(false);
      const ownerCounter = await counterFor(fx.ownerId);
      const elsewhere = await signedCommand(ownerCounter, RX, body, null, cosign.pharmacistEvidenceId);
      await expect(run(ownerCounter, elsewhere.request)).rejects.toMatchObject({ response: { code: "COSIGN_INVALID" } });
      // Its own command spends it; a second command for the same body can't.
      const first = await signedCommand(cashier, RX, body, null, cosign.pharmacistEvidenceId);
      await run(cashier, first.request);
      const second = await signedCommand(cashier, RX, body, null, cosign.pharmacistEvidenceId);
      await expect(run(cashier, second.request)).rejects.toMatchObject({ response: { code: "COSIGN_INVALID" } });
      expect(await receiptsFor(second.payload.commandId)).toBe(0);
      expect(await challengeConsumed(second.payload.serverNonce)).toBe(false);
      // An expired co-sign is refused too.
      const stale = await prisma.pharmacistCosignEvidence.create({ data: { tenantId: fx.tenantId, branchId: branch(),
        workSessionId: cashier.session.workSessionId, staffUserId: cashierId, pharmacistUserId: pharmacistId,
        operation: RX, bodyDigest: (await evidence(cosign.pharmacistEvidenceId)).bodyDigest,
        createdAt: new Date(Date.now() - 600_000), expiresAt: new Date(Date.now() - 1_000) } });
      const late = await signedCommand(cashier, RX, body, null, stale.id);
      await expect(run(cashier, late.request)).rejects.toMatchObject({ response: { code: "COSIGN_INVALID" } });
      // Only clinical operations take one, and co-signs are retained.
      const st = await approvedStocktake(45, 50);
      const stocktake = await counterFor(fx.managerId);
      await expect(signedCommand(stocktake, "POST /api/v1/stocktakes/:id/post", { stocktakeId: st.id }, st.approvalId,
        cosign.pharmacistEvidenceId)).rejects.toMatchObject({ response: { code: "INVALID_COMMAND" } });
      await expect(prisma.pharmacistCosignEvidence.deleteMany({ where: { tenantId: fx.tenantId, id: stale.id } }))
        .rejects.toThrow(/retained/);
      await expect(prisma.pharmacistCosignEvidence.updateMany({ where: { tenantId: fx.tenantId,
        id: cosign.pharmacistEvidenceId }, data: { consumedAt: null, commandId: null, registrationId: null } }))
        .rejects.toThrow(/immutable/);
    });
  });
});

describe("production providers stay fail-closed", () => {
  it("denies execution without a test attendance or hours provider", async () => {
    const counter = await counterFor(fx.managerId);
    const st = await approvedStocktake(42, 50);
    const { request, payload } = await signedCommand(counter, "POST /api/v1/stocktakes/:id/post", { stocktakeId: st.id }, st.approvalId);
    const productionTrust = new TerminalTrustService(access, audit, new LocalAttendanceVerifier());
    const production = new TerminalCommandExecutor(proxy as never, productionTrust,
      new OperationAuthorizationService(access, productionTrust, new MandatoryOperationEvidence(), approvals),
      new SignedOperations(stocktakes, adjustments, inventory, deliveries, importStock, imports, {} as never, {} as never, {} as never, {} as never, {} as never, prescriptions), audit, access);
    await expect(production.execute(counter.staff, branch(), request)).rejects.toMatchObject({
      response: { code: "LOCAL_ATTENDANCE_UNAVAILABLE" } });
    const hoursOnly = new TerminalCommandExecutor(proxy as never, trust,
      new OperationAuthorizationService(access, trust, new MandatoryOperationEvidence(), approvals),
      new SignedOperations(stocktakes, adjustments, inventory, deliveries, importStock, imports, {} as never, {} as never, {} as never, {} as never, {} as never, prescriptions), audit, access);
    await expect(hoursOnly.execute(counter.staff, branch(), request)).rejects.toMatchObject({
      response: { code: "BRANCH_HOURS_NOT_CONFIGURED" } });
    expect((await batchTotals(prisma, st.batchId)).onHand).toBe(50);
    expect(await receiptsFor(payload.commandId)).toBe(0);
  });
});

describe("signed execution with recorded console attendance (P1 #47 with P2 #93)", () => {
  it("posts once on a console proof recorded for the command, through the production verifier", async () => {
    const counter = await counterFor(fx.managerId);
    const st = await approvedStocktake(44, 50);
    const { payload, request } = await signedCommand(counter, "POST /api/v1/stocktakes/:id/post",
      { stocktakeId: st.id }, st.approvalId);
    // What desktop main signs and uploads before sending the command (attendance/attestation.ts).
    const proofs = new AttendanceProofsService(proxy as never, access);
    const attest = (command: OnlineTerminalCommand<unknown>, windowsSession: WindowsSessionEvidence) => {
      const a: LocalAttendanceAttestation = {
        contractVersion: 1, kind: "local_attendance", proofId: randomUUID(), purpose: "command",
        identity: command.identity, actorUserId: counter.staff.userId,
        registerId: command.session.registerId, tillId: command.session.tillId,
        payloadDigest: sha256(boundedCanonical(command)), windowsSession,
        appVersion: "0.0.1", observedAt: Date.now(),
      };
      return proofs.record(counter.staff, branch(), counter.device.sign(a, a.identity.keyId, "attendance"));
    };
    const productionTrust = new TerminalTrustService(access, audit, new LocalAttendanceVerifier());
    const production = new TerminalCommandExecutor(proxy as never, productionTrust,
      new OperationAuthorizationService(access, productionTrust,
        new OpenHours(undefined, undefined, registrations), approvals),
      operations, audit, access);
    const send = (attendanceProofId: string, command = request.command) =>
      production.execute(counter.staff, branch(), { command, attendanceProofId });

    await expect(attest(payload, { sessionId: 2, protocol: "rdp", remoteSession: true }))
      .rejects.toMatchObject({ response: { code: "REMOTE_SESSION_DENIED" } });
    const proof = await attest(payload, { sessionId: 1, protocol: "console", remoteSession: false });
    const first = await send(proof.proofId);
    expect(first).toMatchObject({ replayed: false, commandId: payload.commandId,
      result: { type: "stocktake.posted", stocktakeId: st.id, effect: "applied" } });
    expect((await batchTotals(prisma, st.batchId)).onHand).toBe(44);
    const used = await prisma.terminalAttendanceProof.findFirstOrThrow({
      where: { tenantId: fx.tenantId, id: proof.proofId } });
    expect(used.consumedAt).not.toBeNull();
    // A lost response is replayed from the receipt; the spent proof is not asked for again.
    expect(await send(proof.proofId)).toMatchObject({ replayed: true, commandId: payload.commandId });
    expect(await receiptsFor(payload.commandId)).toBe(1);

    // The spent proof does not carry another command.
    const other = await approvedStocktake(45, 50);
    const next = await signedCommand(counter, "POST /api/v1/stocktakes/:id/post",
      { stocktakeId: other.id }, other.approvalId);
    await expect(send(proof.proofId, next.request.command)).rejects.toMatchObject({
      response: { code: "LOCAL_ATTENDANCE_UNAVAILABLE" } });
    expect((await batchTotals(prisma, other.batchId)).onHand).toBe(50);
    expect(await receiptsFor(next.payload.commandId)).toBe(0);
  });
});

export type { OnlineCommandReceipt };

describe("W5 #67 (D-W3): a count is opened and closed at the counter, and lines are attributed", () => {
  async function draftCount(qty = 30) {
    const batchId = await createStockedBatch(prisma, stock, fx, { qty });
    const clerk = actor(fx.clerkId, ["stocktakes.use"]);
    const created = await stocktakes.create(fx.tenantId, branch(), fx.clerkId,
      { scope: "custom", batchIds: [batchId], counterIds: [fx.clerkId] }, clerk);
    return { id: created.id, batchId, clerk };
  }
  const status = async (id: string) =>
    (await prisma.stocktake.findFirstOrThrow({ where: { tenantId: fx.tenantId, id } })).status;

  it("starts and submits as signed commands; a second start or submit changes nothing", async () => {
    const counter = await counterFor(fx.clerkId);
    const st = await draftCount();
    const start = await signedCommand(counter, "POST /api/v1/stocktakes/:id/start", { stocktakeId: st.id }, null);
    const started = await run(counter, start.request);
    expect(started.result).toEqual({ type: "stocktake.started", stocktakeId: st.id, effect: "applied" });
    expect(await status(st.id)).toBe("counting");
    const event = await prisma.auditEvent.findFirstOrThrow({ where: { tenantId: fx.tenantId, eventName: "stocktake.started", entityId: st.id } });
    expect(event.payload).toMatchObject({ command: { commandId: start.payload.commandId, enrollmentId: counter.identity.enrollmentId } });

    const again = await signedCommand(counter, "POST /api/v1/stocktakes/:id/start", { stocktakeId: st.id }, null);
    expect((await run(counter, again.request)).result).toMatchObject({ effect: "already_applied" });

    // D-W3: the counter and the web each enter lines while the count is open, attributed to each.
    await stocktakes.upsertLines(fx.tenantId, branch(), fx.clerkId, st.id, { lines: [{ batchId: st.batchId, countedQty: 28 }] }, st.clerk);
    const manager = actor(fx.managerId, "all", { canSelfApprove: true });
    await stocktakes.upsertLines(fx.tenantId, branch(), fx.managerId, st.id, { lines: [{ batchId: st.batchId, countedQty: 29 }] }, manager);
    const entries = await prisma.stocktakeCountEntry.findMany({ where: { tenantId: fx.tenantId, stocktakeId: st.id }, orderBy: { countedAt: "asc" } });
    expect(entries.map((e) => [e.countedBy, e.countedQty])).toEqual([[fx.clerkId, 28], [fx.managerId, 29]]);

    const submit = await signedCommand(counter, "POST /api/v1/stocktakes/:id/submit", { stocktakeId: st.id }, null);
    expect((await run(counter, submit.request)).result).toEqual({ type: "stocktake.submitted", stocktakeId: st.id, effect: "applied" });
    expect(await status(st.id)).toBe("submitted");
    const resend = await signedCommand(counter, "POST /api/v1/stocktakes/:id/submit", { stocktakeId: st.id }, null);
    expect((await run(counter, resend.request)).result).toMatchObject({ effect: "already_applied" });
    // Nothing moved: posting the approved count is the only stock step.
    expect((await batchTotals(prisma, st.batchId)).onHand).toBe(30);
  });

  it("refuses to submit a count with uncounted lines", async () => {
    const counter = await counterFor(fx.clerkId);
    const st = await draftCount();
    await run(counter, (await signedCommand(counter, "POST /api/v1/stocktakes/:id/start", { stocktakeId: st.id }, null)).request);
    await expect(run(counter, (await signedCommand(counter, "POST /api/v1/stocktakes/:id/submit", { stocktakeId: st.id }, null)).request))
      .rejects.toThrow(/Count all lines/);
    expect(await status(st.id)).toBe("counting");
  });

  it("refuses the browser start, submit and complete at a live branch only; fallback and not-live still may", async () => {
    const st = await draftCount();
    const setRollout = (data: Prisma.BranchUpdateInput) =>
      prisma.branch.update({ where: { id: branch() }, data });
    try {
      await setRollout({ desktopPosRollout: "live", desktopPosLiveAt: new Date(), posFallbackStartedAt: null, posFallbackEndsAt: null });
      await expect(stocktakes.assertBrowserMayCount(fx.tenantId, branch()))
        .rejects.toMatchObject({ response: { code: "TERMINAL_REQUIRED" } });
      await setRollout({ posFallbackStartedAt: new Date(), posFallbackEndsAt: new Date(Date.now() + 3_600_000) });
      await expect(stocktakes.assertBrowserMayCount(fx.tenantId, branch())).resolves.toBeUndefined();
    } finally {
      await setRollout({ desktopPosRollout: "not_live", desktopPosLiveAt: null, posFallbackStartedAt: null, posFallbackEndsAt: null });
    }
    await expect(stocktakes.assertBrowserMayCount(fx.tenantId, branch())).resolves.toBeUndefined();
    expect(await status(st.id)).toBe("draft");
  });
});

describe("W5 #67: confirming an imported batch's expiry at the counter", () => {
  async function placeholderBatch() {
    const batchId = await createStockedBatch(prisma, stock, fx, { qty: 12 });
    await prisma.batch.update({ where: { id: batchId }, data: { needsExpiryReview: true, expiryDate: new Date("2099-12-31T00:00:00Z") } });
    return batchId;
  }
  const confirm = (counter: Counter, batchId: string, expiryDate: string) =>
    signedCommand(counter, "POST /api/v1/inventory/batches/:id/confirm-expiry", { batchId, expiryDate }, null);

  it("confirms once as a signed command; the same date again is already applied, another date is refused", async () => {
    const counter = await counterFor(fx.managerId);
    const batchId = await placeholderBatch();
    const first = await confirm(counter, batchId, "2027-08-31");
    expect((await run(counter, first.request)).result).toMatchObject({
      type: "batch.expiry_confirmed", batchId, expiryDate: "2027-08-31", effect: "applied" });
    expect(await prisma.batch.findUniqueOrThrow({ where: { id: batchId } })).toMatchObject({
      needsExpiryReview: false, expiryDate: new Date("2027-08-31T00:00:00Z") });
    const event = await prisma.auditEvent.findFirstOrThrow({ where: { tenantId: fx.tenantId, eventName: "batch.expiry_confirmed", entityId: batchId } });
    expect(event.payload).toMatchObject({ expiryDate: "2027-08-31", command: { commandId: first.payload.commandId } });

    expect((await run(counter, (await confirm(counter, batchId, "2027-08-31")).request)).result).toMatchObject({ effect: "already_applied" });
    await expect(run(counter, (await confirm(counter, batchId, "2028-01-31")).request)).rejects.toThrow(/another date/);
    expect(await prisma.auditEvent.count({ where: { tenantId: fx.tenantId, eventName: "batch.expiry_confirmed", entityId: batchId } })).toBe(1);
    // Nothing moved: on hand is unchanged.
    expect((await batchTotals(prisma, batchId)).onHand).toBe(12);
  });

  it("refuses a malformed date before anything is signed", async () => {
    const batchId = await placeholderBatch();
    const cashierLike = await counterFor(fx.clerkId);
    // A date that is not YYYY-MM-DD never reaches the service.
    await expect(confirm(cashierLike, batchId, "31/08/2027")).rejects.toBeDefined();
    expect((await prisma.batch.findUniqueOrThrow({ where: { id: batchId } })).needsExpiryReview).toBe(true);
  });

  it("the browser route refuses at a live branch, and still works before go-live", async () => {
    const batchId = await placeholderBatch();
    try {
      await prisma.branch.update({ where: { id: branch() }, data: { desktopPosRollout: "live", desktopPosLiveAt: new Date(),
        posFallbackStartedAt: null, posFallbackEndsAt: null } });
      await expect(inventory.confirmBatchExpiry(fx.tenantId, branch(), fx.managerId, batchId, "2027-08-31"))
        .rejects.toMatchObject({ response: { code: "TERMINAL_REQUIRED" } });
      expect((await prisma.batch.findUniqueOrThrow({ where: { id: batchId } })).needsExpiryReview).toBe(true);
    } finally {
      await prisma.branch.update({ where: { id: branch() }, data: { desktopPosRollout: "not_live", desktopPosLiveAt: null,
        posFallbackStartedAt: null, posFallbackEndsAt: null } });
    }
    await expect(inventory.confirmBatchExpiry(fx.tenantId, branch(), fx.managerId, batchId, "2027-08-31"))
      .resolves.toMatchObject({ needsExpiryReview: false });
  });
});

describe("W5 #67 review follow-ups on counting (#283)", () => {
  async function draft(qty = 20) {
    const batchId = await createStockedBatch(prisma, stock, fx, { qty });
    const clerk = actor(fx.clerkId, ["stocktakes.use"]);
    const created = await stocktakes.create(fx.tenantId, branch(), fx.clerkId,
      { scope: "custom", batchIds: [batchId], counterIds: [fx.clerkId] }, clerk);
    return { id: created.id, batchId, clerk };
  }
  const status = async (id: string) =>
    (await prisma.stocktake.findFirstOrThrow({ where: { tenantId: fx.tenantId, id } })).status;
  const setRollout = (data: Prisma.BranchUpdateInput) => prisma.branch.update({ where: { id: branch() }, data });
  const NOT_LIVE = { desktopPosRollout: "not_live" as const, desktopPosLiveAt: null, posFallbackStartedAt: null, posFallbackEndsAt: null };

  it("the browser start, submit and post refuse at a live branch inside the service, changing nothing", async () => {
    const st = await draft();
    const approved = await approvedStocktake(18, 20);
    try {
      await setRollout({ desktopPosRollout: "live", desktopPosLiveAt: new Date(), posFallbackStartedAt: null, posFallbackEndsAt: null });
      await expect(stocktakes.start(fx.tenantId, branch(), fx.clerkId, st.id, st.clerk))
        .rejects.toMatchObject({ response: { code: "TERMINAL_REQUIRED" } });
      await expect(stocktakes.post(user(fx.ownerId), branch(), approved.id))
        .rejects.toMatchObject({ response: { code: "TERMINAL_REQUIRED" } });
    } finally {
      await setRollout(NOT_LIVE);
    }
    expect(await status(st.id)).toBe("draft");
    expect(await status(approved.id)).toBe("approved");
    expect((await batchTotals(prisma, approved.batchId)).onHand).toBe(20);
  });

  it("a signed complete needs stocktakes.review, and opening needs a counter's write access", async () => {
    const st = await draft();
    const counter = await counterFor(fx.clerkId);
    // Refused when the command is prepared, before anything can be signed.
    await expect(signedCommand(counter, "POST /api/v1/stocktakes/:id/complete", { stocktakeId: st.id }, null))
      .rejects.toMatchObject({ response: { code: "PERMISSION_DENIED" } });
    await expect(tx((c) => stocktakes.startInTransaction(c, fx.tenantId, branch(), fx.clerkId, st.id, actor(fx.clerkId, []))))
      .rejects.toThrow(/permission to start/);
    expect(await status(st.id)).toBe("draft");
  });

  it("the start audit is in the start's transaction, and the submit audit carries the command", async () => {
    const st = await draft();
    audit.failOn = "stocktake.started";
    await expect(stocktakes.start(fx.tenantId, branch(), fx.clerkId, st.id, st.clerk)).rejects.toThrow(/Injected/);
    audit.failOn = null;
    expect(await status(st.id)).toBe("draft");
    expect(await prisma.stocktakeSnapshotLine.count({ where: { tenantId: fx.tenantId, stocktakeId: st.id } })).toBe(0);

    const counter = await counterFor(fx.clerkId);
    await run(counter, (await signedCommand(counter, "POST /api/v1/stocktakes/:id/start", { stocktakeId: st.id }, null)).request);
    await stocktakes.upsertLines(fx.tenantId, branch(), fx.clerkId, st.id, { lines: [{ batchId: st.batchId, countedQty: 19 }] }, st.clerk);
    const submit = await signedCommand(counter, "POST /api/v1/stocktakes/:id/submit", { stocktakeId: st.id }, null);
    await run(counter, submit.request);
    const event = await prisma.auditEvent.findFirstOrThrow({ where: { tenantId: fx.tenantId, eventName: "stocktake.submitted", entityId: st.id } });
    expect(event.payload).toMatchObject({ command: { commandId: submit.payload.commandId, enrollmentId: counter.identity.enrollmentId } });
  });

  it("a line entry waits on the count's lock, so none lands after a submit", async () => {
    const st = await draft();
    await stocktakes.start(fx.tenantId, branch(), fx.clerkId, st.id, st.clerk);
    let release!: () => void;
    let ready!: (pid: number) => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const acquired = new Promise<number>((resolve) => { ready = resolve; });
    // Holds the count's lock, as a submit does, and closes the count before letting go.
    const blocker = prisma.$transaction(async (c) => {
      await c.$queryRaw`SELECT id FROM stocktake WHERE tenant_id = ${fx.tenantId}::uuid AND id = ${st.id}::uuid FOR UPDATE`;
      const rows = await c.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      ready(rows[0]!.pid);
      await gate;
      await c.stocktake.update({ where: { id: st.id }, data: { status: "submitted", submittedAt: new Date() } });
    }, { timeout: 15_000 });
    const pid = await acquired;
    const entry = Promise.allSettled([stocktakes.upsertLines(fx.tenantId, branch(), fx.clerkId, st.id,
      { lines: [{ batchId: st.batchId, countedQty: 7 }] }, st.clerk)]);
    try {
      let waited = false;
      for (let i = 0; i < 80 && !waited; i++) {
        const rows = await prisma.$queryRaw<{ waiting: boolean }[]>`SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE ${pid}::integer = ANY(pg_blocking_pids(pid))) AS waiting`;
        waited = rows[0]!.waiting;
        if (!waited) await new Promise((resolve) => setTimeout(resolve, 25));
      }
      expect(waited).toBe(true);
    } finally {
      release();
      await blocker;
    }
    const [outcome] = await entry;
    expect(outcome.status).toBe("rejected");
    expect((outcome as PromiseRejectedResult).reason.message).toMatch(/only be edited while the stocktake is counting/);
    expect(await prisma.stocktakeCountEntry.count({ where: { tenantId: fx.tenantId, stocktakeId: st.id } })).toBe(0);
  });
});

/**
 * P6 #52: the whole chain, end to end, per kind of work. A document is prepared and approved on
 * the web; the Counter work list offers it with the exact approval to pin; the signed command built
 * from that task makes one effect and a retry replays it; a different command for the same
 * document changes nothing more; and a document whose approval has since gone stale is not offered
 * as ready and refuses with no effect.
 */
describe("shared task → exact approved document → one local effect (P6 #52)", () => {
  let counter: Counter;
  const work = new CounterWorkService(proxy as never,
    new AccessService(proxy as never, new PermissionsService(proxy as never, { get: () => 0 } as never)),
    { list: async () => [] } as never);
  beforeAll(async () => { counter = await counterFor(fx.managerId); });

  async function listed(id: string) {
    const roles = await prisma.userBranchRole.findMany({ where: { tenantId: fx.tenantId, userId: fx.managerId } });
    const caller = { ...user(fx.managerId), branchRoles: roles.map(r => ({ branchId: r.branchId, role: r.role, roleId: r.roleId })) };
    return (await work.list(caller, branch())).find(item => item.id === id);
  }
  /** The signed command exactly as the task describes it: operation, id key and pinned approval. */
  async function commandFromTask(id: string) {
    const item = (await listed(id))!;
    expect(item.task).toMatchObject({ stage: "ready_for_execution", freshness: { stale: false } });
    expect(item.task.nextAction.executable).toBe(true);
    expect(item.approval.state).toBe("matches");
    const { bodyIdKey, approvalEvidenceId } = item.task.signedExecution;
    return signedCommand(counter, item.operation as SignedPhysicalOperation, { [bodyIdKey]: id }, approvalEvidenceId);
  }

  it("held write-off: offered, executed once, replayed, and not executable twice", async () => {
    const held = await approvedHeldAdjustment();
    const { request, payload } = await commandFromTask(held.id);
    const first = await run(counter, request);
    expect(first.result).toMatchObject({ type: "held_adjustment.posted", effect: "applied" });
    expect(await run(counter, request)).toEqual({ ...first, replayed: true });
    expect((await batchTotals(prisma, held.batchId)).onHand).toBe(18);
    expect(await auditsFor("inventory.write_off_posted", held.id)).toBe(1);
    expect(await executionAudits(payload.commandId)).toBe(1);

    // Posted work leaves the ready list, and a second, different command changes nothing more.
    expect((await listed(held.id))?.task.stage).not.toBe("ready_for_execution");
    const another = await signedCommand(counter, "POST /api/v1/inventory/held-adjustments/:id/post",
      { heldAdjustmentId: held.id }, held.approvalId);
    const second = await run(counter, another.request).then(r => r.result, () => "refused");
    expect(second === "refused" || (second as { effect?: string }).effect !== "applied").toBe(true);
    expect((await batchTotals(prisma, held.batchId)).onHand).toBe(18);
    expect(await auditsFor("inventory.write_off_posted", held.id)).toBe(1);
  });

  it("held delivery: offered, received once, replayed with the same goods receipt", async () => {
    const held = await approvedHeldDelivery();
    const { request } = await commandFromTask(held.id);
    const first = await run(counter, request);
    expect(first.result).toMatchObject({ type: "held_delivery.posted", effect: "applied" });
    expect(await run(counter, request)).toEqual({ ...first, replayed: true });
    expect((await batchTotals(prisma, held.batchId)).onHand).toBe(22);
    expect(await prisma.goodsReceipt.count({ where: { tenantId: fx.tenantId, purchaseOrderId: held.poId } })).toBe(1);
    expect((await listed(held.id))?.task.stage).not.toBe("ready_for_execution");
  });

  it("stock count: offered, posted once, replayed", async () => {
    const count = await approvedStocktake(47, 50);
    const { request } = await commandFromTask(count.id);
    const first = await run(counter, request);
    expect(await run(counter, request)).toEqual({ ...first, replayed: true });
    expect((await batchTotals(prisma, count.batchId)).onHand).toBe(47);
    expect(await auditsFor("stocktake.posted", count.id)).toBe(1);
  });

  it("stale evidence: a delivery whose order moved after approval is not ready and refuses with no effect", async () => {
    const held = await approvedHeldDelivery();
    const heldRow = await prisma.heldDelivery.findFirstOrThrow({ where: { tenantId: fx.tenantId, id: held.id } });
    await prisma.purchaseOrder.update({ where: { id: heldRow.purchaseOrderId, tenantId: fx.tenantId },
      data: { approvalVersion: { increment: 1 } } });

    const item = (await listed(held.id))!;
    expect(item.approval.state).toBe("changed");
    expect(item.task).toMatchObject({ stage: "blocked_approval", blocker: { code: "APPROVAL_STALE" } });
    expect(item.task.nextAction.executable).toBe(false);

    // Built by hand against the old approval, as a stale counter screen would.
    const { request, payload } = await signedCommand(counter, "POST /api/v1/purchasing/held-deliveries/:id/post",
      { heldDeliveryId: held.id }, held.approvalId);
    await expect(run(counter, request)).rejects.toThrow();
    expect((await batchTotals(prisma, held.batchId)).onHand).toBe(20);
    expect(await receiptsFor(payload.commandId)).toBe(0);
    expect(await prisma.goodsReceipt.count({ where: { tenantId: fx.tenantId, purchaseOrderId: held.poId } })).toBe(0);
  });
});
