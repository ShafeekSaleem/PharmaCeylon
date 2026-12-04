import { RoleName } from "@prisma/client";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { assertAssigneeMaySetOwnPriority, canManageDailyWorkAssignment } from "./daily-work-access";

describe("canManageDailyWorkAssignment", () => {
  const actor = {
    has: (key: string) => key === "tenant.management",
    canSelfApprove: true,
    userId: "u",
    permissions: new Set(["tenant.management"]),
    roleKeys: ["manager"],
  };

  it("allows owners and managers with tenant.management", () => {
    const user: RequestUser = {
      userId: "u",
      tenantId: "t",
      email: "u@test",
      fullName: "U",
      authMethod: "cookie",
      branchRoles: [{ branchId: "b1", role: RoleName.manager }],
    };
    expect(canManageDailyWorkAssignment(user, "b1", actor)).toBe(true);
  });

  it("blocks assignees who are not owner/manager from changing their own priority", () => {
    const pharmacist: RequestUser = {
      userId: "p",
      tenantId: "t",
      email: "p@test",
      fullName: "P",
      authMethod: "cookie",
      branchRoles: [{ branchId: "b1", role: RoleName.pharmacist }],
    };
    expect(() => assertAssigneeMaySetOwnPriority(pharmacist, "b1", "p")).toThrow();
    const manager: RequestUser = {
      ...pharmacist,
      userId: "m",
      branchRoles: [{ branchId: "b1", role: RoleName.manager }],
    };
    expect(() => assertAssigneeMaySetOwnPriority(manager, "b1", "m")).not.toThrow();
    expect(() => assertAssigneeMaySetOwnPriority(manager, "b1", "other")).not.toThrow();
  });

  it("refuses pharmacists even with tenant.management", () => {
    const user: RequestUser = {
      userId: "u",
      tenantId: "t",
      email: "u@test",
      fullName: "U",
      authMethod: "cookie",
      branchRoles: [{ branchId: "b1", role: RoleName.pharmacist }],
    };
    expect(canManageDailyWorkAssignment(user, "b1", actor)).toBe(false);
  });
});