import { RoleName } from "@prisma/client";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { canManageDailyWorkAssignment } from "./daily-work-access";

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