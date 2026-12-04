import { ForbiddenException } from "@nestjs/common";
import { RoleName } from "@prisma/client";
import { DailyWorkAssignmentService } from "./daily-work-assignment.service";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { stubDailyWorkItem } from "./daily-work-test-item";

describe("DailyWorkAssignmentService", () => {
  const item = stubDailyWorkItem({ id: "po:1", approval: true });

  function service(opts: { canAssign?: boolean }) {
    const work = {
      findItem: jest.fn().mockResolvedValue(item),
    };
    const access = {
      resolve: jest.fn().mockResolvedValue({
        has: (key: string) => (opts.canAssign !== false ? key === "tenant.management" : false),
        canSelfApprove: false,
        roleKeys: ["manager"],
      }),
    };
    const prisma = {
      $transaction: jest.fn(),
      userBranchRole: { findMany: jest.fn().mockResolvedValue([]) },
      dailyWorkItemState: { findUnique: jest.fn() },
      auditEvent: { findMany: jest.fn().mockResolvedValue([]) },
    };
    return {
      assignment: new DailyWorkAssignmentService(prisma as never, access as never, work as never, {
        log: jest.fn(),
      } as never),
      work,
    };
  }

  const managerUser: RequestUser = {
    userId: "m",
    tenantId: "t",
    email: "m@test",
    fullName: "M",
    authMethod: "cookie",
    branchRoles: [{ branchId: "b1", role: RoleName.manager }],
  };

  const pharmacistUser: RequestUser = {
    ...managerUser,
    userId: "p",
    branchRoles: [{ branchId: "b1", role: RoleName.pharmacist }],
  };

  it("forbids assignees without tenant.management from putPriority", async () => {
    const { assignment } = service({ canAssign: false });
    await expect(
      assignment.putPriority(pharmacistUser, "b1", item.id, {
        level: 0,
        reason: "urgent",
        expectedVersion: 0,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});