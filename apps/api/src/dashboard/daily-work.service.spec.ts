import { DesktopPosRollout, Prisma } from "@prisma/client";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import type { DailyWorkKind } from "@pharmaceylon/shared";
import { DAILY_WORK_KIND_DEFS } from "./daily-work-kinds";
import { DailyWorkService } from "./daily-work.service";

const tenantId = "00000000-0000-4000-8000-000000000001";
const branchId = "00000000-0000-4000-8000-000000000002";
const user = { userId: "00000000-0000-4000-8000-000000000003", tenantId } as RequestUser;
const HOUR = 3_600_000;

function setup(
  rollout: "not_live" | "live" | "fallback",
  permissions: string[] = [
    "purchasing.view",
    "purchasing.approve",
    "purchasing.receive",
    "inventory.view",
    "inventory.write_off",
    "inventory.quarantine",
    "stocktakes.use",
    "stocktakes.review",
    "sales.pos_use",
    "products.import",
  ],
) {
  const now = Date.now();
  const prisma = {
    branch: {
      findFirst: jest.fn().mockResolvedValue({
        createdAt: new Date(now - 30 * 24 * HOUR),
        setupRequired: false,
        name: "Colombo 03",
        timezone: "Asia/Colombo",
        desktopPosRollout:
          rollout === "not_live" ? DesktopPosRollout.not_live : DesktopPosRollout.live,
        desktopPosLiveAt: rollout === "not_live" ? null : new Date(now - 24 * HOUR),
        posFallbackStartedAt: rollout === "fallback" ? new Date(now - HOUR) : null,
        posFallbackEndsAt: rollout === "fallback" ? new Date(now + HOUR) : null,
      }),
    },
    userBranchRole: { findMany: jest.fn().mockResolvedValue([]) },
    appUser: { findMany: jest.fn().mockResolvedValue([]) },
    $queryRaw: jest.fn().mockResolvedValue([
      {
        items: [],
        total: 0,
        counts: { all: 0, mine: 0, team: 0, approvals: 0, overdue: 0, counter: 0, blocked: 0 },
        categories: {},
      },
    ]),
  };
  const access = {
    resolve: jest.fn().mockResolvedValue({
      has: (key: string) => permissions.includes(key),
      canSelfApprove: false,
      roleKeys: ["pharmacist"],
    }),
  };
  const readiness = { get: jest.fn() };
  const service = new DailyWorkService(prisma as never, access as never, readiness as never);
  const sql = () => prisma.$queryRaw.mock.calls[0][0] as Prisma.Sql;
  return { prisma, service, sql, readiness };
}

describe("DailyWorkService", () => {
  it("keeps today's web behaviour at a not-live branch", async () => {
    const { service, sql } = setup("not_live");
    const result = await service.get(user, branchId, { filter: "all", page: 1 });
    expect(result.counterLive).toBe(false);
    expect(sql().sql).not.toContain("kind IN");
    expect(sql().sql).toContain("'web' AS place");
    // Held bills still belong to the web POS here.
    expect(sql().sql).toContain("FROM held_sale h");
  });

  it("routes physical steps to the counter at a live branch and drops web-POS held bills", async () => {
    const { service, sql } = setup("live");
    const result = await service.get(user, branchId, { filter: "all", page: 1 });
    expect(result.counterLive).toBe(true);
    expect(sql().sql).toContain("kind IN");
    expect(sql().values).toEqual(
      expect.arrayContaining([
        "stocktake.post",
        "held_adjustment.post",
        "held_delivery.post",
        "import_stock.post",
      ]),
    );
    expect(sql().values).not.toContain("held_adjustment.approve");
    expect(sql().sql).not.toContain("FROM held_sale h");
  });

  it("keeps held bills during a fallback, while posts stay at the counter", async () => {
    const { service, sql } = setup("fallback");
    await service.get(user, branchId, { filter: "all", page: 1 });
    expect(sql().sql).toContain("FROM held_sale h");
    expect(sql().values).toContain("stocktake.post");
  });

  it("lists staged opening stock only for people who may import, scoped to tenant and branch", async () => {
    const allowed = setup("live");
    await allowed.service.get(user, branchId, { filter: "all", page: 1 });
    expect(allowed.sql().sql).toContain("FROM product_import i");
    expect(allowed.sql().values).toEqual(expect.arrayContaining([tenantId, branchId]));

    const denied = setup("live", ["inventory.view", "inventory.quarantine"]);
    await denied.service.get(user, branchId, { filter: "all", page: 1 });
    expect(denied.sql().sql).not.toContain("FROM product_import i");
  });

  it("filters to counter work and to requested kinds", async () => {
    const { service, sql } = setup("live");
    await service.get(
      user,
      branchId,
      { filter: "counter", page: 1 },
      { pageSize: 25, kinds: ["stocktake.post"] },
    );
    expect(sql().sql).toContain("place = 'counter'");
    expect(sql().values).toContain(25);
    expect(sql().values).toContain("stocktake.post");
  });

  it("narrows module pending views without widening internal kind scope", async () => {
    const { service, sql } = setup("live", ["stocktakes.use", "stocktakes.review", "returns.approve"]);
    await service.get(user, branchId, { filter: "all", kind: "stocktake.approve", q: "COUNT%_", page: 2, pageSize: 25 }, { kinds: ["stocktake.approve", "sale_refund.approve"] });
    expect(sql().sql).toContain("source_scope AS");
    expect(sql().sql).toContain("kind = ?");
    expect(sql().sql).toContain("strpos(lower(reference)");
    expect(sql().values).toEqual(expect.arrayContaining(["stocktake.approve", "sale_refund.approve", "COUNT%_", 25]));
    expect(sql().sql).toContain("FROM source_scope GROUP BY category");
  });

  it("searches reference and detail only, never the fixed title, with a literal strpos match", async () => {
    const { service, sql } = setup("live", ["returns.approve"]);
    await service.get(user, branchId, { filter: "all", q: " Approve ", page: 1, pageSize: 25 }, { kinds: ["sale_refund.approve"] });
    expect(sql().sql).toContain("strpos(lower(reference), lower(?))");
    expect(sql().sql).toContain("strpos(lower(detail), lower(?))");
    expect(sql().sql).not.toMatch(/strpos\(lower\(title\)/);
    expect(sql().sql).not.toMatch(/LIKE/i);
    expect(sql().values).toContain("Approve");
  });

  it("adds blocked filtering and blocked counts alongside approvals guard", async () => {
    const blockedView = setup("live");
    await blockedView.service.get(user, branchId, { filter: "blocked", page: 1 });
    expect(blockedView.sql().sql).toMatch(/filtered AS \(SELECT \* FROM scoped WHERE blocked\)/);

    const approvalsView = setup("live");
    await approvalsView.service.get(user, branchId, { filter: "approvals", page: 1 });
    expect(approvalsView.sql().sql).toContain("approval AND NOT blocked");

    const { service, prisma } = setup("live");
    prisma.$queryRaw.mockResolvedValueOnce([
      {
        items: [],
        total: 0,
        counts: { all: 3, mine: 0, approvals: 1, overdue: 0, counter: 0, blocked: 2 },
        categories: {},
      },
    ]);
    const result = await service.get(user, branchId, { filter: "all", page: 1 });
    expect(result.counts).toMatchObject({ all: 3, blocked: 2 });
  });

  it("returns an empty queue with the counter count when the caller sees no sources", async () => {
    const { prisma, service } = setup("live", []);
    const result = await service.get(user, branchId, { filter: "all", page: 1 });
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
    expect(result.counts.counter).toBe(0);
    expect(result.counterLive).toBe(true);
  });
});

describe("DailyWorkService — onboarding steps (W8 #70)", () => {
  const owner = { ...user, branchRoles: [{ branchId, role: "owner" }] } as unknown as RequestUser;
  const manager = { ...user, branchRoles: [{ branchId, role: "manager" }] } as unknown as RequestUser;
  const openJourney = () => {
    const ctx = setup("live");
    ctx.prisma.branch.findFirst.mockResolvedValue({
      createdAt: new Date("2026-11-01T00:00:00Z"),
      setupRequired: true,
      name: "Colombo 03",
      timezone: "Asia/Colombo",
      desktopPosRollout: DesktopPosRollout.live,
      desktopPosLiveAt: new Date("2026-11-30T00:00:00Z"),
      posFallbackStartedAt: null,
      posFallbackEndsAt: null,
    });
    ctx.readiness.get.mockResolvedValue({
      journeyEnabled: true,
      tasks: [
        { key: "enroll_counter", title: "Enroll", description: "d", complete: false, available: true, href: "/settings/counters" },
      ],
    });
    return ctx;
  };

  it("adds the owner's incomplete required steps as a source", async () => {
    const { service, sql, readiness } = openJourney();
    await service.get(owner, branchId, { filter: "all", page: 1 });
    expect(readiness.get).toHaveBeenCalledWith(tenantId, branchId);
    expect(sql().values).toContain(`setup:${branchId}:enroll_counter`);
    expect(sql().values).toContain("setup.enroll_counter");
  });

  it("adds nothing for anyone who is not an owner, and never reads readiness for them", async () => {
    const { service, sql, readiness } = openJourney();
    await service.get(manager, branchId, { filter: "all", page: 1 });
    expect(readiness.get).not.toHaveBeenCalled();
    expect(sql().values).not.toContain("setup.enroll_counter");
  });

  it("adds nothing once the branch's journey is finished", async () => {
    const { service, prisma, readiness, sql } = openJourney();
    prisma.branch.findFirst.mockResolvedValue({
      createdAt: new Date(),
      setupRequired: false,
      name: "Colombo 03",
      timezone: "Asia/Colombo",
      desktopPosRollout: DesktopPosRollout.live,
      desktopPosLiveAt: new Date(),
      posFallbackStartedAt: null,
      posFallbackEndsAt: null,
    });
    await service.get(owner, branchId, { filter: "all", page: 1 });
    expect(readiness.get).not.toHaveBeenCalled();
    expect(sql().values).not.toContain("setup.enroll_counter");
  });

  it("skips the readiness read for scans of other kinds, such as notifications", async () => {
    const { service, readiness } = openJourney();
    await service.get(owner, branchId, { filter: "all", page: 1 }, { kinds: ["stocktake.post"] });
    expect(readiness.get).not.toHaveBeenCalled();
  });

  it("keeps the rest of Daily work when the readiness read fails", async () => {
    const { service, readiness, sql } = openJourney();
    readiness.get.mockRejectedValue(new Error("boom"));
    const result = await service.get(owner, branchId, { filter: "all", page: 1 });
    expect(result.items).toEqual([]);
    expect(sql().values).not.toContain("setup.enroll_counter");
  });
});

describe("DailyWorkService: only the sources the asked-for kinds need", () => {
  function everyPermission() {
    const now = Date.now();
    const prisma = {
      branch: {
        findFirst: jest.fn().mockResolvedValue({
          createdAt: new Date(now - 30 * 24 * HOUR),
          setupRequired: false,
          name: "Colombo 03",
          timezone: "Asia/Colombo",
          desktopPosRollout: DesktopPosRollout.not_live,
          desktopPosLiveAt: null,
          posFallbackStartedAt: null,
          posFallbackEndsAt: null,
        }),
      },
      userBranchRole: { findMany: jest.fn().mockResolvedValue([]) },
      appUser: { findMany: jest.fn().mockResolvedValue([]) },
      $queryRaw: jest.fn().mockResolvedValue([
        { items: [], total: 0, counts: { all: 0, mine: 0, team: 0, approvals: 0, overdue: 0, counter: 0, blocked: 0 }, categories: {} },
      ]),
    };
    const access = {
      resolve: jest.fn().mockResolvedValue({ has: () => true, canSelfApprove: false, roleKeys: ["owner"] }),
    };
    const service = new DailyWorkService(prisma as never, access as never, { get: jest.fn() } as never);
    const sql = () => (prisma.$queryRaw.mock.calls.at(-1)![0] as Prisma.Sql).sql;
    return { prisma, service, sql };
  }

  // Setup steps come from the readiness service, not from a fixed statement (tested elsewhere).
  const kinds = (Object.keys(DAILY_WORK_KIND_DEFS) as DailyWorkKind[]).filter((kind) => !kind.startsWith("setup."));

  it.each(kinds)("still reads %s when only that kind is wanted", async (kind) => {
    const { service, sql } = everyPermission();
    await service.get(user, branchId, { filter: "all", page: 1 }, { kinds: [kind] });
    expect(sql()).toContain(`'${kind}'`);
  });

  it.each(kinds)("still reads %s for a page filtered to that kind", async (kind) => {
    const { service, sql } = everyPermission();
    await service.get(user, branchId, { filter: "all", page: 1, kind });
    expect(sql()).toContain(`'${kind}'`);
  });

  it("leaves out the sources of other kinds, so the statement is much shorter", async () => {
    const { service, sql } = everyPermission();
    await service.get(user, branchId, { filter: "all", page: 1 });
    const everything = sql();
    expect(everything).toContain("FROM purchase_order p");
    await service.get(user, branchId, { filter: "all", page: 1 }, { kinds: ["sale_incident.review"] });
    const one = sql();
    expect(one).toContain("'sale_incident.review'");
    expect(one).not.toContain("FROM purchase_order p");
    expect(one.length).toBeLessThan(everything.length / 3);
  });

  it("asks nothing of the database when the kinds asked for and the page's kind don't meet", async () => {
    const { prisma, service } = everyPermission();
    const result = await service.get(
      user,
      branchId,
      { filter: "all", page: 1, kind: "todo.do" },
      { kinds: ["sale_incident.review"] },
    );
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
    expect(result.items).toEqual([]);
    expect(result.total).toBe(0);
  });

  it("sends the statement without its layout", async () => {
    const { service, sql } = everyPermission();
    await service.get(user, branchId, { filter: "all", page: 1 });
    expect(sql()).not.toContain("\n");
    expect(sql()).not.toContain("-- Phase 2");
  });
});
