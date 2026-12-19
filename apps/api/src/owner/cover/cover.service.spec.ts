import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import { RoleName } from "@prisma/client";
import type { RequestUser } from "../../security/interfaces/authenticated-request.interface";
import { ApprovalCoverService } from "./cover.service";

jest.mock("../../notifications/notification-members", () => ({
  activeMemberIds: jest.fn(async (_db: unknown, _t: string, ids: string[]) => new Set(ids)),
}));

const owner: RequestUser = {
  userId: "owner",
  tenantId: "t1",
  email: "o@test",
  fullName: "Shafeek",
  authMethod: "bearer",
  branchRoles: [
    { branchId: "b1", role: RoleName.owner },
    { branchId: "b2", role: RoleName.owner },
  ],
};

// 20 December 2026, 10:00 in Colombo.
const NOW = new Date("2026-12-20T04:30:00Z");

function setup(opts: { managerAt?: string[]; overlap?: boolean } = {}) {
  const created: unknown[] = [];
  const order: string[] = [];
  const tx = {
    $executeRaw: jest.fn(async () => {
      order.push("lock");
      return 0;
    }),
    approvalCover: {
      findFirst: jest.fn(async () => {
        order.push("overlap check");
        return opts.overlap ? { id: "old" } : null;
      }),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        created.push(data);
        return {
          id: "c1",
          grantorUserId: "owner",
          coverUserId: data.coverUserId,
          startsAt: data.startsAt,
          endsAt: data.endsAt,
          reason: data.reason,
          revokedAt: null,
          branches: (data.branches as { create: { branchId: string }[] }).create,
        };
      }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findFirstOrThrow: jest.fn(),
    },
    notification: { create: jest.fn() },
  };
  const prisma = {
    tenant: { findUnique: jest.fn().mockResolvedValue({ timezone: "Asia/Colombo" }) },
    branch: {
      findMany: jest.fn().mockResolvedValue([
        { id: "b1", name: "Kandy", timezone: "Asia/Colombo" },
        { id: "b2", name: "Matale", timezone: "Asia/Colombo" },
      ]),
    },
    userBranchRole: {
      findMany: jest.fn().mockResolvedValue(
        (opts.managerAt ?? ["b1", "b2"]).map((branchId) => ({ branchId })),
      ),
    },
    appUser: {
      findFirst: jest.fn().mockResolvedValue({ id: "kumari", fullName: "Kumari" }),
      findMany: jest.fn().mockResolvedValue([
        { id: "owner", fullName: "Shafeek" },
        { id: "kumari", fullName: "Kumari" },
      ]),
    },
    approvalCover: {
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
    },
    $transaction: jest.fn(async (work: (client: typeof tx) => unknown) => work(tx)),
  };
  const audit = { log: jest.fn() };
  return { prisma, tx, audit, created, order, service: new ApprovalCoverService(prisma as never, audit as never) };
}

const dto = (extra = {}) => ({
  coverUserId: "kumari",
  startsOn: "2026-12-22",
  endsOn: "2026-12-28",
  branchIds: ["b1", "b2"],
  ...extra,
});

describe("ApprovalCoverService.create", () => {
  it("hands approvals at the owner's branches to their manager, for whole pharmacy days", async () => {
    const { service, created, audit, tx } = setup();
    const view = await service.create(owner, dto({ reason: "Travelling" }), NOW);
    expect(created[0]).toMatchObject({
      tenantId: "t1",
      grantorUserId: "owner",
      coverUserId: "kumari",
      // Start of 22 Dec and of 29 Dec in Colombo.
      startsAt: new Date("2026-12-21T18:30:00Z"),
      endsAt: new Date("2026-12-28T18:30:00Z"),
      reason: "Travelling",
    });
    expect(view).toMatchObject({
      startsOn: "2026-12-22",
      endsOn: "2026-12-28",
      state: "upcoming",
      cover: { id: "kumari", name: "Kumari" },
      branches: [
        { id: "b1", name: "Kandy" },
        { id: "b2", name: "Matale" },
      ],
    });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ eventName: "approval_cover.created" }),
      tx,
    );
    expect(tx.notification.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ recipientUserId: "kumari" }) }),
    );
  });

  it("is for owners, and never to yourself", async () => {
    const { service } = setup();
    const manager = { ...owner, branchRoles: [{ branchId: "b1", role: RoleName.manager }] };
    await expect(service.create(manager, dto(), NOW)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.create(owner, dto({ coverUserId: "owner" }), NOW)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it("checks the dates", async () => {
    const { service } = setup();
    await expect(service.create(owner, dto({ startsOn: "2026-12-19" }), NOW)).rejects.toThrow(
      "Cover can't start in the past.",
    );
    await expect(
      service.create(owner, dto({ startsOn: "2026-12-28", endsOn: "2026-12-22" }), NOW),
    ).rejects.toThrow("The last day is before the first.");
    await expect(service.create(owner, dto({ endsOn: "2027-02-01" }), NOW)).rejects.toThrow(
      "Cover can last at most 31 days.",
    );
    await expect(
      service.create(owner, dto({ startsOn: "2027-06-01", endsOn: "2027-06-02" }), NOW),
    ).rejects.toThrow("Cover can start at most 90 days ahead.");
    await expect(service.create(owner, dto({ endsOn: "2026-02-30" }), NOW)).rejects.toThrow(
      "Pick real dates.",
    );
  });

  it("only at the owner's own branches, to a manager of each", async () => {
    const elsewhere = setup();
    await expect(
      elsewhere.service.create(owner, dto({ branchIds: ["b9"] }), NOW),
    ).rejects.toBeInstanceOf(ForbiddenException);
    const partly = setup({ managerAt: ["b1"] });
    await expect(partly.service.create(owner, dto(), NOW)).rejects.toThrow(
      "Kumari isn't a manager at Matale. Cover only goes to a manager of each branch.",
    );
    const gone = setup();
    gone.prisma.appUser.findFirst.mockResolvedValue(null);
    await expect(gone.service.create(owner, dto(), NOW)).rejects.toBeInstanceOf(NotFoundException);
  });

  it("refuses a second cover on the same days", async () => {
    const { service, created } = setup({ overlap: true });
    await expect(service.create(owner, dto(), NOW)).rejects.toBeInstanceOf(ConflictException);
    expect(created).toHaveLength(0);
  });

  it("checks for overlap inside the write, after locking the owner's covers (review on #503)", async () => {
    const { service, tx, order } = setup();
    await service.create(owner, dto(), NOW);
    expect(order).toEqual(["lock", "overlap check"]);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    const lockKey = (tx.$executeRaw.mock.calls[0] as unknown[]).slice(1);
    expect(lockKey).toEqual(["approval-cover:t1:owner"]);
    expect(tx.approvalCover.create).toHaveBeenCalledTimes(1);
  });
});

describe("ApprovalCoverService.end", () => {
  const running = {
    id: "c1",
    tenantId: "t1",
    grantorUserId: "owner",
    coverUserId: "kumari",
    startsAt: new Date("2026-12-19T18:30:00Z"),
    endsAt: new Date("2026-12-26T18:30:00Z"),
    reason: null,
    revokedAt: null,
    branches: [{ branchId: "b1" }],
  };

  it("ends a running cover early, audited", async () => {
    const { service, prisma, tx, audit } = setup();
    prisma.approvalCover.findFirst.mockResolvedValue(running);
    tx.approvalCover.findFirstOrThrow.mockResolvedValue({ ...running, revokedAt: NOW });
    const view = await service.end(owner, "c1", NOW);
    expect(tx.approvalCover.updateMany).toHaveBeenCalledWith({
      where: { id: "c1", tenantId: "t1", revokedAt: null },
      data: { revokedAt: NOW, revokedBy: "owner" },
    });
    expect(view.state).toBe("ended");
    expect(view.endedEarlyAt).toBe(NOW.toISOString());
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ eventName: "approval_cover.ended" }), tx);
  });

  it("refuses one that already ended", async () => {
    const { service, prisma } = setup();
    prisma.approvalCover.findFirst.mockResolvedValue({ ...running, revokedAt: NOW });
    await expect(service.end(owner, "c1", NOW)).rejects.toBeInstanceOf(ConflictException);
  });
});
