import { randomUUID } from "node:crypto";
import { NotFoundException } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { AdjustmentService } from "../../src/inventory/adjustment.service";
import { ImportStockService } from "../../src/product-import/import-stock.service";
import { HeldDeliveryService } from "../../src/purchasing/held-delivery.service";
import { PreparedReceiptService } from "../../src/purchasing/prepared-receipt.service";
import { PurchasingService } from "../../src/purchasing/purchasing.service";
import { ReturnsService } from "../../src/returns/returns.service";
import { assertBrowserMayPostPhysical } from "../../src/security/browser-counter-cutover";
import type { RequestUser } from "../../src/security/interfaces/authenticated-request.interface";
import { TransfersService } from "../../src/transfers/transfers.service";
import { createPrisma, createTenant, type TenantFixture } from "./fixtures";

/**
 * P6 #52 / P1 #47: the browser routes that post physical stock refuse at a branch live on
 * PharmaCeylon POS (`TERMINAL_REQUIRED`) and still work before go-live and during an owner's
 * fallback. The refusal is the first thing the posting transaction does, so each route is called
 * with a document that doesn't exist: at a live branch the answer is the refusal (not a 404), and
 * the posting core is never reached. Where the web is still the branch's system, the call goes
 * through to the core. The signed counter commands call the `*InTransaction` cores directly and
 * never pass through this check.
 */
const prisma: PrismaClient = createPrisma();
const stub = {} as never;
const REACHED = new Error("posting core reached");

let fx: TenantFixture;
const user = (): RequestUser => ({
  tenantId: fx.tenantId,
  userId: fx.managerId,
  tokenVersion: 0,
  branchRoles: [],
  email: "cutover@it.test",
  fullName: "Cutover actor",
  authMethod: "cookie",
});

const setRollout = (data: Record<string, unknown>) =>
  prisma.branch.update({ where: { id: fx.mainBranchId }, data });
const NOT_LIVE = { desktopPosRollout: "not_live", desktopPosLiveAt: null, posFallbackStartedAt: null, posFallbackEndsAt: null };
const LIVE = { desktopPosRollout: "live", desktopPosLiveAt: new Date(), posFallbackStartedAt: null, posFallbackEndsAt: null };
const FALLBACK = {
  desktopPosRollout: "live",
  desktopPosLiveAt: new Date(Date.now() - 86_400_000),
  posFallbackStartedAt: new Date(Date.now() - 3_600_000),
  posFallbackEndsAt: new Date(Date.now() + 3_600_000),
};

const transfers = new TransfersService(prisma as never, stub, stub, stub, stub);
const returns = new ReturnsService(prisma as never, stub, stub, stub, stub);
const heldDeliveries = new HeldDeliveryService(prisma as never, stub, stub, stub, stub, stub);
const preparedReceipts = new PreparedReceiptService(prisma as never, stub, stub, stub, stub, stub);
const adjustments = new AdjustmentService(prisma as never, stub, stub, stub, stub, stub);
const purchasing = new PurchasingService(prisma as never, stub, stub, stub);
const importStock = new ImportStockService(prisma as never, stub, stub, stub);

/** Each browser route: how to call it with a missing document, and the core it must not reach. */
const routes: { name: string; call: () => Promise<unknown>; core: jest.SpyInstance | null }[] = [];

beforeAll(async () => {
  fx = await createTenant(prisma, "browser-counter-cutover");
  const id = () => randomUUID();
  const spy = (target: object, method: string) =>
    jest.spyOn(target as never, method as never).mockRejectedValue(REACHED as never) as unknown as jest.SpyInstance;
  routes.push(
    {
      name: "POST /transfers/:id/ship",
      core: spy(transfers, "dispatchInTransaction"),
      call: () => transfers.ship(user(), fx.mainBranchId, id(), {}),
    },
    {
      name: "POST /transfers/:id/receive",
      core: spy(transfers, "receiveInTransaction"),
      call: () => transfers.receive(user(), fx.mainBranchId, id(), {}),
    },
    {
      name: "POST /returns/:id/complete",
      core: spy(returns, "completeInTransaction"),
      call: () => returns.complete(user(), fx.mainBranchId, id(), {} as never),
    },
    {
      name: "POST /purchasing/held-deliveries/:id/post",
      core: spy(heldDeliveries, "postInTransaction"),
      call: () => heldDeliveries.post(user(), fx.mainBranchId, id(), {} as never),
    },
    {
      name: "POST /purchasing/prepared-receipts/:id/post",
      core: spy(preparedReceipts, "postInTransaction"),
      call: () => preparedReceipts.post(user(), fx.mainBranchId, id(), {} as never),
    },
    {
      name: "POST /inventory/held-adjustments/:id/post",
      core: spy(adjustments, "postInTransaction"),
      call: () => adjustments.post(user(), fx.mainBranchId, id(), {} as never),
    },
    {
      name: "POST /products/import/:importId/stock/post",
      core: spy(importStock, "postInTransaction"),
      call: () => importStock.post(user(), fx.mainBranchId, id(), {}),
    },
  );
});
afterAll(async () => {
  await setRollout(NOT_LIVE);
  await prisma.$disconnect();
});
beforeEach(() => {
  for (const r of routes) r.core?.mockClear();
});

describe("browser routes that post physical stock", () => {
  it("refuse at a branch live on PharmaCeylon POS, before reaching the posting core", async () => {
    await setRollout(LIVE);
    for (const route of routes) {
      await expect(route.call()).rejects.toMatchObject({ response: { code: "TERMINAL_REQUIRED" } });
      expect(route.core).not.toHaveBeenCalled();
    }
  });

  it.each([
    ["before go-live", NOT_LIVE],
    ["during an owner's fallback", FALLBACK],
  ])("still reach the posting core %s", async (_label, rollout) => {
    await setRollout(rollout);
    for (const route of routes) {
      await expect(route.call()).rejects.toBe(REACHED);
      expect(route.core).toHaveBeenCalledTimes(1);
    }
  });

  it("refuses a fallback that has ended, as a live branch", async () => {
    await setRollout({ ...FALLBACK, posFallbackEndsAt: new Date(Date.now() - 1_000) });
    for (const route of routes) {
      await expect(route.call()).rejects.toMatchObject({ response: { code: "TERMINAL_REQUIRED" } });
    }
  });
});

describe("direct receiving from the browser", () => {
  const dto = () => ({ purchaseOrderId: randomUUID(), lines: [], receivedOn: "2026-01-01" }) as never;
  const receive = () => purchasing.receiveGoods(fx.tenantId, fx.mainBranchId, fx.managerId, stub, dto());

  it("refuses at a live branch, before it looks at the order", async () => {
    await setRollout(LIVE);
    await expect(receive()).rejects.toMatchObject({ response: { code: "TERMINAL_REQUIRED" } });
  });

  it.each([
    ["before go-live", NOT_LIVE],
    ["during an owner's fallback", FALLBACK],
  ])("goes on to find the order %s", async (_label, rollout) => {
    await setRollout(rollout);
    await expect(receive()).rejects.toBeInstanceOf(NotFoundException);
  });

  it("doesn't refuse a delivery composed on the held or prepared post's own transaction", async () => {
    await setRollout(LIVE);
    await expect(
      prisma.$transaction((tx) =>
        purchasing.receiveGoods(fx.tenantId, fx.mainBranchId, fx.managerId, stub, dto(), undefined, { tx }),
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe("the browser's stock undo", () => {
  it("refuses at a live branch without authorizing, and authorizes before go-live and in fallback", async () => {
    const authorize = jest.spyOn(importStock, "authorize").mockResolvedValue(undefined as never);
    const undo = () => prisma.$transaction((tx) => importStock.authorizeBrowserUndo(user(), fx.mainBranchId, tx));
    await setRollout(LIVE);
    await expect(undo()).rejects.toMatchObject({ response: { code: "TERMINAL_REQUIRED" } });
    expect(authorize).not.toHaveBeenCalled();
    for (const rollout of [NOT_LIVE, FALLBACK]) {
      await setRollout(rollout);
      await undo();
    }
    expect(authorize).toHaveBeenCalledTimes(2);
  });
});

describe("assertBrowserMayPostPhysical", () => {
  it("is scoped to the tenant: another tenant's branch is not found", async () => {
    await expect(assertBrowserMayPostPhysical(prisma as never, randomUUID(), fx.mainBranchId)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
