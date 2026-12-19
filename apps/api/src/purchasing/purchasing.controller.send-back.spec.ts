import { NotificationCategory } from "@prisma/client";
import { PurchasingController } from "./purchasing.controller";

describe("PurchasingController send back (phone Phase 2)", () => {
  function setup(createdBy: string) {
    const purchasing = {
      sendBackPurchaseOrder: jest
        .fn()
        .mockResolvedValue({ id: "po-1", poNumber: "PO-0031", createdBy, status: "draft" }),
      resubmitPurchaseOrder: jest.fn().mockResolvedValue({ id: "po-1" }),
    };
    const access = { resolve: jest.fn().mockResolvedValue({ userId: "u2" }) };
    const notifications = { notifyUser: jest.fn() };
    const controller = new PurchasingController(
      purchasing as never,
      access as never,
      {} as never,
      notifications as never,
      {} as never,
    );
    return { controller, purchasing, notifications };
  }
  const user = { userId: "u2", tenantId: "t1" } as never;

  it("tells the raiser it came back, without the question itself", async () => {
    const { controller, purchasing, notifications } = setup("u1");
    await controller.sendBack(user, "b1", "po-1", {
      question: "Why 200 and not 100?",
      expectedUpdatedAt: "2026-12-12T08:00:00.000Z",
    });
    expect(purchasing.sendBackPurchaseOrder).toHaveBeenCalledWith(
      "t1",
      "b1",
      { userId: "u2" },
      "po-1",
      { question: "Why 200 and not 100?", expectedUpdatedAt: "2026-12-12T08:00:00.000Z" },
    );
    expect(notifications.notifyUser).toHaveBeenCalledWith(
      "t1",
      "u1",
      NotificationCategory.purchasing,
      expect.objectContaining({
        title: "Order sent back · PO-0031",
        entityType: "purchase_order",
        entityId: "po-1",
      }),
      { branchId: "b1" },
    );
    const sent = JSON.stringify(notifications.notifyUser.mock.calls[0]);
    expect(sent).not.toContain("Why 200");
  });

  it("tells nobody when the raiser sent it back themselves", async () => {
    const { controller, notifications } = setup("u2");
    await controller.sendBack(user, "b1", "po-1", { question: "Check the price" });
    expect(notifications.notifyUser).not.toHaveBeenCalled();
  });

  it("passes the answer on when resubmitting", async () => {
    const { controller, purchasing } = setup("u1");
    await controller.resubmit(user, "b1", "po-1", { answer: "Two weeks of stock" });
    expect(purchasing.resubmitPurchaseOrder).toHaveBeenCalledWith("t1", "b1", "u2", "po-1", {
      answer: "Two weeks of stock",
    });
  });
});
