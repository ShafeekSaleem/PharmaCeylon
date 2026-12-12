import { randomUUID } from "node:crypto";
import { DesktopPosRollout, RoleName } from "@prisma/client";
import { addDays, businessToday } from "../../src/common/business-date.util";
import { AuditService } from "../../src/audit/audit.service";
import { DailyWorkAssignmentService } from "../../src/dashboard/daily-work-assignment.service";
import { DailyWorkService } from "../../src/dashboard/daily-work.service";
import { NotificationInboxService } from "../../src/notifications/notification-inbox.service";
import { NotificationRetentionService } from "../../src/notifications/notification-retention.service";
import { NotificationScanService } from "../../src/notifications/notification-scan.service";
import { TenantTransactionContext } from "../../src/prisma/tenant-transaction-context.service";
import { escalationEventKey, NotificationsService } from "../../src/notifications/notifications.service";
import { AccessService } from "../../src/security/access.service";
import type { RequestUser } from "../../src/security/interfaces/authenticated-request.interface";
import { PermissionsService } from "../../src/security/permissions.service";
import { createPrisma, createTenant, type TenantFixture } from "./fixtures";

/**
 * W9 #71 / W11 #145: notifications read the same Daily work model as the dashboard, so they
 * follow its eligibility (self-approval blocks), stages (one notice per task stage, retired when
 * the stage changes) and placement (no second notice for counter work).
 */
describe("Notifications follow Daily work", () => {
  const prisma = createPrisma();
  afterAll(async () => prisma.$disconnect());

  const permissions = new PermissionsService(prisma as never, { get: () => 0 } as never);
  const work = new DailyWorkService(prisma as never, new AccessService(prisma as never, permissions));
  const notifications = () => new NotificationsService(prisma as never, permissions, work);
  /** The real service skips a re-scan within 20 seconds for the same person and branch
   *  (N1 #391: counted in notification_refresh); a test read stands for one after that. */
  const forgetRefresh = (fx: TenantFixture) =>
    prisma.notificationRefresh.deleteMany({ where: { tenantId: fx.tenantId } });

  const manager = (fx: TenantFixture): RequestUser => ({
    userId: fx.managerId,
    tenantId: fx.tenantId,
    email: "notify@it.test",
    fullName: "Manager",
    authMethod: "cookie",
    branchRoles: [{ branchId: fx.mainBranchId, role: RoleName.manager, roleId: null as never }],
  });

  async function setup(label: string, opts: { live?: boolean } = {}) {
    const fx = await createTenant(prisma, label);
    await prisma.userBranchRole.create({
      data: { tenantId: fx.tenantId, branchId: fx.mainBranchId, userId: fx.managerId, role: RoleName.manager, roleId: null },
    });
    // Nobody may approve their own requests, so the manager's own order is blocked for them.
    await prisma.tenantSettings.upsert({
      where: { tenantId: fx.tenantId },
      create: { tenantId: fx.tenantId, selfApprovalRoleKeys: [] },
      update: { selfApprovalRoleKeys: [] },
    });
    if (opts.live)
      await prisma.branch.update({
        where: { id: fx.mainBranchId, tenantId: fx.tenantId },
        data: { desktopPosRollout: DesktopPosRollout.live, desktopPosLiveAt: new Date() },
      });
    return fx;
  }

  async function open(fx: TenantFixture) {
    await forgetRefresh(fx);
    await notifications().list(manager(fx), fx.mainBranchId, { status: "all", take: 100 });
    return prisma.notification.findMany({
      where: {
        tenantId: fx.tenantId,
        recipientUserId: fx.managerId,
        source: "operational_scan",
        dedupeKey: { contains: ":work:" },
        resolvedAt: null,
      },
      orderBy: { dedupeKey: "asc" },
    });
  }

  const po = (fx: TenantFixture, status: "pending_approval" | "issued", createdBy: string, expectedOn?: Date) =>
    prisma.purchaseOrder.create({
      data: {
        tenantId: fx.tenantId, branchId: fx.mainBranchId, supplierId: fx.supplierId,
        poNumber: `NT-${randomUUID().slice(0, 6)}`, status, createdBy, expectedOn,
      },
    });

  it("notifies a decision the viewer may make and not one blocked by the self-approval rule", async () => {
    const fx = await setup("notify-decisions");
    const theirs = await po(fx, "pending_approval", fx.clerkId);
    await po(fx, "pending_approval", fx.managerId);

    const rows = await open(fx);
    expect(rows.map((r) => r.dedupeKey)).toEqual([
      `operational:${fx.mainBranchId}:work:po:${theirs.id}:purchase_order.approve`,
    ]);
    expect(rows[0]).toMatchObject({ actionHref: `/purchasing?po=${theirs.id}`, requiresAction: true });
  });

  it("notifies an outgoing transfer request to the sending branch", async () => {
    const fx = await setup("notify-new-decisions");
    const transfer = await prisma.transfer.create({
      data: {
        tenantId: fx.tenantId, fromBranchId: fx.mainBranchId, toBranchId: fx.otherBranchId,
        transferNumber: `NT-${randomUUID().slice(0, 6)}`, status: "requested", requestedBy: fx.clerkId,
      },
    });
    const rows = await open(fx);
    expect(rows.map((r) => r.dedupeKey)).toContain(
      `operational:${fx.mainBranchId}:work:transfer:${transfer.id}:transfer.approve`,
    );
  });

  it("retires the decision notice when the task moves to its next stage", async () => {
    const fx = await setup("notify-stage");
    const order = await po(fx, "pending_approval", fx.clerkId);
    expect((await open(fx)).map((r) => r.dedupeKey)).toEqual([
      `operational:${fx.mainBranchId}:work:po:${order.id}:purchase_order.approve`,
    ]);
    await prisma.purchaseOrder.update({ where: { id: order.id }, data: { status: "issued" } });
    // Issued, not overdue: nothing to tell anyone yet.
    expect(await open(fx)).toEqual([]);
  });

  it("notifies receiving only once an order is overdue", async () => {
    const fx = await setup("notify-overdue");
    await po(fx, "issued", fx.clerkId, addDays(businessToday("Asia/Colombo"), 3));
    const late = await po(fx, "issued", fx.clerkId, addDays(businessToday("Asia/Colombo"), -1));
    expect((await open(fx)).map((r) => r.dedupeKey)).toEqual([
      `operational:${fx.mainBranchId}:work:po:${late.id}:purchase_order.receive`,
    ]);
  });

  it("raises one notice for an incoming transfer, at the web and at a live branch", async () => {
    for (const live of [false, true]) {
      const fx = await setup(`notify-transfer-in-${live}`, { live });
      const transfer = await prisma.transfer.create({
        data: {
          tenantId: fx.tenantId, fromBranchId: fx.otherBranchId, toBranchId: fx.mainBranchId,
          transferNumber: `NT-${randomUUID().slice(0, 6)}`, status: "in_transit", requestedBy: fx.clerkId,
        },
      });
      await notifications().list(manager(fx), fx.mainBranchId, { status: "all", take: 100 });
      const all = await prisma.notification.findMany({
        where: { tenantId: fx.tenantId, recipientUserId: fx.managerId, entityId: transfer.id, resolvedAt: null },
      });
      expect(all).toHaveLength(1);
      expect(all[0].dedupeKey).toBe(`operational:${fx.mainBranchId}:work:transfer:${transfer.id}:transfer.receive`);
      expect(all[0].title.startsWith("Approved — waiting at the counter")).toBe(live);
    }
  });

  describe("N1 #391 delivery fixes", () => {
    it("rebuilds a person's condition alerts at most once per 20 seconds, across service instances", async () => {
      const fx = await setup("n1-refresh-claim");
      await notifications().list(manager(fx), fx.mainBranchId, { status: "all", take: 10 });
      const first = await prisma.notificationRefresh.findFirstOrThrow({
        where: { tenantId: fx.tenantId, userId: fx.managerId, branchId: fx.mainBranchId },
      });

      // Another API server answering the next poll: the shared row says it is too soon.
      await notifications().list(manager(fx), fx.mainBranchId, { status: "all", take: 10 });
      const second = await prisma.notificationRefresh.findFirstOrThrow({
        where: { tenantId: fx.tenantId, userId: fx.managerId, branchId: fx.mainBranchId },
      });
      expect(second.refreshedAt).toEqual(first.refreshedAt);

      // Old enough: the next poll claims it again.
      await prisma.notificationRefresh.update({
        where: { userId_branchId: { userId: fx.managerId, branchId: fx.mainBranchId } },
        data: { refreshedAt: new Date(Date.now() - 60_000) },
      });
      await notifications().list(manager(fx), fx.mainBranchId, { status: "all", take: 10 });
      const third = await prisma.notificationRefresh.findFirstOrThrow({
        where: { tenantId: fx.tenantId, userId: fx.managerId, branchId: fx.mainBranchId },
      });
      expect(third.refreshedAt.getTime()).toBeGreaterThan(first.refreshedAt.getTime());
    });

    it("brings a dismissed condition alert back when its condition clears and returns", async () => {
      const fx = await setup("n1-dismissed-returns");
      const key = `operational:${fx.mainBranchId}:inventory:low-stock`;
      const dismissed = await prisma.notification.create({
        data: {
          tenantId: fx.tenantId,
          recipientUserId: fx.managerId,
          branchId: fx.mainBranchId,
          category: "inventory",
          title: "Low stock",
          dedupeKey: key,
          source: "operational_scan",
          readAt: new Date(),
          archivedAt: new Date(),
        },
      });

      // The condition is gone (no products here): the dismissed alert resolves.
      await open(fx);
      const resolved = await prisma.notification.findUniqueOrThrow({ where: { id: dismissed.id } });
      expect(resolved.resolvedAt).not.toBeNull();
      expect(resolved.archivedAt).not.toBeNull();
    });

    it("skips an event alert for someone who turned its category off", async () => {
      const fx = await setup("n1-preferences");
      await prisma.notificationPreference.create({
        data: { tenantId: fx.tenantId, userId: fx.managerId, purchasingEnabled: false },
      });

      await notifications().notifyUser(fx.tenantId, fx.managerId, "purchasing", { title: "Delivery approved" });
      await notifications().notifyUser(fx.tenantId, fx.managerId, "transfers", {
        title: "Kandy is sending Panadol",
        eventKey: `stock_request:${fx.mainBranchId}:sending`,
      });
      await notifications().notifyUser(fx.tenantId, fx.managerId, "transfers", {
        title: "Kandy is sending Panadol",
        eventKey: `stock_request:${fx.mainBranchId}:sending`,
      });

      const rows = await prisma.notification.findMany({
        where: { tenantId: fx.tenantId, recipientUserId: fx.managerId, source: "domain_event" },
      });
      expect(rows.map((row) => row.title)).toEqual(["Kandy is sending Panadol"]);
    });
  });

  describe("N1 #391 background scan", () => {
    const scanner = () =>
      new NotificationScanService(prisma as never, notifications(), { get: () => undefined } as never);

    it("builds a decision alert for someone who never opened the list", async () => {
      const fx = await setup("n1-scan-builds");
      const order = await po(fx, "pending_approval", fx.clerkId);

      expect(await scanner().scan({ tenantId: fx.tenantId })).toBeGreaterThan(0);

      const rows = await prisma.notification.findMany({
        where: { tenantId: fx.tenantId, recipientUserId: fx.managerId, source: "operational_scan", resolvedAt: null },
      });
      expect(rows.map((r) => r.dedupeKey)).toContain(
        `operational:${fx.mainBranchId}:work:po:${order.id}:purchase_order.approve`,
      );
    });

    it("leaves out people who are switched off and branches that are closed", async () => {
      const fx = await setup("n1-scan-inactive");
      await prisma.appUser.update({ where: { id: fx.managerId }, data: { isActive: false } });

      const targets = await scanner().targets({ tenantId: fx.tenantId });

      expect(targets.map((t) => t.user.userId)).not.toContain(fx.managerId);
      await prisma.branch.update({ where: { id: fx.otherBranchId, tenantId: fx.tenantId }, data: { isActive: false } });
      const after = await scanner().targets({ tenantId: fx.tenantId });
      expect(after.flatMap((t) => t.branchIds)).not.toContain(fx.otherBranchId);
    });
  });

  describe("N1 #391 snooze, restore and actions", () => {
    const inbox = () =>
      new NotificationInboxService(
        prisma as never,
        notifications(),
        new DailyWorkAssignmentService(
          prisma as never,
          new AccessService(prisma as never, permissions),
          work,
          new AuditService(prisma as never),
        ),
      );
    const listed = async (fx: TenantFixture, status: "all" | "snoozed" | "archived") => {
      await forgetRefresh(fx);
      return notifications().list(manager(fx), fx.mainBranchId, { status, take: 100 });
    };

    it("snoozing a decision snoozes its task: gone from the list and the count, shown under Snoozed", async () => {
      const fx = await setup("n1-snooze-task");
      const order = await po(fx, "pending_approval", fx.clerkId);
      const [row] = await open(fx);
      expect(row).toBeDefined();

      const before = await listed(fx, "all");
      expect(before.items.find((item) => item.id === row!.id)?.actions.map((a) => a.type)).toEqual([
        "approve",
        "reject",
        // N1 review: a manager of the branch may hand the task to someone.
        "assign",
        "open",
      ]);

      await inbox().snooze(manager(fx), row!.id, { preset: "tomorrow" });

      const snoozeRow = await prisma.dailyWorkSnooze.findFirst({
        where: { tenantId: fx.tenantId, userId: fx.managerId, itemId: `po:${order.id}` },
      });
      expect(snoozeRow).not.toBeNull();
      const after = await listed(fx, "all");
      expect(after.items.map((item) => item.id)).not.toContain(row!.id);
      expect((await listed(fx, "snoozed")).items.map((item) => item.id)).toContain(row!.id);
      expect((await notifications().unreadCount(manager(fx), fx.mainBranchId)).unread).toBe(after.unread);

      await inbox().unsnooze(manager(fx), row!.id);
      expect(await prisma.dailyWorkSnooze.count({ where: { tenantId: fx.tenantId, userId: fx.managerId } })).toBe(0);
      const back = await listed(fx, "all");
      const again = back.items.find((item) => item.id === row!.id);
      expect(again).toMatchObject({ readAt: null, snoozedUntil: null, resolvedAt: null });
    });

    it("dismiss, find it under Archived, restore it", async () => {
      const fx = await setup("n1-restore");
      const notice = await prisma.notification.create({
        data: {
          tenantId: fx.tenantId,
          recipientUserId: fx.managerId,
          branchId: fx.mainBranchId,
          category: "purchasing",
          title: "Delivery approved",
          dedupeKey: `event:test:${randomUUID()}`,
        },
      });

      await notifications().archive(fx.tenantId, fx.managerId, notice.id);
      expect((await listed(fx, "archived")).items.map((item) => item.id)).toEqual([notice.id]);

      const result = await inbox().bulk(manager(fx), { ids: [notice.id], action: "restore" });
      expect(result).toEqual({ done: [notice.id], failed: [] });
      expect((await listed(fx, "all")).items.map((item) => item.id)).toContain(notice.id);
    });
  });

  describe("N1 review", () => {
    const scanner = (tenantTx?: TenantTransactionContext) =>
      new NotificationScanService(
        prisma as never,
        notifications(),
        { get: () => undefined } as never,
        tenantTx,
      );

    it("scans each pharmacy inside its own tenant transaction", async () => {
      const fx = await setup("n1r-tenant-tx");
      const order = await po(fx, "pending_approval", fx.clerkId);
      await scanner(new TenantTransactionContext(prisma as never)).scan({ tenantId: fx.tenantId });
      const rows = await prisma.notification.findMany({
        where: { tenantId: fx.tenantId, recipientUserId: fx.managerId, resolvedAt: null },
      });
      expect(rows.map((r) => r.dedupeKey)).toContain(
        `operational:${fx.mainBranchId}:work:po:${order.id}:purchase_order.approve`,
      );
    });

    it("skips people whose membership was deactivated, though their branch roles stay", async () => {
      const fx = await setup("n1r-deactivated");
      await prisma.tenantMembership.updateMany({
        where: { tenantId: fx.tenantId, userId: fx.managerId },
        data: { isActive: false },
      });
      const targets = await scanner().targets({ tenantId: fx.tenantId });
      expect(targets.map((t) => t.user.userId)).not.toContain(fx.managerId);
    });

    it("builds an approver's decision notice at once when a request is raised (no second notice)", async () => {
      const fx = await setup("n1r-approvers");
      const order = await po(fx, "pending_approval", fx.clerkId);
      const refreshed = await notifications().refreshApprovers(
        fx.tenantId,
        "purchasing.approve",
        fx.mainBranchId,
        fx.clerkId,
      );
      expect(refreshed).toBeGreaterThan(0);
      const rows = await prisma.notification.findMany({
        where: { tenantId: fx.tenantId, recipientUserId: fx.managerId, entityId: order.id, resolvedAt: null },
      });
      expect(rows.map((r) => r.source)).toEqual(["operational_scan"]);
    });

    it("closes notices at a branch the person no longer works at, and keeps them out of All branches", async () => {
      const fx = await setup("n1r-lost-branch");
      const stale = await prisma.notification.create({
        data: {
          tenantId: fx.tenantId,
          recipientUserId: fx.managerId,
          branchId: fx.otherBranchId,
          category: "sales",
          title: "Refund RF-1 waiting",
          dedupeKey: `t:${randomUUID()}`,
          requiresAction: true,
        },
      });
      const listed = await notifications().list(manager(fx), undefined, { status: "all", take: 100 });
      expect(listed.items.map((item) => item.id)).not.toContain(stale.id);

      await scanner().scan({ tenantId: fx.tenantId });
      expect((await prisma.notification.findUniqueOrThrow({ where: { id: stale.id } })).resolvedAt).not.toBeNull();
    });

    it("closes an escalation notice once its task is done", async () => {
      const fx = await setup("n1r-escalation");
      const notice = await prisma.notification.create({
        data: {
          tenantId: fx.tenantId,
          recipientUserId: fx.managerId,
          branchId: fx.mainBranchId,
          category: "purchasing",
          title: "Escalated: Approve purchase order PO-1",
          dedupeKey: `event:${escalationEventKey("purchase_order.approve", `po:${randomUUID()}`)}`,
          requiresAction: true,
        },
      });
      await open(fx);
      expect((await prisma.notification.findUniqueOrThrow({ where: { id: notice.id } })).resolvedAt).not.toBeNull();
    });

    it("keeps a dismissed alert whose condition still holds through the clean-up", async () => {
      const fx = await setup("n1r-retention");
      const old = new Date(Date.now() - 120 * 24 * 60 * 60_000);
      const live = await prisma.notification.create({
        data: {
          tenantId: fx.tenantId,
          recipientUserId: fx.managerId,
          branchId: fx.mainBranchId,
          category: "inventory",
          title: "Low stock",
          dedupeKey: `operational:${fx.mainBranchId}:inventory:low-stock`,
          source: "operational_scan",
          readAt: old,
          archivedAt: old,
        },
      });
      const unreadInfo = await prisma.notification.create({
        data: {
          tenantId: fx.tenantId,
          recipientUserId: fx.managerId,
          category: "system",
          title: "Settings were updated",
          dedupeKey: `t:${randomUUID()}`,
          createdAt: new Date(Date.now() - 200 * 24 * 60 * 60_000),
        },
      });
      await new NotificationRetentionService(prisma as never).sweep();
      expect(await prisma.notification.findUnique({ where: { id: live.id } })).not.toBeNull();
      expect(await prisma.notification.findUnique({ where: { id: unreadInfo.id } })).toBeNull();
    });
  });
});
