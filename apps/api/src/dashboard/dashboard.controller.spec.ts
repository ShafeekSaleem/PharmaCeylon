import { DailyWorkService } from "./daily-work.service";
import { DashboardController } from "./dashboard.controller";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { RoleName } from "@prisma/client";

describe("DashboardController.getWork", () => {
  const user = {
    userId: "u",
    tenantId: "t",
    email: "u@test",
    fullName: "U",
    authMethod: "cookie" as const,
    branchRoles: [{ branchId: "b-1", role: RoleName.owner }],
  } satisfies RequestUser;

  it("routes scope=branches to the overview service", async () => {
    const work = {
      get: jest.fn(),
      getBranchesScope: jest.fn().mockResolvedValue({ scope: "branches" }),
    };
    const controller = new DashboardController({} as never, work as never, {} as never, {} as never);
    await controller.getWork(user, "b-1", { filter: "all", page: 1, scope: "branches" });
    expect(work.getBranchesScope).toHaveBeenCalled();
    expect(work.get).not.toHaveBeenCalled();
  });

  it("keeps the single-branch path without scope", async () => {
    const work = {
      get: jest.fn().mockResolvedValue({ items: [] }),
      getBranchesScope: jest.fn(),
    };
    const controller = new DashboardController({} as never, work as never, {} as never, {} as never);
    await controller.getWork(user, "b-1", { filter: "all", page: 1 });
    expect(work.get).toHaveBeenCalledWith(user, "b-1", expect.anything());
    expect(work.getBranchesScope).not.toHaveBeenCalled();
  });

  it("refuses overview filters without scope=branches (W11 #145)", () => {
    const work = { get: jest.fn(), getBranchesScope: jest.fn() };
    const controller = new DashboardController({} as never, work as never, {} as never, {} as never);
    expect(() =>
      controller.getWork(user, "b-1", { filter: "all", page: 1, modules: ["purchasing"] }),
    ).toThrow(/scope=branches/);
    expect(work.get).not.toHaveBeenCalled();
  });
});