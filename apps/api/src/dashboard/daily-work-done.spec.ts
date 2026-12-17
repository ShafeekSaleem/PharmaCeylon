import { DAILY_WORK_DONE_EVENTS, visibleDoneEvents } from "./daily-work-done";
import { DailyWorkService } from "./daily-work.service";

const user = { tenantId: "tenant", userId: "user", branchRoles: [] } as never;

function setup(permissions: string[], events: unknown[] = []) {
  const prisma = {
    branch: {
      findFirst: jest.fn().mockResolvedValue({ timezone: "Asia/Colombo" }),
    },
    auditEvent: {
      findMany: jest.fn().mockResolvedValue(events),
      count: jest.fn().mockResolvedValue(events.length),
    },
    purchaseOrder: {
      findMany: jest.fn().mockResolvedValue([{ id: "po-1", poNumber: "PO-0042" }]),
    },
    transfer: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const access = {
    resolve: jest.fn().mockResolvedValue({ has: (key: string) => permissions.includes(key) }),
  };
  const service = new DailyWorkService(prisma as never, access as never);
  return { prisma, service };
}

describe("Done today", () => {
  it("lists only events whose task the viewer could see", () => {
    const names = visibleDoneEvents((key) => key === "transfers.view");
    expect(names.length).toBeGreaterThan(0);
    for (const name of names)
      expect(DAILY_WORK_DONE_EVENTS[name]!.permission).toBe("transfers.view");
  });

  it("reads the branch's events since the start of its day, with the document number", async () => {
    const at = new Date();
    const { prisma, service } = setup(
      ["purchasing.view"],
      [
        {
          id: "e1",
          eventName: "purchase_order.approved",
          entityName: "purchase_order",
          entityId: "po-1",
          createdAt: at,
          actor: { fullName: "Nimal Perera" },
        },
      ],
    );
    const result = await service.doneToday(user, "branch");
    expect(result.count).toBe(1);
    expect(result.items).toEqual([
      {
        id: "e1",
        eventName: "purchase_order.approved",
        title: "Approved purchase order",
        reference: "PO-0042",
        actorName: "Nimal Perera",
        at: at.toISOString(),
      },
    ]);
    const where = prisma.auditEvent.findMany.mock.calls[0][0].where;
    expect(where.branchId).toBe("branch");
    expect(where.eventName.in).toContain("purchase_order.approved");
    expect(where.eventName.in).not.toContain("transfer.approved");
    expect(where.createdAt.gte.getTime()).toBeLessThanOrEqual(at.getTime());
    expect(prisma.transfer.findMany).not.toHaveBeenCalled();
  });

  it("asks nothing when the viewer can see no kind of task", async () => {
    const { prisma, service } = setup([]);
    const result = await service.doneToday(user, "branch");
    expect(result).toMatchObject({ items: [], count: 0 });
    expect(prisma.auditEvent.findMany).not.toHaveBeenCalled();
  });
});
