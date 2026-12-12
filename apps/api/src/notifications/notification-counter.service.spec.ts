import { NotificationCategory, RoleName } from "@prisma/client";
import { counterSafeWhere, counterTarget, NotificationCounterService } from "./notification-counter.service";

describe("NotificationCounterService (N1 #391 PR 5)", () => {
  const user = {
    userId: "user-1",
    tenantId: "tenant-1",
    email: "a@example.com",
    fullName: "A",
    authMethod: "bearer" as const,
    branchRoles: [{ branchId: "b-1", role: RoleName.cashier, roleId: null }],
    counter: { workSessionId: "ws-1", branchId: "b-1" },
  };

  function setup(rows: unknown[] = [], allowed: string[] = []) {
    const prisma = {
      notification: {
        findMany: jest.fn(async (args: { select?: unknown; where?: any }) =>
          args.select ? allowed.map((id) => ({ id })) : rows,
        ),
        count: jest.fn().mockResolvedValue(2),
      },
    };
    const notifications = {
      getPreferences: jest.fn().mockResolvedValue({ desktopBannerEnabled: false }),
      markRead: jest.fn().mockResolvedValue({}),
      archive: jest.fn().mockResolvedValue({}),
    };
    const inbox = { snooze: jest.fn().mockResolvedValue({}) };
    const service = new NotificationCounterService(prisma as never, notifications as never, inbox as never);
    return { prisma, notifications, inbox, service };
  }

  it("shows the counter only its own work, counter alerts and stock conditions at this branch", () => {
    expect(counterSafeWhere("b-1")).toEqual({
      branchId: "b-1",
      OR: [
        { metadata: { path: ["where"], equals: "counter" } },
        { entityType: { startsWith: "counter_alert." } },
        {
          source: "operational_scan",
          category: { in: [NotificationCategory.inventory, NotificationCategory.expiry] },
        },
      ],
    });
  });

  it("opens each notice on the counter's own screen", () => {
    expect(counterTarget({ entityType: "counter_alert.check_in", category: "system", metadata: null })).toBe("counter");
    expect(counterTarget({ entityType: "sale_refund", category: "sales", metadata: { kind: "sale_refund.execute" } })).toBe("work");
    expect(counterTarget({ entityType: null, category: "inventory", metadata: null })).toBe("stock");
  });

  it("lists open, unsnoozed counter notices for the person, with the banner choice and no web links", async () => {
    const created = new Date("2026-12-11T10:00:00Z");
    const { prisma, service } = setup([
      {
        id: "n-1", category: "system", severity: "critical", title: "Counter 2 not heard from",
        message: "m", requiresAction: true, readAt: null, createdAt: created,
        entityType: "counter_alert.check_in", metadata: null, actionHref: "/settings/counters",
      },
    ]);
    const result = await service.list(user, "b-1");
    expect(result).toMatchObject({ unread: 2, bannerEnabled: false });
    expect(result.items).toEqual([
      {
        id: "n-1", category: "system", severity: "critical", title: "Counter 2 not heard from",
        message: "m", requiresAction: true, readAt: null, createdAt: created.toISOString(), target: "counter",
      },
    ]);
    const where = prisma.notification.findMany.mock.calls[0][0].where;
    expect(where.AND[0]).toMatchObject({
      tenantId: "tenant-1", recipientUserId: "user-1", archivedAt: null, resolvedAt: null,
    });
    expect(where.AND[1]).toEqual(counterSafeWhere("b-1"));
  });

  it("applies the counter's actions in order and refuses anything that isn't the counter's", async () => {
    const { notifications, inbox, service } = setup([], ["n-1", "n-2"]);
    const result = await service.sync(user, "b-1", {
      ops: [
        { id: "n-1", action: "read" },
        { id: "n-2", action: "snooze", preset: "1h" },
        { id: "n-3", action: "archive" },
        { id: "n-1", action: "archive" },
      ],
    });
    expect(notifications.markRead).toHaveBeenCalledWith("tenant-1", "user-1", "n-1");
    expect(inbox.snooze).toHaveBeenCalledWith(user, "n-2", { preset: "1h" }, { from: undefined });
    expect(notifications.archive).toHaveBeenCalledTimes(1);
    expect(notifications.archive).toHaveBeenCalledWith("tenant-1", "user-1", "n-1");
    expect(result).toEqual({ done: ["n-1", "n-2", "n-1"], failed: [{ id: "n-3", reason: "not_found" }] });
  });

  it("reports a snooze the task's own rules refuse", async () => {
    const { inbox, service } = setup([], ["n-1"]);
    inbox.snooze.mockRejectedValue({ getResponse: () => ({ code: "cannot_snooze" }) });
    await expect(
      service.sync(user, "b-1", { ops: [{ id: "n-1", action: "snooze", preset: "3d" }] }),
    ).resolves.toEqual({ done: [], failed: [{ id: "n-1", reason: "cannot_snooze" }] });
  });
});
