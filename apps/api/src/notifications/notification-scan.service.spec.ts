import { RoleName } from "@prisma/client";
import {
  DEFAULT_SCAN_INTERVAL_MS,
  NotificationScanService,
} from "./notification-scan.service";

describe("NotificationScanService (N1 #391)", () => {
  const person = (tenantId: string, id: string) => ({
    id,
    email: `${id}@example.com`,
    fullName: id,
  });

  function setup(
    rows: unknown[],
    env: Record<string, string | undefined> = {},
    inactive: string[] = [],
  ) {
    const prisma = {
      userBranchRole: { findMany: jest.fn().mockResolvedValue(rows) },
      // Active members: everyone except ids in `inactive`.
      tenantMembership: {
        findMany: jest.fn(({ where }: { where: { userId: { in: string[] } } }) =>
          Promise.resolve(
            where.userId.in.filter((userId) => !inactive.includes(userId)).map((userId) => ({ userId })),
          ),
        ),
      },
    };
    const notifications = {
      refreshOperationalNotifications: jest.fn().mockResolvedValue(undefined),
      retireOutsideBranches: jest.fn().mockResolvedValue(0),
    };
    const config = { get: (key: string) => env[key] };
    const service = new NotificationScanService(
      prisma as never,
      notifications as never,
      config as never,
    );
    return { prisma, notifications, service };
  }

  it("refreshes every person at every branch they hold a role at, in their own pharmacy", async () => {
    const { notifications, prisma, service } = setup([
      { tenantId: "t-1", branchId: "b-1", role: RoleName.owner, roleId: "r-o", user: person("t-1", "owner") },
      { tenantId: "t-1", branchId: "b-2", role: RoleName.owner, roleId: "r-o", user: person("t-1", "owner") },
      { tenantId: "t-1", branchId: "b-1", role: RoleName.cashier, roleId: "r-c", user: person("t-1", "cashier") },
      { tenantId: "t-2", branchId: "b-9", role: RoleName.manager, roleId: "r-m", user: person("t-2", "owner") },
    ]);

    await expect(service.scan()).resolves.toBe(4);

    expect(prisma.userBranchRole.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { user: { isActive: true }, branch: { isActive: true } },
      }),
    );
    const calls = notifications.refreshOperationalNotifications.mock.calls.map(
      ([user, branchId]: [{ userId: string; tenantId: string; branchRoles: unknown[] }, string]) =>
        `${user.tenantId}/${user.userId}@${branchId}:${user.branchRoles.length}`,
    );
    expect(calls.sort()).toEqual(["t-1/cashier@b-1:1", "t-1/owner@b-1:2", "t-1/owner@b-2:2", "t-2/owner@b-9:1"]);
  });

  it("skips people whose membership was deactivated (their branch roles stay)", async () => {
    const { notifications, service } = setup(
      [
        { tenantId: "t-1", branchId: "b-1", role: RoleName.manager, roleId: null, user: person("t-1", "kept") },
        { tenantId: "t-1", branchId: "b-1", role: RoleName.manager, roleId: null, user: person("t-1", "gone") },
      ],
      {},
      ["gone"],
    );

    await expect(service.scan()).resolves.toBe(1);
    expect(notifications.refreshOperationalNotifications.mock.calls.map(([user]) => user.userId)).toEqual(["kept"]);
  });

  it("closes a person's notices at branches they no longer work at, and shares branch facts", async () => {
    const { notifications, service } = setup([
      { tenantId: "t-1", branchId: "b-1", role: RoleName.manager, roleId: null, user: person("t-1", "a") },
      { tenantId: "t-1", branchId: "b-1", role: RoleName.manager, roleId: null, user: person("t-1", "b") },
    ]);

    await service.scan();

    expect(notifications.retireOutsideBranches).toHaveBeenCalledWith("t-1", "a", ["b-1"]);
    const facts = notifications.refreshOperationalNotifications.mock.calls.map(([, , opts]) => opts.facts);
    expect(facts[0]).toBeInstanceOf(Map);
    expect(facts[0]).toBe(facts[1]);
  });

  it("keeps going when one person's refresh fails", async () => {
    const { notifications, service } = setup([
      { tenantId: "t-1", branchId: "b-1", role: RoleName.manager, roleId: null, user: person("t-1", "a") },
      { tenantId: "t-1", branchId: "b-1", role: RoleName.manager, roleId: null, user: person("t-1", "b") },
    ]);
    notifications.refreshOperationalNotifications.mockRejectedValueOnce(new Error("boom"));

    await expect(service.scan()).resolves.toBe(2);
    expect(notifications.refreshOperationalNotifications).toHaveBeenCalledTimes(2);
  });

  it("never throws when the people query fails", async () => {
    const { prisma, service } = setup([]);
    prisma.userBranchRole.findMany.mockRejectedValue(new Error("down"));

    await expect(service.scan()).resolves.toBe(0);
  });

  it("runs every 2 minutes by default, can be changed or switched off, and is off under Jest", () => {
    const prior = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = "production";
      expect(setup([]).service.intervalMs()).toBe(DEFAULT_SCAN_INTERVAL_MS);
      expect(setup([], { NOTIFICATION_SCAN_INTERVAL_MS: "30000" }).service.intervalMs()).toBe(30_000);
      expect(setup([], { NOTIFICATION_SCAN_INTERVAL_MS: "0" }).service.intervalMs()).toBe(0);
      process.env.NODE_ENV = "test";
      expect(setup([]).service.intervalMs()).toBe(0);
    } finally {
      process.env.NODE_ENV = prior;
    }
  });
});
