import { randomUUID } from "node:crypto";
import { RoleName } from "@prisma/client";
import { ManagementApprovalsService } from "../../src/security/management-approvals.service";
import type { RequestUser } from "../../src/security/interfaces/authenticated-request.interface";
import { ReturnsService } from "../../src/returns/returns.service";
import { TransfersService } from "../../src/transfers/transfers.service";
import { access, audit, counter, offlineJournal, onHand, prisma, saleAck, stock, sync, sales, type Counter } from "./offline-counter.kit";

/**
 * P6 #52: a batch an open offline stock case holds is paused for sale, and also for the other ways
 * out of the shelf: a transfer or a supplier return would move units the case's count is still
 * working out. The guard is `BATCH_STOCK_REVIEW`, the code checkout already uses.
 */
const approvals = new ManagementApprovalsService(access, audit);
const transfers = new TransfersService(prisma as never, audit, stock, access, approvals);
const returns = new ReturnsService(prisma as never, audit, stock, access, approvals);

const branch = (c: Counter) => c.fx.mainBranchId;
const asOwner = (c: Counter) => ({ ...c.owner, branchRoles: [{ branchId: branch(c), role: RoleName.owner, roleId: null }] }) as RequestUser;

afterAll(async () => {
  await prisma.$disconnect();
});

const review = { response: { code: "BATCH_STOCK_REVIEW" } };

async function requested(c: Counter, batchId: string, qty: number) {
  const actor = await prisma.$transaction((t) => access.resolveLive(c.owner, branch(c), t));
  const created = await transfers.create(asOwner(c), branch(c), actor, {
    toBranchId: c.fx.otherBranchId, items: [{ productId: c.fx.productId, batchId, qty }],
  } as never);
  return created!.id as string;
}
const approve = async (c: Counter, id: string) => {
  const reviewBody = (await transfers.getOne(c.fx.tenantId, branch(c), id))!.approvalReview!;
  return transfers.approve(asOwner(c), branch(c), id, { approvalId: randomUUID(), ...reviewBody });
};

/** The 10/7/5 contract case: an online sale of 7, then an offline sale of 5 that can't post. */
async function blockedBatch(c: Counter) {
  await sales.checkout(c.fx.tenantId, branch(c), c.owner.userId, [],
    { items: [{ productId: c.fx.productId, batchId: c.batches.partition, qty: 7, unitPrice: "15.50" }] } as never, undefined);
  const j = offlineJournal(c);
  const cashierIn = j.signIn(c.cashier.userId, randomUUID());
  const response = await sync(c, { staffSignIns: [cashierIn], commands: [j.open(cashierIn, 0), j.sale(cashierIn, [[c.batches.partition, 5]])] });
  const ack = saleAck(response.payload.acknowledgements[1]!);
  expect(ack.reconciliationCaseId).toBeTruthy();
  return ack;
}

describe("transfers and supplier returns around an offline stock case (P6 #52)", () => {
  it("refuses to request, ship or complete from a blocked batch, and moves nothing", async () => {
    const c = await counter({ partition: 10, other: 20 });
    const toShip = await requested(c, c.batches.partition, 1);
    const shipApproval = (await approve(c, toShip))!.executionApprovalId as string;
    const goodsReturn = await prisma.goodsReturn.create({
      data: {
        tenantId: c.fx.tenantId, branchId: branch(c), returnNumber: `RET-${randomUUID().slice(0, 6)}`, type: "supplier",
        status: "in_review", supplierId: c.fx.supplierId, reason: "Damaged", requestedBy: c.manager.userId,
        items: { create: [{ tenantId: c.fx.tenantId, productId: c.fx.productId, batchId: c.batches.partition, qty: 1, unitPrice: "10.00" }] },
      },
    });
    const returnReview = (await returns.getOne(c.fx.tenantId, branch(c), goodsReturn.id)).approvalReview!;
    const returnApproval = (await returns.approve(asOwner(c), branch(c), goodsReturn.id, { approvalId: randomUUID(), ...returnReview }))
      .executionApprovalId!;

    await blockedBatch(c);
    const before = await onHand(c.batches.partition);

    // An owner's own request is approved and reserved as it is created; both refuse on the block.
    await expect(requested(c, c.batches.partition, 1)).rejects.toMatchObject(review);
    expect(await prisma.transfer.count({ where: { tenantId: c.fx.tenantId } })).toBe(1);
    await expect(transfers.ship(asOwner(c), branch(c), toShip, { approvalId: shipApproval })).rejects.toMatchObject(review);
    await expect(returns.complete(asOwner(c), branch(c), goodsReturn.id, { approvalId: returnApproval })).rejects.toMatchObject(review);

    expect(await onHand(c.batches.partition)).toBe(before);
    expect(await prisma.stockLedger.count({ where: { tenantId: c.fx.tenantId, referenceId: { in: [toShip, goodsReturn.id] } } })).toBe(0);
    expect(await prisma.transfer.findUniqueOrThrow({ where: { id: toShip } })).toMatchObject({ status: "approved" });
  });

  it("leaves other batches of the same product free to transfer", async () => {
    const c = await counter({ partition: 10, other: 20 });
    await blockedBatch(c);
    const id = await requested(c, c.batches.other, 2);
    const approved = await approve(c, id);
    await transfers.ship(asOwner(c), branch(c), id, { approvalId: approved!.executionApprovalId as string });
    expect(await onHand(c.batches.other)).toBe(18);
  });
});
