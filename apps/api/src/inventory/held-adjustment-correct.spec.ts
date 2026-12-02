import { BadRequestException, ConflictException, ForbiddenException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { heldAdjustmentMaterial, heldReview } from "../security/held-approval-material";
import { AdjustmentService } from "./adjustment.service";
import type { CorrectHeldAdjustmentDto } from "./dto/correct-held-adjustment.dto";

const manager: RequestUser = {
  tenantId: "tenant-1",
  userId: "manager-1",
  tokenVersion: 0,
  branchRoles: [],
  email: "manager@test",
  fullName: "Manager",
  authMethod: "cookie",
};
const BRANCH = "branch-1";
const ID = "held-1";

type Row = ReturnType<typeof heldRow>;

function heldRow(fields: Partial<{ status: string; qty: number; kind: string; note: string | null;
  payload: Record<string, unknown>; executionApprovalId: string | null; requestedBy: string }> = {}) {
  const qty = fields.qty ?? 2;
  return {
    id: ID,
    tenantId: manager.tenantId,
    branchId: BRANCH,
    productId: "product-1",
    batchId: "batch-1",
    kind: fields.kind ?? "lost",
    qty,
    value: new Prisma.Decimal(10).mul(qty),
    note: fields.note === undefined ? "Missing" : fields.note,
    payload: fields.payload ?? { productId: "product-1", batchId: "batch-1", qty, kind: "lost",
      reason: "Missing", movementType: "adjustment_out" },
    status: fields.status ?? "awaiting_approval",
    approvalVersion: 1,
    metadataVersion: 1,
    referenceId: null,
    executionApprovalId: fields.executionApprovalId ?? null,
    executedBy: null,
    executedAt: null,
    requestedBy: fields.requestedBy ?? "clerk-1",
    requestedAt: new Date("2026-11-04T08:00:00Z"),
    decidedBy: null,
    decidedAt: null,
    decisionNote: null,
    product: { id: "product-1", sku: "P1", name: "Paracetamol" },
    batch: { id: "batch-1", batchNo: "B1", expiryDate: new Date("2027-01-01T00:00:00Z") },
    requester: { id: fields.requestedBy ?? "clerk-1", fullName: "Clerk" },
    decider: null,
  };
}

const review = (row: Row) =>
  heldReview("held_adjustment", row.approvalVersion, heldAdjustmentMaterial(row as never));

function setup(row: Row, opts: { canWriteOff?: boolean; canSelfApprove?: boolean } = {}) {
  let current = row;
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([]),
    heldAdjustment: {
      findFirst: jest.fn(async () => current),
      update: jest.fn(async ({ data }: { data: Partial<Row> }) => {
        current = { ...current, ...data } as Row;
        return current;
      }),
    },
    batch: { findFirst: jest.fn().mockResolvedValue({ id: "batch-1", costPrice: new Prisma.Decimal("10.00") }) },
  };
  const prisma = { $transaction: jest.fn(async (fn: (client: typeof tx) => unknown) => fn(tx)) };
  const actor = {
    userId: manager.userId,
    canSelfApprove: opts.canSelfApprove ?? false,
    has: jest.fn((key: string) => key === "inventory.write_off" ? opts.canWriteOff ?? true : true),
  };
  const access = { resolveLive: jest.fn().mockResolvedValue(actor) };
  const notifications = { notifyUser: jest.fn().mockResolvedValue(undefined) };
  const audit = { log: jest.fn().mockResolvedValue(undefined) };
  const service = new AdjustmentService(prisma as never, {} as never, notifications as never,
    audit as never, access as never, {} as never);
  return { service, tx, audit, notifications };
}

const body = (row: Row, fields: Partial<CorrectHeldAdjustmentDto>) =>
  ({ ...review(row), ...fields }) as CorrectHeldAdjustmentDto;

describe("correcting a held write-off", () => {
  it("rewrites quantity in the saved adjustment and its value, and says it needs fresh approval", async () => {
    const row = heldRow({ status: "approved", executionApprovalId: "approval-1" });
    const { service, tx, audit, notifications } = setup(row);
    const result = await service.correct(manager, BRANCH, ID, body(row, { qty: 1 }));
    expect(tx.heldAdjustment.update).toHaveBeenCalledWith({
      where: { id: ID, tenantId: "tenant-1", branchId: BRANCH },
      data: expect.objectContaining({ qty: 1, kind: "lost", value: new Prisma.Decimal("10.00"),
        payload: expect.objectContaining({ qty: 1, reason: "Missing", movementType: "adjustment_out" }) }),
    });
    expect(result.needsFreshApproval).toBe(true);
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({
      eventName: "inventory.write_off_corrected",
      payload: expect.objectContaining({ needsFreshApproval: true, replacedApprovalId: "approval-1",
        before: expect.objectContaining({ qty: 2 }), after: expect.objectContaining({ qty: 1 }) }),
    }), tx);
    expect(notifications.notifyUser).toHaveBeenCalledWith("tenant-1", "clerk-1", expect.anything(),
      expect.objectContaining({ entityType: "held_adjustment", entityId: ID }), { branchId: BRANCH });
  });

  it("changes only the note when that is all that changed, keeping the approval", async () => {
    const row = heldRow({ status: "approved", executionApprovalId: "approval-1" });
    const { service, tx, notifications } = setup(row);
    const result = await service.correct(manager, BRANCH, ID, body(row, { note: "  Shelf 4 recount  ", qty: 2 }));
    expect(tx.heldAdjustment.update).toHaveBeenCalledWith(expect.objectContaining({ data: { note: "Shelf 4 recount" } }));
    expect(result.needsFreshApproval).toBe(false);
    expect(notifications.notifyUser).not.toHaveBeenCalled();
  });

  it("writes nothing when nothing changed", async () => {
    const row = heldRow();
    const { service, tx, audit } = setup(row);
    const result = await service.correct(manager, BRANCH, ID, body(row, { qty: 2, kind: "lost", note: "Missing" }));
    expect(tx.heldAdjustment.update).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
    expect(result.needsFreshApproval).toBe(false);
  });

  it("does not treat a legacy payload without a kind as changed", async () => {
    const payload = { productId: "product-1", batchId: "batch-1", qty: 2, reason: "Count off", movementType: "adjustment_out",
      fromQuarantine: false };
    const row = heldRow({ kind: "correction", note: "Count off", payload });
    const { service, tx } = setup(row);
    await service.correct(manager, BRANCH, ID, body(row, { qty: 2, fromQuarantine: false }));
    expect(tx.heldAdjustment.update).not.toHaveBeenCalled();
  });

  it("changes kind and from-quarantine in the payload", async () => {
    const row = heldRow();
    const { service, tx } = setup(row);
    await service.correct(manager, BRANCH, ID, body(row, { kind: "damaged", fromQuarantine: true }));
    expect(tx.heldAdjustment.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ kind: "damaged",
        payload: expect.objectContaining({ kind: "damaged", fromQuarantine: true }) }),
    }));
  });

  it("requires a reason when corrected to a correction", async () => {
    const payload = { productId: "product-1", batchId: "batch-1", qty: 2, kind: "lost", movementType: "adjustment_out" };
    const row = heldRow({ note: null, payload });
    const { service, tx } = setup(row);
    await expect(service.correct(manager, BRANCH, ID, body(row, { kind: "correction" })))
      .rejects.toThrow(new BadRequestException("Say what the correction is for"));
    await service.correct(manager, BRANCH, ID, body(row, { kind: "correction", note: "Count was 3 short" }));
    expect(tx.heldAdjustment.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ note: "Count was 3 short",
        payload: expect.objectContaining({ kind: "correction", reason: "Count was 3 short" }) }),
    }));
  });

  it("treats a note edit on a correction as its reason, which needs fresh approval", async () => {
    const payload = { productId: "product-1", batchId: "batch-1", qty: 2, kind: "correction", reason: "Count off",
      movementType: "adjustment_out" };
    const row = heldRow({ kind: "correction", note: "Count off", payload, status: "approved", executionApprovalId: "approval-1" });
    const { service, tx } = setup(row);
    const result = await service.correct(manager, BRANCH, ID, body(row, { note: "Counted 3 short on shelf 4" }));
    expect(result.needsFreshApproval).toBe(true);
    expect(tx.heldAdjustment.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ note: "Counted 3 short on shelf 4",
        payload: expect.objectContaining({ reason: "Counted 3 short on shelf 4" }) }),
    }));
    await expect(setup(row).service.correct(manager, BRANCH, ID, body(row, { note: "  " })))
      .rejects.toThrow(new BadRequestException("Say what the correction is for"));
  });

  it("refuses a correction pinned to a preview that has since changed", async () => {
    const row = heldRow();
    const { service, tx } = setup(row);
    await expect(service.correct(manager, BRANCH, ID, { ...body(row, { qty: 1 }), expectedDigest: "0".repeat(64) }))
      .rejects.toBeInstanceOf(ConflictException);
    await expect(service.correct(manager, BRANCH, ID, { ...body(row, { qty: 1 }), expectedVersion: 2 }))
      .rejects.toBeInstanceOf(ConflictException);
    expect(tx.heldAdjustment.update).not.toHaveBeenCalled();
  });

  it("refuses decided write-offs, people who can't write off, and correcting your own without self-approval", async () => {
    for (const status of ["accepted", "rejected"]) {
      const row = heldRow({ status });
      await expect(setup(row).service.correct(manager, BRANCH, ID, body(row, { qty: 1 })))
        .rejects.toBeInstanceOf(ConflictException);
    }
    const row = heldRow();
    await expect(setup(row, { canWriteOff: false }).service.correct(manager, BRANCH, ID, body(row, { qty: 1 })))
      .rejects.toBeInstanceOf(ForbiddenException);
    const own = heldRow({ requestedBy: manager.userId });
    await expect(setup(own).service.correct(manager, BRANCH, ID, body(own, { qty: 1 })))
      .rejects.toBeInstanceOf(ForbiddenException);
    const { service, tx, notifications } = setup(own, { canSelfApprove: true });
    await service.correct(manager, BRANCH, ID, body(own, { qty: 1 }));
    expect(tx.heldAdjustment.update).toHaveBeenCalled();
    expect(notifications.notifyUser).not.toHaveBeenCalled();
  });
});
