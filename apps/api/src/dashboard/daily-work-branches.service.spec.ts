import { Logger } from "@nestjs/common";
import { RoleName } from "@prisma/client";
import type { DailyWorkResponse } from "@pharmaceylon/shared";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { DailyWorkService } from "./daily-work.service";

const tenantId = "00000000-0000-4000-8000-000000000001";
const branchA = "00000000-0000-4000-8000-0000000000a1";
const branchB = "00000000-0000-4000-8000-0000000000b2";
const activeBranch = branchA;

function emptyCounts(): DailyWorkResponse["counts"] {
  return { all: 0, mine: 0, approvals: 0, overdue: 0, counter: 0, blocked: 0 };
}

function user(branchRoles: RequestUser["branchRoles"]): RequestUser {
  return {
    userId: "u",
    tenantId,
    email: "u@test",
    fullName: "U",
    authMethod: "cookie",
    branchRoles,
  };
}

function setupService() {
  const prisma = {
    branch: {
      findMany: jest.fn().mockResolvedValue([
        { id: branchA, name: "A", timezone: "Asia/Colombo" },
        { id: branchB, name: "B", timezone: "Asia/Colombo" },
      ]),
      findFirst: jest.fn().mockResolvedValue({
        name: "A",
        timezone: "Asia/Colombo",
        desktopPosRollout: "not_live",
        desktopPosLiveAt: null,
        posFallbackStartedAt: null,
        posFallbackEndsAt: null,
      }),
    },
  };
  const service = new DailyWorkService(prisma as never, {} as never);
  return { service, prisma };
}

describe("DailyWorkService.getBranchesScope", () => {
  afterEach(() => jest.restoreAllMocks());

  it("marks truncation when the snapshot cap leaves rows unloaded", async () => {
    const { service } = setupService();
    const row = (id: string) =>
      ({
        id,
        reference: id,
        dueAt: null,
        blocked: false,
        overdue: false,
        approval: false,
        mine: false,
        priority: 2,
        createdAt: "2026-01-01T00:00:00.000Z",
        kind: "purchase_order.approve" as const,
        where: "web" as const,
        category: "purchasing" as const,
        title: "t",
        detail: "d",
        status: "s",
        href: "/",
        action: "a",
        owner: "o",
      }) satisfies DailyWorkResponse["items"][number];
    const allItems = [row("1"), row("2")];
    jest.spyOn(service, "get").mockResolvedValue({
      items: allItems.slice(0, 1),
      total: 2,
      page: 1,
      pageSize: 1,
      counts: { all: 3, mine: 0, approvals: 0, overdue: 0, counter: 0, blocked: 0 },
      categories: {},
      asOf: "2026-01-01T00:00:00.000Z",
      timezone: "Asia/Colombo",
      branchName: "A",
      counterLive: false,
    });
    const result = await service.getBranchesScope(
      user([
        { branchId: branchA, role: RoleName.owner },
        { branchId: branchB, role: RoleName.owner },
      ]),
      activeBranch,
      { filter: "all", page: 1, pageSize: 6 },
      { snapshotCap: 1 },
    );
    expect(result.truncated).toBe(true);
    expect(result.items).toHaveLength(2);
    expect(result.total).toBe(2);
    expect(result.counts.all).toBe(6);
    expect(result.branches?.[0]?.truncated).toBe(true);
  });

  it("omits a failed branch from totals and marks it error", async () => {
    const { service } = setupService();
    const warn = jest.spyOn(Logger.prototype, "warn").mockImplementation();
    jest.spyOn(service, "get").mockImplementation(async (_user, branchId) => {
      if (branchId === branchB) throw new Error("db down");
      return {
        items: [{ id: "1", reference: "OK", dueAt: null, blocked: false, overdue: false, approval: false, mine: false, priority: 2, createdAt: "2026-01-01T00:00:00.000Z", kind: "purchase_order.approve", where: "web", category: "purchasing", title: "t", detail: "d", status: "s", href: "/", action: "a", owner: "o" }],
        total: 1,
        page: 1,
        pageSize: 1,
        counts: { ...emptyCounts(), all: 1 },
        categories: {},
        asOf: "2026-01-01T00:00:00.000Z",
        timezone: "Asia/Colombo",
        branchName: "A",
        counterLive: false,
      };
    });
    const result = await service.getBranchesScope(
      user([
        { branchId: branchA, role: RoleName.owner },
        { branchId: branchB, role: RoleName.owner },
      ]),
      activeBranch,
      { filter: "all", page: 1 },
    );
    expect(result.branches).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ branchId: branchA, status: "ok" }),
        expect.objectContaining({ branchId: branchB, status: "error" }),
      ]),
    );
    expect(result.counts.all).toBe(1);
    expect(result.items.every((row) => row.branchId !== branchB)).toBe(true);
    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(/tenantId=.*branchId=.*error=Error/),
      expect.stringContaining("db down"),
    );
    warn.mockRestore();
  });

  it("uses branch timezone in summaries including error rows", async () => {
    const prisma = {
      branch: {
        findMany: jest.fn().mockResolvedValue([
          { id: branchA, name: "A", timezone: "America/New_York" },
          { id: branchB, name: "B", timezone: "Asia/Kolkata" },
        ]),
        findFirst: jest.fn().mockResolvedValue({
          name: "A",
          timezone: "America/New_York",
          desktopPosRollout: "not_live",
          desktopPosLiveAt: null,
          posFallbackStartedAt: null,
          posFallbackEndsAt: null,
        }),
      },
    };
    const service = new DailyWorkService(prisma as never, {} as never);
    jest.spyOn(service, "get").mockImplementation(async (_user, branchId) => {
      if (branchId === branchB) throw new Error("fail");
      return {
        items: [],
        total: 0,
        page: 1,
        pageSize: 0,
        counts: emptyCounts(),
        categories: {},
        asOf: "2026-01-01T00:00:00.000Z",
        timezone: "America/New_York",
        branchName: "A",
        counterLive: false,
      };
    });
    const result = await service.getBranchesScope(
      user([
        { branchId: branchA, role: RoleName.owner },
        { branchId: branchB, role: RoleName.owner },
      ]),
      branchA,
      { filter: "all", page: 1 },
    );
    expect(result.branches?.find((b) => b.branchId === branchA)?.timezone).toBe("America/New_York");
    expect(result.branches?.find((b) => b.branchId === branchB)?.timezone).toBe("Asia/Kolkata");
  });

  it("interleaves branches with overdue rows first", async () => {
    const { service } = setupService();
    jest.spyOn(service, "get").mockImplementation(async (_user, branchId) => {
      const overdue = branchId === branchB;
      return {
        items: [{
          id: branchId,
          reference: overdue ? "LATE" : "OK",
          dueAt: overdue ? "2026-01-01T00:00:00.000Z" : "2026-12-01T00:00:00.000Z",
          blocked: false,
          overdue,
          approval: false,
          mine: false,
          priority: 2,
          createdAt: "2026-01-01T00:00:00.000Z",
          kind: "purchase_order.approve",
          where: "web",
          category: "purchasing",
          title: "t",
          detail: "d",
          status: "s",
          href: "/",
          action: "a",
          owner: "o",
        }],
        total: 1,
        page: 1,
        pageSize: 1,
        counts: { ...emptyCounts(), all: 1, overdue: overdue ? 1 : 0 },
        categories: {},
        asOf: "2026-01-01T00:00:00.000Z",
        timezone: "Asia/Colombo",
        branchName: branchId === branchA ? "A" : "B",
        counterLive: false,
      };
    });
    const result = await service.getBranchesScope(
      user([
        { branchId: branchA, role: RoleName.owner },
        { branchId: branchB, role: RoleName.owner },
      ]),
      activeBranch,
      { filter: "all", page: 1, pageSize: 10 },
    );
    expect(result.items[0]?.reference).toBe("LATE");
  });

  it("pages across the merged list", async () => {
    const { service } = setupService();
    jest.spyOn(service, "get").mockResolvedValue({
      items: Array.from({ length: 4 }, (_, n) => ({
        id: `id-${n}`,
        reference: `R-${n}`,
        dueAt: null,
        blocked: false,
        overdue: false,
        approval: false,
        mine: false,
        priority: 2,
        createdAt: `2026-01-0${n + 1}T00:00:00.000Z`,
        kind: "purchase_order.approve" as const,
        where: "web" as const,
        category: "purchasing" as const,
        title: "t",
        detail: "d",
        status: "s",
        href: "/",
        action: "a",
        owner: "o",
      })),
      total: 4,
      page: 1,
      pageSize: 4,
      counts: { ...emptyCounts(), all: 4 },
      categories: {},
      asOf: "2026-01-01T00:00:00.000Z",
      timezone: "Asia/Colombo",
      branchName: "A",
      counterLive: false,
    });
    const page1 = await service.getBranchesScope(
      user([
        { branchId: branchA, role: RoleName.owner },
        { branchId: branchB, role: RoleName.owner },
      ]),
      activeBranch,
      { filter: "all", page: 1, pageSize: 3 },
    );
    const page2 = await service.getBranchesScope(
      user([
        { branchId: branchA, role: RoleName.owner },
        { branchId: branchB, role: RoleName.owner },
      ]),
      activeBranch,
      { filter: "all", page: 2, pageSize: 3 },
    );
    const empty = await service.getBranchesScope(
      user([
        { branchId: branchA, role: RoleName.owner },
        { branchId: branchB, role: RoleName.owner },
      ]),
      activeBranch,
      { filter: "all", page: 4, pageSize: 3 },
    );
    expect(page1.items).toHaveLength(3);
    expect(page2.items).toHaveLength(3);
    expect(empty.items).toHaveLength(0);
    expect(page1.total).toBe(8);
  });
});