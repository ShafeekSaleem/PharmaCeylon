import { NotFoundException } from "@nestjs/common";
import { DesktopPosRollout, NotificationCategory, Prisma, RoleName } from "@prisma/client";
import { SALES_RECOVERY_DAILY_WORK_KINDS, type DailyWorkItem } from "@pharmaceylon/shared";
import { stubDailyWorkItem } from "../dashboard/daily-work-test-item";
import {
  SALES_RECOVERY_NOTIFICATION_CAP,
  branchScope,
  escalationEventKey,
  escalationTask,
  sameAlert,
} from "./notifications.service";
import { NotificationsService } from "./notifications.service";

describe("NotificationsService", () => {
  function setup() {
    const prisma = {
      notification: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn(),
        count: jest.fn().mockResolvedValue(0),
        update: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        upsert: jest.fn(),
        createMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      notificationPreference: {
        upsert: jest.fn().mockResolvedValue({
          tenantId: "tenant-1",
          userId: "user-1",
          inventoryEnabled: true,
          expiryEnabled: true,
          purchasingEnabled: true,
          transfersEnabled: true,
          stocktakesEnabled: true,
          salesEnabled: true,
          complianceEnabled: true,
          systemEnabled: true,
        }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      userBranchRole: { findMany: jest.fn().mockResolvedValue([]) },
      // Everyone asked about has an active membership unless a test says otherwise.
      tenantMembership: {
        findMany: jest.fn(({ where }: { where: { userId: { in: string[] } } }) =>
          Promise.resolve(where.userId.in.map((userId) => ({ userId }))),
        ),
      },
      branch: {
        findFirst: jest.fn().mockResolvedValue({
          name: "Colombo 03",
          desktopPosRollout: DesktopPosRollout.not_live,
          desktopPosLiveAt: null,
          posFallbackStartedAt: null,
          posFallbackEndsAt: null,
        }),
      },
      tenantSettings: { findUnique: jest.fn().mockResolvedValue(null) },
      role: { findMany: jest.fn().mockResolvedValue([]) },
      terminalEnrollment: { findMany: jest.fn().mockResolvedValue([]) },
      offlineTerminalNomination: { findUnique: jest.fn().mockResolvedValue(null) },
      offlineSupportRecord: { count: jest.fn().mockResolvedValue(0) },
      offlineStockSnapshot: { findFirst: jest.fn().mockResolvedValue(null) },
      notificationRefresh: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      $queryRaw: jest.fn().mockResolvedValue([]),
      // The refresh claim: 1 = this request may rebuild the condition alerts now.
      $executeRaw: jest.fn().mockResolvedValue(1),
      $transaction: jest.fn((operations: unknown[]) => Promise.all(operations)),
    };
    const permissions = {
      resolveGrantedKeys: jest.fn().mockResolvedValue(new Set()),
    };
    const work = {
      get: jest.fn().mockResolvedValue({ items: [], counterLive: false }),
    };
    const service = new NotificationsService(
      prisma as never,
      permissions as never,
      work as never,
    );
    const user = {
      userId: "user-1",
      tenantId: "tenant-1",
      email: "person@example.com",
      fullName: "Person",
      authMethod: "cookie" as const,
      branchRoles: [
        { branchId: "branch-1", role: RoleName.cashier, roleId: "role-1" },
      ],
    };
    return { prisma, permissions, service, user, work };
  }

  it("lists only the authenticated user's tenant-owned notifications", async () => {
    const { prisma, service, user } = setup();

    await service.list(user, undefined, { status: "unread", take: 10 });

    expect(prisma.notification.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: "tenant-1",
          recipientUserId: "user-1",
          archivedAt: null,
          resolvedAt: null,
          readAt: null,
        }),
        take: 10,
      }),
    );
  });

  it("leaves snoozed ones out of the list, counts them, and says what each one offers (N1)", async () => {
    const { prisma, service, user } = setup();
    prisma.notification.findMany.mockResolvedValue([
      { id: "n-1", actionHref: "/inventory", actionLabel: "Open stock", metadata: null, requiresAction: false, resolvedAt: null, entityId: null, branchId: "branch-1" },
    ]);

    const result = await service.list(user, undefined, { status: "all" });

    const where = prisma.notification.findMany.mock.calls[0]?.[0].where;
    expect(where.AND).toEqual([
      { OR: [{ snoozedUntil: null }, { snoozedUntil: { lte: expect.any(Date) } }] },
    ]);
    expect(result.items[0]!.actions).toEqual([{ type: "open", label: "Open stock", href: "/inventory" }]);
    expect(result).toHaveProperty("snoozed");
    expect(result).toHaveProperty("archived");
  });

  it("lists the snoozed and the dismissed in tabs of their own", async () => {
    const { prisma, service, user } = setup();

    await service.list(user, undefined, { status: "snoozed" });
    await service.list(user, undefined, { status: "archived" });

    const [snoozed, archived] = prisma.notification.findMany.mock.calls.map((call) => call[0].where);
    expect(snoozed).toMatchObject({ archivedAt: null, snoozedUntil: { gt: expect.any(Date) } });
    expect(snoozed).not.toHaveProperty("resolvedAt");
    expect(archived).toMatchObject({ archivedAt: { not: null }, resolvedAt: null });
  });

  it("scopes notification mutations by tenant and recipient", async () => {
    const { prisma, service } = setup();
    prisma.notification.findFirst.mockResolvedValue({
      id: "notice-1",
      readAt: null,
    });
    prisma.notification.update.mockResolvedValue({ id: "notice-1" });

    await service.markRead("tenant-1", "user-1", "notice-1");

    expect(prisma.notification.update).toHaveBeenCalledWith({
      where: {
        id: "notice-1",
        tenantId: "tenant-1",
        recipientUserId: "user-1",
      },
      data: { readAt: expect.any(Date) },
    });
  });

  it("does not reveal another user's notification", async () => {
    const { prisma, service } = setup();
    prisma.notification.findFirst.mockResolvedValue(null);

    await expect(
      service.archive("tenant-1", "user-1", "notice-2"),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.notification.update).not.toHaveBeenCalled();
  });

  describe("notifyByPermission", () => {
    it("notifies an owner regardless of the required permission and excludes the actor", async () => {
      const { prisma, permissions, service } = setup();
      prisma.userBranchRole.findMany.mockResolvedValue([
        { userId: "owner-1", branchId: "branch-1", role: RoleName.owner, roleId: null },
      ]);
      permissions.resolveGrantedKeys.mockResolvedValue(new Set());

      await service.notifyByPermission(
        "tenant-1",
        "users.view",
        NotificationCategory.compliance,
        { title: "New staff member" },
        "actor-1",
      );

      expect(prisma.userBranchRole.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ tenantId: "tenant-1", userId: { not: "actor-1" } }),
        }),
      );
      expect(prisma.notification.createMany).toHaveBeenCalledWith({
        data: [
          expect.objectContaining({
            tenantId: "tenant-1",
            recipientUserId: "owner-1",
            category: NotificationCategory.compliance,
            title: "New staff member",
          }),
        ],
        skipDuplicates: true,
      });
    });

    it("only notifies non-owners who actually hold the required permission", async () => {
      const { prisma, permissions, service } = setup();
      prisma.userBranchRole.findMany.mockResolvedValue([
        { userId: "manager-1", branchId: "branch-1", role: RoleName.manager, roleId: "role-1" },
        { userId: "cashier-1", branchId: "branch-1", role: RoleName.cashier, roleId: "role-2" },
      ]);
      permissions.resolveGrantedKeys.mockImplementation(
        async (entries: Array<{ role: RoleName }>) =>
          entries[0]?.role === RoleName.manager ? new Set(["users.view"]) : new Set(),
      );

      await service.notifyByPermission(
        "tenant-1",
        "users.view",
        NotificationCategory.compliance,
        { title: "Role changed" },
      );

      expect(prisma.notification.createMany).toHaveBeenCalledWith({
        data: [expect.objectContaining({ recipientUserId: "manager-1" })],
        skipDuplicates: true,
      });
    });

    it("skips a recipient who has turned the category off in their preferences", async () => {
      const { prisma, service } = setup();
      prisma.userBranchRole.findMany.mockResolvedValue([
        { userId: "owner-1", branchId: "branch-1", role: RoleName.owner, roleId: null },
      ]);
      prisma.notificationPreference.findMany.mockResolvedValue([
        { userId: "owner-1", complianceEnabled: false, systemEnabled: true },
      ]);

      await service.notifyByPermission(
        "tenant-1",
        "users.view",
        NotificationCategory.compliance,
        { title: "New staff member" },
      );

      expect(prisma.notification.createMany).not.toHaveBeenCalled();
    });

    it("is a no-op when no one holds the required permission", async () => {
      const { prisma, service } = setup();
      prisma.userBranchRole.findMany.mockResolvedValue([]);

      await service.notifyByPermission(
        "tenant-1",
        "tenant.management",
        NotificationCategory.system,
        { title: "Branch updated" },
      );

      expect(prisma.notification.createMany).not.toHaveBeenCalled();
    });

    it("honours every category's switch, not only staff and settings (N1 #391)", async () => {
      const { prisma, service } = setup();
      prisma.userBranchRole.findMany.mockResolvedValue([
        { userId: "owner-1", branchId: "branch-1", role: RoleName.owner, roleId: null },
        { userId: "owner-2", branchId: "branch-1", role: RoleName.owner, roleId: null },
      ]);
      prisma.notificationPreference.findMany.mockResolvedValue([{ userId: "owner-1" }]);

      await service.notifyByPermission(
        "tenant-1",
        "purchasing.approve",
        NotificationCategory.purchasing,
        { title: "Approve a delivery on PO-1" },
      );

      expect(prisma.notificationPreference.findMany).toHaveBeenCalledWith({
        where: {
          tenantId: "tenant-1",
          userId: { in: ["owner-1", "owner-2"] },
          purchasingEnabled: false,
        },
        select: { userId: true },
      });
      expect(prisma.notification.createMany).toHaveBeenCalledWith({
        data: [expect.objectContaining({ recipientUserId: "owner-2" })],
        skipDuplicates: true,
      });
    });

    it("lands a named event once: a stable key, and duplicates skipped", async () => {
      const { prisma, service } = setup();
      prisma.userBranchRole.findMany.mockResolvedValue([
        { userId: "owner-1", branchId: "branch-1", role: RoleName.owner, roleId: null },
      ]);

      await service.notifyByPermission(
        "tenant-1",
        "transfers.manage",
        NotificationCategory.transfers,
        { title: "Kandy asked for 5 × Panadol", eventKey: "stock_request:r-1:requested" },
      );

      expect(prisma.notification.createMany).toHaveBeenCalledWith({
        data: [expect.objectContaining({ dedupeKey: "event:stock_request:r-1:requested" })],
        skipDuplicates: true,
      });
    });
  });

  describe("notifyUser", () => {
    it("skips the person when they turned the category off", async () => {
      const { prisma, service } = setup();
      prisma.notificationPreference.findMany.mockResolvedValue([{ userId: "user-2" }]);

      await service.notifyUser("tenant-1", "user-2", NotificationCategory.inventory, {
        title: "Write-off approved",
      });

      expect(prisma.notificationPreference.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ inventoryEnabled: false }),
        }),
      );
      expect(prisma.notification.createMany).not.toHaveBeenCalled();
    });

    it("gives an unnamed event its own key each time", async () => {
      const { prisma, service } = setup();

      await service.notifyUser("tenant-1", "user-2", NotificationCategory.inventory, { title: "A" });
      await service.notifyUser("tenant-1", "user-2", NotificationCategory.inventory, { title: "A" });

      const keys = prisma.notification.createMany.mock.calls.map(
        (call) => (call[0] as { data: Array<{ dedupeKey: string }> }).data[0]!.dedupeKey,
      );
      expect(keys[0]).not.toEqual(keys[1]);
      expect(keys[0]).not.toMatch(/^event:/);
    });
  });

  describe("condition alert refresh", () => {
    it("answers the unread count from stored rows, without a scan (N1 PR 2)", async () => {
      const { prisma, service, user, work } = setup();

      await service.unreadCount(user, "branch-1");

      expect(prisma.$executeRaw).not.toHaveBeenCalled();
      expect(work.get).not.toHaveBeenCalled();
      expect(prisma.notification.count).toHaveBeenCalledTimes(1);
    });

    it("leaves task notices out of the unread count and the list when the phone asks", async () => {
      const { prisma, service, user } = setup();
      prisma.$executeRaw.mockResolvedValue(0);

      await service.unreadCount(user, "branch-1", { tasks: "exclude" });
      await service.list(user, "branch-1", { tasks: "exclude" });
      await service.unreadCount(user, "branch-1");

      const wheres = prisma.notification.count.mock.calls.map(
        (call) => (call[0] as { where: Record<string, unknown> }).where,
      );
      const findWhere = (
        prisma.notification.findMany.mock.calls[0]![0] as { where: Record<string, unknown> }
      ).where;
      const hidden = {
        NOT: [
          { dedupeKey: { contains: ":work:" } },
          { dedupeKey: { contains: ":work-assigned:" } },
        ],
      };
      expect(wheres[0]).toMatchObject(hidden);
      expect(findWhere).toMatchObject(hidden);
      expect(wheres[wheres.length - 1]).not.toHaveProperty("NOT");
    });

    it("skips the scan when another request refreshed this person and branch moments ago", async () => {
      const { prisma, service, user, work } = setup();
      prisma.$executeRaw.mockResolvedValue(0);

      await service.list(user, "branch-1", {});

      expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
      expect(work.get).not.toHaveBeenCalled();
      expect(prisma.notification.upsert).not.toHaveBeenCalled();
    });

    it("lets the next look refresh at once after the person changes their settings", async () => {
      const { prisma, service } = setup();

      await service.updatePreferences("tenant-1", "user-1", { inventoryEnabled: false });

      expect(prisma.notificationRefresh.deleteMany).toHaveBeenCalledWith({
        where: { tenantId: "tenant-1", userId: "user-1" },
      });
    });

    it("saves the phone's quiet hours and branch choice, and null puts every branch back", async () => {
      const { prisma, service } = setup();

      await service.updatePreferences("tenant-1", "user-1", {
        pushQuietFrom: "22:00",
        pushQuietTo: "07:00",
        pushBranchIds: ["b-1", "b-1", "b-2"],
      });
      expect(prisma.notificationPreference.upsert.mock.calls[0][0].update).toEqual({
        pushQuietFrom: "22:00",
        pushQuietTo: "07:00",
        pushBranchIds: ["b-1", "b-2"],
      });

      await service.updatePreferences("tenant-1", "user-1", { pushBranchIds: null });
      expect(prisma.notificationPreference.upsert.mock.calls[1][0].update).toEqual({
        pushBranchIds: Prisma.DbNull,
      });
    });

    it("resolves a dismissed condition alert when its condition clears, so it can come back", async () => {
      const { prisma, service, user } = setup();
      prisma.notification.findMany.mockResolvedValue([
        { id: "n-9", dedupeKey: "operational:branch-1:inventory:low-stock", resolvedAt: null },
      ]);

      await service.list(user, "branch-1", {});

      const existingQuery = prisma.notification.findMany.mock.calls[0]?.[0] as {
        where: Record<string, unknown>;
      };
      expect(existingQuery.where).not.toHaveProperty("archivedAt");
      expect(prisma.notification.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ id: "n-9" }),
          data: { resolvedAt: expect.any(Date) },
        }),
      );
    });
  });

  describe("counter work and counter alerts (W9)", () => {
    const waiting: DailyWorkItem = stubDailyWorkItem({
      id: "adjustment:held-1",
      kind: "held_adjustment.post",
      where: "counter",
      category: "inventory",
      title: "Post approved write-off",
      detail: "Amoxicillin · 3 units · damaged",
      reference: "B-12",
      status: "approved",
      href: "/inventory?heldAdjustment=held-1",
      action: "View details",
      createdAt: "2026-10-28T08:00:00.000Z",
      priority: 1,
      priorityAuto: 1,
    });

    const legacyItems = () => [
      waiting,
      { ...waiting, id: "adjustment:held-2", where: "web" as const },
      {
        ...waiting,
        id: "return:r-1",
        kind: "goods_return.approve" as const,
        category: "returns" as const,
        approval: true,
        blocked: true,
      },
    ];

    it("deep-links approved documents waiting at a live branch's counter, read through daily work", async () => {
      const { prisma, service, user, work } = setup();
      work.get.mockImplementation((_u, _b, _q, opts) =>
        Promise.resolve({
          counterLive: true,
          items:
            opts?.kinds?.some((kind: string) =>
              (SALES_RECOVERY_DAILY_WORK_KINDS as readonly string[]).includes(kind),
            )
              ? []
              : legacyItems().filter((item) => opts?.kinds?.includes(item.kind)),
        }),
      );

      await service.list(user, "branch-1", {});

      expect(work.get).toHaveBeenCalledWith(
        user,
        "branch-1",
        { filter: "all", page: 1 },
        expect.objectContaining({
          pageSize: 25,
          kinds: expect.arrayContaining(["held_adjustment.post", "transfer.receive", "stocktake.post"]),
        }),
      );
      expect(work.get).toHaveBeenCalledWith(
        user,
        "branch-1",
        { filter: "approvals", page: 1 },
        expect.objectContaining({
          pageSize: 25,
          kinds: expect.arrayContaining(["purchase_order.approve", "goods_return.approve", "transfer.approve"]),
        }),
      );
      for (const kind of SALES_RECOVERY_DAILY_WORK_KINDS) {
        expect(work.get).toHaveBeenCalledWith(
          user,
          "branch-1",
          { filter: "all", page: 1 },
          expect.objectContaining({
            pageSize: SALES_RECOVERY_NOTIFICATION_CAP,
            kinds: [kind],
          }),
        );
      }
      expect(prisma.notification.upsert).toHaveBeenCalledTimes(1);
      expect(prisma.notification.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            tenantId: "tenant-1",
            recipientUserId: "user-1",
            branchId: "branch-1",
            dedupeKey: "operational:branch-1:work:adjustment:held-1:held_adjustment.post",
            title: "Approved — waiting at the counter · B-12",
            actionHref: "/inventory?heldAdjustment=held-1",
            category: NotificationCategory.inventory,
            entityType: "held_adjustment",
            entityId: "held-1",
          }),
        }),
      );
    });

    it("notifies supplier returns waiting for an approval the viewer may give", async () => {
      const { prisma, service, user, work } = setup();
      work.get.mockImplementation((_u, _b, _q, opts) =>
        Promise.resolve({
          counterLive: false,
          items: opts?.kinds?.some((kind: string) =>
            (SALES_RECOVERY_DAILY_WORK_KINDS as readonly string[]).includes(kind),
          )
            ? []
            : [
                {
                  ...waiting,
                  id: "return:r-1",
                  kind: "goods_return.approve",
                  where: "web",
                  category: "returns",
                  title: "Review supplier return",
                  reference: "RET-1",
                  href: "/returns?return=r-1",
                  action: "Review return",
                  approval: true,
                },
              ],
        }),
      );
      await service.list(user, "branch-1", {});
      expect(prisma.notification.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            title: "Review supplier return RET-1",
            actionHref: "/returns?return=r-1",
            category: NotificationCategory.purchasing,
          }),
        }),
      );
    });

    it("notifies sales recovery tasks from daily work without treating them as counter work", async () => {
      const { prisma, service, user, work } = setup();
      const recovery = {
        ...waiting,
        id: "incident:rec-1",
        kind: "sale_incident.review",
        where: "web",
        category: "counter",
        title: "Review incident note",
        reference: "rec-1",
        href: "/sales?view=incident-notes&recordId=rec-1",
        action: "Open in Sales",
        approval: false,
      };
      work.get.mockImplementation((_u, _b, _q, opts) =>
        Promise.resolve({
          counterLive: true,
          items: opts?.kinds?.includes("sale_incident.review") ? [recovery] : [], // per-kind recovery scan
        }),
      );
      await service.list(user, "branch-1", {});
      expect(prisma.notification.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            dedupeKey: "operational:branch-1:work:incident:rec-1:sale_incident.review",
            actionHref: "/sales?view=incident-notes&recordId=rec-1",
            category: NotificationCategory.sales,
            title: "Review incident note rec-1",
          }),
        }),
      );
    });

    it("reopens an operational work notification when the task returns after resolving", async () => {
      const { prisma, service, user, work } = setup();
      const recovery = {
        ...waiting,
        id: "collected_money:p-1",
        kind: "collected_money.review",
        where: "web",
        category: "counter",
        title: "Resolve collected card money",
        reference: "RRN-1",
        href: "/sales?view=unresolved-money&paymentId=p-1",
        action: "Open in Sales",
        approval: false,
      };
      let recoveryPass = 0;
      work.get.mockImplementation((_u, _b, _q, opts) => {
        if (!opts?.kinds?.includes("collected_money.review")) {
          return Promise.resolve({ counterLive: true, items: [] });
        }
        recoveryPass += 1;
        return Promise.resolve({
          counterLive: true,
          items: recoveryPass === 2 ? [] : [recovery],
        });
      });
      prisma.notification.findMany.mockResolvedValue([
        {
          id: "n-1",
          dedupeKey:
            "operational:branch-1:work:collected_money:p-1:collected_money.review",
          resolvedAt: null,
        },
      ]);
      prisma.notification.upsert.mockResolvedValue({ id: "n-1" });

      await service.list(user, "branch-1", {});
      await service.updatePreferences("tenant-1", "user-1", {});
      prisma.notification.findMany.mockResolvedValue([
        {
          id: "n-1",
          dedupeKey:
            "operational:branch-1:work:collected_money:p-1:collected_money.review",
          resolvedAt: new Date("2026-11-27T00:00:00.000Z"),
        },
      ]);
      await service.list(user, "branch-1", {});
      await service.updatePreferences("tenant-1", "user-1", {});
      await service.list(user, "branch-1", {});

      const lastUpsert = prisma.notification.upsert.mock.calls.at(-1)?.[0] as {
        update: { resolvedAt: Date | null };
      };
      expect(lastUpsert.update.resolvedAt).toBeNull();
    });

    it("notifies actionable refund approvals and excludes self-blocked ones", async () => {
      const { prisma, service, user, work } = setup();
      const refund = { ...waiting, id: "refund:rr-1", kind: "sale_refund.approve", where: "web", category: "counter", title: "Approve prepared refund", reference: "RFR-1", href: "/sales?view=pending-approvals&request=rr-1", action: "Review refund", approval: true };
      work.get.mockImplementation((_u, _b, _q, opts) =>
        Promise.resolve({
          counterLive: true,
          items: opts?.kinds?.some((kind: string) =>
            (SALES_RECOVERY_DAILY_WORK_KINDS as readonly string[]).includes(kind),
          )
            ? []
            : [refund, { ...refund, id: "refund:rr-2", blocked: true }],
        }),
      );
      await service.list(user, "branch-1", {});
      expect(prisma.notification.upsert).toHaveBeenCalledTimes(1);
      expect(prisma.notification.upsert).toHaveBeenCalledWith(expect.objectContaining({ create: expect.objectContaining({
        title: "Approve prepared refund RFR-1", actionHref: "/sales?view=pending-approvals&request=rr-1", category: NotificationCategory.sales,
      }) }));
    });

    it("sends a counter alert to the roles chosen in the tenant's counter alert settings", async () => {
      const { prisma, service } = setup();
      prisma.tenantSettings.findUnique.mockResolvedValue({
        counterAlertPolicy: {
          schemaVersion: 1,
          rules: [{ type: "fallback_changed", enabled: true, recipientRoleKeys: ["shift-lead"] }],
        },
      });
      prisma.userBranchRole.findMany.mockResolvedValue([
        { userId: "lead-1", branchId: "branch-1", role: RoleName.custom, roleRef: { key: "shift-lead" } },
        { userId: "lead-2", branchId: "branch-2", role: RoleName.custom, roleRef: { key: "shift-lead" } },
        { userId: "manager-1", branchId: "branch-1", role: RoleName.manager, roleRef: { key: "manager" } },
      ]);

      const sent = await service.notifyCounterAlert(
        "tenant-1",
        "branch-1",
        "fallback_changed",
        { title: "Web POS fallback is on", actionHref: "/settings/branches" },
        "actor-1",
      );

      expect(sent).toBe(1);
      expect(prisma.userBranchRole.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { tenantId: "tenant-1", userId: { not: "actor-1" } },
        }),
      );
      expect(prisma.notification.createMany).toHaveBeenCalledWith({
        data: [
          expect.objectContaining({
            tenantId: "tenant-1",
            recipientUserId: "lead-1",
            branchId: "branch-1",
            category: NotificationCategory.system,
            actionHref: "/settings/branches",
            entityType: "counter_alert.fallback_changed",
          }),
        ],
        skipDuplicates: true,
      });
    });

    it("warns the alert's recipients that a running fallback is about to end", async () => {
      const { prisma, service, user } = setup();
      const manager = {
        ...user,
        branchRoles: [{ branchId: "branch-1", role: RoleName.manager, roleId: "role-m" }],
      };
      prisma.role.findMany.mockResolvedValue([{ id: "role-m", key: "manager" }]);
      prisma.branch.findFirst.mockResolvedValue({
        name: "Colombo 03",
        desktopPosRollout: DesktopPosRollout.live,
        desktopPosLiveAt: new Date(Date.now() - 86_400_000),
        posFallbackStartedAt: new Date(Date.now() - 3_600_000),
        posFallbackEndsAt: new Date(Date.now() + 30 * 60_000),
      });

      await service.list(manager, "branch-1", {});

      expect(prisma.notification.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            category: NotificationCategory.system,
            entityType: "counter_alert.fallback_changed",
            actionHref: "/settings/branches",
          }),
        }),
      );
    });

    it("raises counter telemetry alerts for their recipients from what the server holds", async () => {
      const { prisma, service, user } = setup();
      const manager = {
        ...user,
        branchRoles: [{ branchId: "branch-1", role: RoleName.manager, roleId: "role-m" }],
      };
      prisma.role.findMany.mockResolvedValue([{ id: "role-m", key: "manager" }]);
      prisma.terminalEnrollment.findMany.mockResolvedValue([
        {
          id: "enr-1",
          terminal: { label: "PC-1", counter: { label: "Front counter" } },
          checkIn: { lastSeenAt: new Date(Date.now() - 3_600_000) },
          sessions: [{ id: "session-1" }],
        },
      ]);
      prisma.offlineSupportRecord.count.mockResolvedValue(2);

      await service.list(manager, "branch-1", {});

      expect(prisma.terminalEnrollment.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ tenantId: "tenant-1", branchId: "branch-1" }),
        }),
      );
      const created = prisma.notification.upsert.mock.calls.map(
        ([args]: [{ create: { entityType: string; dedupeKey: string } }]) => args.create,
      );
      expect(created).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            entityType: "counter_alert.counter_offline",
            dedupeKey: "operational:branch-1:counter-alert:offline:enr-1",
          }),
          expect.objectContaining({ entityType: "counter_alert.incident_note" }),
        ]),
      );
    });

    it("reads no counter telemetry for someone who receives none of its alerts", async () => {
      const { prisma, service, user } = setup();

      await service.list(user, "branch-1", {});

      expect(prisma.terminalEnrollment.findMany).not.toHaveBeenCalled();
    });
  });

  describe("N1 review", () => {
    const alert = {
      dedupeKey: "operational:branch-1:inventory:low-stock",
      branchId: "branch-1",
      category: NotificationCategory.inventory,
      severity: "critical" as const,
      title: "3 products are low on stock",
      message: "1 selling product is out of stock. A, B, C.",
      actionLabel: "Review stock",
      actionHref: "/inventory?view=low",
      entityType: "inventory_alert",
      entityId: undefined,
      requiresAction: true,
      metadata: { affectedCount: 3, outCount: 1, sellingOutCount: 1 },
    };
    const stored = (overrides: Record<string, unknown> = {}) => ({
      id: "n-1",
      dedupeKey: alert.dedupeKey,
      resolvedAt: null,
      branchId: "branch-1",
      category: NotificationCategory.inventory,
      severity: "warning",
      title: alert.title,
      message: alert.message,
      actionLabel: alert.actionLabel,
      actionHref: alert.actionHref,
      entityType: alert.entityType,
      entityId: null,
      requiresAction: true,
      metadata: { outCount: 1, affectedCount: 3, sellingOutCount: 1 },
      ...overrides,
    });
    const refreshWith = async (existing: unknown[]) => {
      const ctx = setup();
      ctx.prisma.notification.findMany.mockResolvedValue(existing);
      jest
        .spyOn(ctx.service as never, "collectOperationalNotifications" as never)
        .mockResolvedValue([alert] as never);
      await ctx.service.refreshOperationalNotifications(ctx.user, "branch-1");
      return ctx;
    };

    it("emails an alert again when it turns critical: fresh critical time, email state cleared", async () => {
      const { prisma } = await refreshWith([stored()]);
      const update = prisma.notification.upsert.mock.calls[0]![0].update;
      expect(update.criticalSince).toEqual(expect.any(Date));
      expect(update).toMatchObject({ emailStatus: null, emailedAt: null, emailAttempts: 0 });
    });

    it("emails an alert again when it comes back after clearing", async () => {
      const { prisma } = await refreshWith([
        stored({ severity: "critical", resolvedAt: new Date("2026-12-01T00:00:00Z") }),
      ]);
      const update = prisma.notification.upsert.mock.calls[0]![0].update;
      expect(update).toMatchObject({ readAt: null, archivedAt: null, emailStatus: null, resolvedAt: null });
    });

    it("writes nothing when the alert hasn't changed", async () => {
      const { prisma } = await refreshWith([stored({ severity: "critical" })]);
      expect(prisma.notification.upsert).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it("compares alerts field by field, metadata in any key order", () => {
      const base = stored({ severity: "critical" }) as never;
      expect(sameAlert(base, { ...(base as object), metadata: { sellingOutCount: 1, affectedCount: 3, outCount: 1 } } as never)).toBe(true);
      expect(sameAlert(base, { ...(base as object), title: "4 products are low on stock" } as never)).toBe(false);
    });

    it("reads the task and stage back from an escalation notice's key", () => {
      const key = `event:${escalationEventKey("purchase_order.approve", "purchase_order:p-1", 1700)}`;
      expect(escalationTask(key)).toEqual({ kind: "purchase_order.approve", itemId: "purchase_order:p-1" });
      expect(escalationTask("event:held_adjustment:x:requested")).toBeNull();
    });

    it("with no branch chosen, shows only the branches the person still works at", () => {
      expect(branchScope("b-1")).toEqual({ OR: [{ branchId: "b-1" }, { branchId: null }] });
      expect(branchScope(undefined, ["b-1", "b-2", "b-1"])).toEqual({
        OR: [{ branchId: null }, { branchId: { in: ["b-1", "b-2"] } }],
      });
    });

    it("leaves out deactivated members when delivering an event", async () => {
      const { prisma, service } = setup();
      prisma.tenantMembership.findMany.mockResolvedValue([{ userId: "kept" }]);
      await expect(
        service.notifyUser("tenant-1", "gone", NotificationCategory.system, { title: "x" }),
      ).resolves.toBeUndefined();
      expect(prisma.notification.createMany).not.toHaveBeenCalled();
    });
  });
});
