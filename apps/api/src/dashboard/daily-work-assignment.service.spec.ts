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
    const stateRow = { id: "state-1", version: 1, assigneeUserId: null, priorityOverride: null };
    const auditLog = jest.fn();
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
      appUser: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn().mockResolvedValue(null) },
      dailyWorkItemState: { findUnique: jest.fn() },
      auditEvent: { findMany: jest.fn().mockResolvedValue([]) },
    };
    return {
      assignment: new DailyWorkAssignmentService(prisma as never, access as never, work as never, {
        log: auditLog,
      } as never),
      work,
      prisma,
      auditLog,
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

  it("forbids a manager assignee from setting priority on their own task", async () => {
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
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("maps insert races to 409 with the state row version", async () => {
    const { Prisma: PrismaClient } = await import("@prisma/client");
    const raceState = {
      id: "race",
      version: 1,
      assigneeUserId: null,
      priorityOverride: 1,
      priorityReason: "race",
      prioritySetAt: new Date("2026-12-01T10:00:00.000Z"),
      prioritySetBy: null,
    };
    const work = { findItem: jest.fn().mockResolvedValue(item) };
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
            findUnique: jest
              .fn()
              .mockResolvedValueOnce(null)
              .mockResolvedValueOnce(raceState),
            create: jest.fn().mockRejectedValue(
              new PrismaClient.PrismaClientKnownRequestError("dup", {
                code: "P2002",
                clientVersion: "0",
              }),
            ),
          },
          appUser: { findFirst: jest.fn().mockResolvedValue(null) },
          userBranchRole: { findFirst: jest.fn().mockResolvedValue(null) },
        }),
      ),
      userBranchRole: { findMany: jest.fn().mockResolvedValue([]) },
      appUser: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn().mockResolvedValue(null) },
      dailyWorkItemState: {
        findUnique: jest.fn().mockResolvedValue(raceState),
      },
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
    expect(work.findItem).toHaveBeenCalledTimes(1);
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

  it("skips writes for no-op unassign and priority reset without state", async () => {
    const plain = stubDailyWorkItem({ id: "po:noop" });
    const { assignment, prisma, auditLog } = service({ item: plain });
    await expect(
      assignment.putAssignment(managerUser, "b1", plain.id, {
        assigneeId: null,
        expectedVersion: 0,
      }),
    ).resolves.toBe(plain);
    await expect(
      assignment.putPriority(managerUser, "b1", plain.id, {
        level: null,
        expectedVersion: 0,
      }),
    ).resolves.toBe(plain);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
  });
});