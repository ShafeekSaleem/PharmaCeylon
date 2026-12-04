import { ForbiddenException, HttpStatus } from "@nestjs/common";
import { RoleName } from "@prisma/client";
import { DailyWorkAssignmentService } from "./daily-work-assignment.service";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { stubDailyWorkItem } from "./daily-work-test-item";

describe("DailyWorkAssignmentService", () => {
  const item = stubDailyWorkItem({ id: "po:1", approval: true });

  function service(opts: { canAssign?: boolean; item?: typeof item }) {
    const resolvedItem = opts.item ?? item;
    const work = {
      findItem: jest.fn().mockResolvedValue(resolvedItem),
    };
    const access = {
      resolve: jest.fn().mockResolvedValue({
        has: (key: string) => (opts.canAssign !== false ? key === "tenant.management" : false),
        canSelfApprove: false,
        roleKeys: ["manager"],
      }),
    };
    const stateRow = { id: "state-1", version: 1 };
    const prisma = {
      $transaction: jest.fn((fn: (tx: unknown) => Promise<void>) =>
        fn({
          dailyWorkItemState: {
            findUnique: jest.fn().mockResolvedValue(null),
            create: jest.fn().mockResolvedValue(stateRow),
            updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          },
        }),
      ),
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

  it("allows a manager assignee to set priority on their own task", async () => {
    const managerItem = stubDailyWorkItem({
      id: "po:3",
      assignee: { id: "m", name: "M", role: "manager" },
    });
    const { assignment } = service({ item: managerItem });
    await expect(
      assignment.putPriority(managerUser, "b1", managerItem.id, {
        level: 1,
        reason: "queue",
        expectedVersion: 0,
      }),
    ).resolves.toBeDefined();
  });

  it("maps insert races to 409 with the current item version", async () => {
    const { Prisma: PrismaClient } = await import("@prisma/client");
    const afterRace = stubDailyWorkItem({
      id: item.id,
      assignmentVersion: 1,
      priority: 1,
    });
    const work = { findItem: jest.fn().mockResolvedValue(afterRace) };
    const access = {
      resolve: jest.fn().mockResolvedValue({
        has: () => true,
        canSelfApprove: false,
        roleKeys: ["manager"],
      }),
    };
    const prisma = {
      $transaction: jest.fn((fn: (tx: unknown) => Promise<void>) =>
        fn({
          dailyWorkItemState: {
            findUnique: jest.fn().mockResolvedValue(null),
            create: jest.fn().mockRejectedValue(
              new PrismaClient.PrismaClientKnownRequestError("dup", {
                code: "P2002",
                clientVersion: "0",
              }),
            ),
          },
        }),
      ),
      userBranchRole: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const assignment = new DailyWorkAssignmentService(prisma as never, access as never, work as never, {
      log: jest.fn(),
    } as never);
    await expect(
      assignment.putPriority(managerUser, "b1", item.id, {
        level: 1,
        reason: "race",
        expectedVersion: 0,
      }),
    ).rejects.toMatchObject({
      status: HttpStatus.CONFLICT,
      response: {
        code: "assignment_conflict",
        assignmentVersion: 1,
      },
    });
  });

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