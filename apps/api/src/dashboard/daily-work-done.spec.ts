import { DAILY_WORK_DONE_EVENTS, visibleDoneEvents } from "./daily-work-done";
import { DailyWorkService } from "./daily-work.service";

const user = { tenantId: "tenant", userId: "user", branchRoles: [] } as never;

function setup(permissions: string[], events: unknown[] = [], todos: unknown[] = []) {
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
    workTodo: {
      findMany: jest.fn().mockResolvedValue(todos),
      count: jest.fn().mockResolvedValue(todos.length),
    },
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

  it("adds finished to-dos and routine runs, newest first, to someone's own", async () => {
    const early = new Date(Date.now() - 60_000);
    const late = new Date();
    const { prisma, service } = setup(
      ["products.view"],
      [],
      [
        {
          id: "t2",
          title: "Fridge log",
          routineId: "r1",
          doneAt: late,
          doer: { fullName: "Kamala" },
        },
        {
          id: "t1",
          title: "Call Hemas",
          routineId: null,
          doneAt: early,
          doer: { fullName: "Kamala" },
        },
      ],
    );
    const result = await service.doneToday(user, "branch");
    expect(result.count).toBe(2);
    expect(result.items.map((row) => [row.title, row.eventName])).toEqual([
      ["Fridge log", "work_routine.run_done"],
      ["Call Hemas", "work_todo.done"],
    ]);
    // Not a manager: only what they finished or added.
    const where = prisma.workTodo.findMany.mock.calls[0][0].where;
    expect(where.OR).toEqual([{ doneBy: "user" }, { createdBy: "user" }]);
    expect(prisma.auditEvent.findMany).not.toHaveBeenCalled();
  });
});
