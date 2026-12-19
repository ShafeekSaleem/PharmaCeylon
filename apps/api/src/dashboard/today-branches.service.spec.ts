import { ForbiddenException, NotFoundException } from "@nestjs/common";
import { RoleName } from "@prisma/client";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { parseBranchIds } from "./today-branches.controller";
import { TodayBranchesService } from "./today-branches.service";

function userWith(branchRoles: RequestUser["branchRoles"]): RequestUser {
  return {
    userId: "u",
    tenantId: "t",
    email: "u@test",
    fullName: "U",
    authMethod: "cookie",
    branchRoles,
  } as RequestUser;
}

const stock = { low: 2, out: 1, controlledLow: 0, controlledNearExpiry: 0, controlledAttention: 0 };

function setup(grants: Record<string, string[]> = {}) {
  const access = {
    resolve: jest.fn(async (_user: RequestUser, branchId: string) => {
      const keys = new Set(
        grants[branchId] ?? ["sales.view", "inventory.view", "tenant.management"],
      );
      return { has: (key: string) => keys.has(key) };
    }),
  };
  const metrics = {
    performanceToday: jest.fn(async (_user: RequestUser, branchId: string) => ({
      sales: branchId === "b-1" ? 1200 : 800,
      completed: branchId === "b-1" ? 4 : 2,
      previousSales: 0,
      previousCompleted: 0,
      dailyTarget: branchId === "b-1" ? 1000 : null,
      monthlyTarget: branchId === "b-1" ? 31000 : null,
      monthSales: branchId === "b-1" ? 9000 : null,
      asOf: "x",
    })),
    stockMetrics: jest.fn(async () => stock),
  };
  const work = {
    doneToday: jest.fn(async () => ({ items: [], count: 3, asOf: "x", timezone: "UTC" })),
  };
  const counters = { listCounters: jest.fn(async () => []) };
  const service = new TodayBranchesService(
    access as never,
    metrics as never,
    work as never,
    counters as never,
  );
  return { service, access, metrics, work, counters };
}

const owner = userWith([
  { branchId: "b-1", role: RoleName.owner },
  { branchId: "b-2", role: RoleName.owner },
]);

describe("TodayBranchesService (phone app review, Phase 1 item 1)", () => {
  it("reads every overview branch in one call, with the same parts the phone read one by one", async () => {
    const { service } = setup();
    const result = await service.read(owner);
    expect(result.branches).toEqual([
      {
        branchId: "b-1",
        sales: { total: 1200, count: 4, dailyTarget: 1000, monthlyTarget: 31000, monthTotal: 9000 },
        counters: [],
        stock,
        doneCount: 3,
        failed: [],
      },
      {
        branchId: "b-2",
        sales: { total: 800, count: 2, dailyTarget: null, monthlyTarget: null, monthTotal: null },
        counters: [],
        stock,
        doneCount: 3,
        failed: [],
      },
    ]);
    expect(typeof result.asOf).toBe("string");
  });

  it("asks for the month's figures so each branch carries its targets (phone Today, phase 2)", async () => {
    const { service, metrics } = setup();
    await service.read(owner);
    expect(metrics.performanceToday).toHaveBeenCalledWith(owner, "b-1", { month: true });
  });

  it("is only for owners and managers of two or more branches, like performance-today", async () => {
    const { service } = setup();
    const oneBranchManager = userWith([
      { branchId: "b-1", role: RoleName.manager },
      { branchId: "b-2", role: RoleName.pharmacist },
    ]);
    await expect(service.read(oneBranchManager)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("leaves out branches where the caller is not an owner or manager, even when asked for", async () => {
    const { service, metrics } = setup();
    const manager = userWith([
      { branchId: "b-1", role: RoleName.manager },
      { branchId: "b-2", role: RoleName.manager },
      { branchId: "b-3", role: RoleName.cashier },
    ]);
    const result = await service.read(manager, ["b-2", "b-3", "other-tenant-branch"]);
    expect(result.branches.map((branch) => branch.branchId)).toEqual(["b-2"]);
    expect(metrics.performanceToday).toHaveBeenCalledTimes(1);
  });

  it("checks each part's own permission at each branch and never reads a refused part", async () => {
    const { service, metrics, counters } = setup({ "b-2": ["sales.view"] });
    const manager = userWith([
      { branchId: "b-1", role: RoleName.manager },
      { branchId: "b-2", role: RoleName.manager },
    ]);
    const result = await service.read(manager);
    const second = result.branches[1]!;
    expect(second.sales).toMatchObject({ total: 800, count: 2 });
    expect(second.counters).toBeNull();
    expect(second.stock).toBeNull();
    expect(second.failed).toEqual([]);
    expect(counters.listCounters).toHaveBeenCalledTimes(1);
    expect(metrics.stockMetrics).toHaveBeenCalledTimes(1);
  });

  it("treats a refusal as no access and names any other failure, keeping the other parts", async () => {
    const { service, counters, metrics } = setup();
    counters.listCounters.mockRejectedValueOnce(new ForbiddenException());
    metrics.stockMetrics.mockRejectedValueOnce(new Error("boom"));
    metrics.performanceToday.mockRejectedValueOnce(new NotFoundException());
    const result = await service.read(owner);
    const first = result.branches[0]!;
    expect(first.counters).toBeNull();
    expect(first.sales).toBeNull();
    expect(first.stock).toBeNull();
    expect(first.doneCount).toBe(3);
    expect(first.failed).toEqual(["stock"]);
    expect(result.branches[1]!.failed).toEqual([]);
  });

  it("refuses more branches than one read covers", async () => {
    const { service } = setup();
    const many = Array.from({ length: 51 }, (_, index) => `b-${index}`);
    await expect(service.read(owner, many)).rejects.toThrow(/At most 50/);
  });
});

describe("parseBranchIds", () => {
  it("takes a comma list or repeated values, and none means every branch", () => {
    expect(parseBranchIds(undefined)).toBeUndefined();
    expect(parseBranchIds("")).toBeUndefined();
    expect(parseBranchIds("b-1, b-2")).toEqual(["b-1", "b-2"]);
    expect(parseBranchIds(["b-1", "b-2,b-3"])).toEqual(["b-1", "b-2", "b-3"]);
  });
});
