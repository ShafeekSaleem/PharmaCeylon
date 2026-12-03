import { RoleName } from "@prisma/client";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import {
  assertDailyWorkBranchesScopeEligible,
  branchIncludedInOverview,
  branchRoleIncludedInOverview,
  buildNotIncludedBranches,
  resolveBranchScope,
} from "./daily-work-branches-scope";

const tenantId = "00000000-0000-4000-8000-000000000001";
const branchA = "00000000-0000-4000-8000-0000000000a1";
const branchB = "00000000-0000-4000-8000-0000000000b2";
const branchC = "00000000-0000-4000-8000-0000000000c3";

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

describe("daily work branches scope", () => {
  it("includes only owner and manager roles in the overview merge", () => {
    expect(branchRoleIncludedInOverview(RoleName.owner)).toBe(true);
    expect(branchRoleIncludedInOverview(RoleName.manager)).toBe(true);
    expect(branchRoleIncludedInOverview(RoleName.pharmacist)).toBe(false);
  });

  it("treats a branch as included when any row is owner or manager", () => {
    expect(
      branchIncludedInOverview(
        user([
          { branchId: branchC, role: RoleName.cashier },
          { branchId: branchC, role: RoleName.manager },
        ]),
        branchC,
      ),
    ).toBe(true);
    expect(
      branchIncludedInOverview(
        user([
          { branchId: branchC, role: RoleName.manager },
          { branchId: branchC, role: RoleName.cashier },
        ]),
        branchC,
      ),
    ).toBe(true);
  });

  it("rejects a manager with two rows on only one branch", () => {
    expect(() =>
      assertDailyWorkBranchesScopeEligible(
        user([
          { branchId: branchA, role: RoleName.manager },
          { branchId: branchA, role: RoleName.manager },
        ]),
      ),
    ).toThrow();
  });

  it("admits owners and managers on two distinct overview branches", () => {
    expect(() =>
      assertDailyWorkBranchesScopeEligible(
        user([
          { branchId: branchA, role: RoleName.owner },
          { branchId: branchB, role: RoleName.owner },
        ]),
      ),
    ).not.toThrow();
    expect(() =>
      assertDailyWorkBranchesScopeEligible(
        user([
          { branchId: branchA, role: RoleName.manager },
          { branchId: branchB, role: RoleName.manager },
        ]),
      ),
    ).not.toThrow();
  });

  it("builds one notIncluded row per branch and never duplicates overview branches", () => {
    const names = new Map([
      [branchA, "A"],
      [branchB, "B"],
      [branchC, "C"],
    ]);
    const rows = buildNotIncludedBranches(
      user([
        { branchId: branchB, role: RoleName.pharmacist },
        { branchId: branchB, role: RoleName.cashier },
        { branchId: branchC, role: RoleName.cashier },
        { branchId: branchC, role: RoleName.manager },
      ]),
      new Set([branchA, branchB, branchC]),
      names,
    );
    expect(rows).toEqual([
      expect.objectContaining({ branchId: branchB, role: "cashier, pharmacist" }),
    ]);
    expect(rows.some((row) => row.branchId === branchC)).toBe(false);
  });

  it("ignores unknown and foreign branch ids without widening scope", () => {
    const tenantBranches = new Set([branchA, branchB]);
    const result = resolveBranchScope(
      user([
        { branchId: branchA, role: RoleName.owner },
        { branchId: branchB, role: RoleName.owner },
      ]),
      tenantBranches,
      [branchA, branchC, "not-a-uuid"],
    );
    expect(result.included).toEqual([branchA]);
    expect(result.ignored).toEqual([branchC, "not-a-uuid"]);
  });
});