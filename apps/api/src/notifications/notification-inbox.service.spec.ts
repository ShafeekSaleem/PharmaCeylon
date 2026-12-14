import { BadRequestException, NotFoundException, UnprocessableEntityException } from "@nestjs/common";
import { RoleName } from "@prisma/client";
import { NotificationInboxService } from "./notification-inbox.service";

describe("NotificationInboxService (N1 #391)", () => {
  const user = {
    userId: "user-1",
    tenantId: "tenant-1",
    email: "a@example.com",
    fullName: "A",
    authMethod: "cookie" as const,
    branchRoles: [{ branchId: "b-1", role: RoleName.manager, roleId: null }],
  };
  const alert = {
    id: "n-1",
    tenantId: "tenant-1",
    recipientUserId: "user-1",
    branchId: "b-1",
    dedupeKey: "operational:b-1:inventory:low-stock",
    resolvedAt: null,
    requiresAction: false,
    actionHref: "/inventory",
    actionLabel: "Open",
    entityId: null,
    metadata: null,
  };
  const task = {
    ...alert,
    id: "n-2",
    dedupeKey: "operational:b-1:work:po:po-1:purchase_order.approve",
    metadata: { kind: "purchase_order.approve" },
  };

  function setup(row: unknown = alert) {
    const prisma = {
      notification: {
        findFirst: jest.fn().mockResolvedValue(row),
        update: jest.fn(async ({ data }) => ({ ...(row as object), ...data })),
      },
      branch: { findFirst: jest.fn().mockResolvedValue({ timezone: "Asia/Colombo", operatingHours: null }) },
    };
    const notifications = {
      markRead: jest.fn().mockResolvedValue({}),
      archive: jest.fn().mockResolvedValue({}),
      clearRefreshThrottle: jest.fn().mockResolvedValue(undefined),
    };
    const work = { snooze: jest.fn().mockResolvedValue({}), unsnooze: jest.fn().mockResolvedValue({}) };
    const service = new NotificationInboxService(prisma as never, notifications as never, work as never);
    return { prisma, notifications, work, service };
  }

  it("snoozes an alert, unread when it comes back, scoped to the caller", async () => {
    const { prisma, service, work } = setup();

    await service.snooze(user, "n-1", { preset: "1h" });

    expect(work.snooze).not.toHaveBeenCalled();
    expect(prisma.notification.update).toHaveBeenCalledWith({
      where: { id: "n-1", tenantId: "tenant-1", recipientUserId: "user-1" },
      data: { snoozedUntil: expect.any(Date), readAt: null },
    });
  });

  it("snoozes a task notification's Daily work task, under the task's rules", async () => {
    const { service, work } = setup(task);

    await service.snooze(user, "n-2", { preset: "tomorrow" });
    expect(work.snooze).toHaveBeenCalledWith(user, "b-1", "po:po-1", { until: expect.any(String) });

    work.snooze.mockRejectedValue(new UnprocessableEntityException({ code: "cannot_snooze", reason: "overdue" }));
    await expect(service.snooze(user, "n-2", { preset: "1h" })).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it("refuses more than 3 days, or a time already past", async () => {
    const { service } = setup();
    const inFourDays = new Date(Date.now() + 4 * 24 * 60 * 60_000).toISOString();

    await expect(service.snooze(user, "n-1", { until: inFourDays })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.snooze(user, "n-1", { until: "2020-01-01T00:00:00Z" })).rejects.toBeInstanceOf(BadRequestException);
  });

  it("does not reveal someone else's notification", async () => {
    const { prisma, service } = setup(null);

    await expect(service.restore(user, "n-9")).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.notification.update).not.toHaveBeenCalled();
  });

  it("unsnoozes a task notification's task and rebuilds the list on the next look", async () => {
    const { notifications, prisma, service, work } = setup(task);

    await service.unsnooze(user, "n-2");

    expect(work.unsnooze).toHaveBeenCalledWith(user, "b-1", "po:po-1");
    expect(notifications.clearRefreshThrottle).toHaveBeenCalledWith("tenant-1", "user-1");
    expect(prisma.notification.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { snoozedUntil: null } }),
    );
  });

  it("restores a dismissed one and marks one unread", async () => {
    const { prisma, service } = setup();

    await service.restore(user, "n-1");
    await service.markUnread(user, "n-1");

    expect(prisma.notification.update.mock.calls.map(([call]) => call.data)).toEqual([
      { archivedAt: null },
      { readAt: null },
    ]);
  });

  it("does a bulk action one by one and reports the ones it couldn't", async () => {
    const { notifications, service } = setup();
    notifications.archive.mockResolvedValueOnce({}).mockRejectedValueOnce(new NotFoundException("Notification not found"));

    const result = await service.bulk(user, {
      ids: ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"],
      action: "archive",
    });

    expect(result).toEqual({
      done: ["11111111-1111-4111-8111-111111111111"],
      failed: [{ id: "22222222-2222-4222-8222-222222222222", reason: "Notification not found" }],
    });
  });

  it("asks how long before a bulk snooze", async () => {
    const { service } = setup();

    await expect(service.bulk(user, { ids: ["11111111-1111-4111-8111-111111111111"], action: "snooze" })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  describe("one (M2 #398 Phase 3)", () => {
    it("reads one of the caller's own notices, at a branch they still work at, with its actions", async () => {
      const { prisma, service } = setup(alert);
      await expect(service.one(user, "n-1")).resolves.toMatchObject({ id: "n-1", actions: expect.any(Array) });
      expect(prisma.notification.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: "n-1",
            tenantId: "tenant-1",
            recipientUserId: "user-1",
            OR: [{ branchId: null }, { branchId: { in: ["b-1"] } }],
          },
        }),
      );
    });

    it("is not found for anyone else's notice", async () => {
      const { service } = setup(null);
      await expect(service.one(user, "n-9")).rejects.toBeInstanceOf(NotFoundException);
    });
  });
});
