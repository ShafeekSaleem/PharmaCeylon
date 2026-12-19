import { RoleName } from "@prisma/client";
import { OwnerDigestSchedulerService } from "./digest-scheduler.service";

jest.mock("../../notifications/notification-members", () => ({
  activeMemberIds: jest.fn(async (_db: unknown, _tenant: string, ids: string[]) => new Set(ids)),
}));

// 2026-12-19 07:45 in Colombo.
const MORNING = new Date("2026-12-19T02:15:00Z");
// 2026-12-19 22:05 in Colombo.
const EVENING = new Date("2026-12-19T16:35:00Z");

function setup(preferences: object[] = []) {
  const prisma = {
    session: {
      findMany: jest.fn().mockResolvedValue([
        { tenantId: "t1", userId: "owner" },
        { tenantId: "t1", userId: "manager" },
      ]),
    },
    userBranchRole: {
      findMany: jest.fn().mockResolvedValue([
        { tenantId: "t1", userId: "owner" },
        { tenantId: "t1", userId: "manager" },
      ]),
    },
    tenant: { findUnique: jest.fn().mockResolvedValue({ timezone: "Asia/Colombo", isActive: true }) },
    notificationPreference: { findMany: jest.fn().mockResolvedValue(preferences) },
    notification: {
      createMany: jest.fn(async ({ data }: { data: unknown[]; skipDuplicates?: boolean }) => ({ count: data.length })),
    },
  };
  const service = new OwnerDigestSchedulerService(prisma as never, { get: () => undefined } as never);
  return { prisma, service };
}

describe("OwnerDigestSchedulerService", () => {
  it("is off under Jest unless an interval is set", () => {
    expect(setup().service.intervalMs()).toBe(0);
  });

  it("asks only for owners and managers with a phone signed in", async () => {
    const { service, prisma } = setup();
    await service.run({ now: MORNING });
    expect(prisma.session.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ client: "phone", revokedAt: null }) }),
    );
    expect(prisma.userBranchRole.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ role: { in: [RoleName.owner, RoleName.manager] } }),
      }),
    );
  });

  it("makes the morning summary once per person, claimed by its key", async () => {
    const { service, prisma } = setup();
    expect(await service.run({ now: MORNING })).toBe(2);
    const { data, skipDuplicates } = prisma.notification.createMany.mock.calls[0][0];
    expect(skipDuplicates).toBe(true);
    expect(data).toEqual([
      expect.objectContaining({
        recipientUserId: "owner",
        dedupeKey: "phone-digest:morning:2026-12-18",
        metadata: { digest: "morning", date: "2026-12-18" },
        source: "phone_digest",
        requiresAction: false,
        branchId: null,
      }),
      expect.objectContaining({ recipientUserId: "manager" }),
    ]);
  });

  it("follows each person's choices", async () => {
    const { service, prisma } = setup([
      { userId: "owner", pushEnabled: true, phoneMorningSummary: true, phoneCloseSummary: true, phoneCloseSummaryTime: "23:00" },
      { userId: "manager", pushEnabled: true, phoneMorningSummary: true, phoneCloseSummary: true, phoneCloseSummaryTime: "21:00" },
    ]);
    await service.run({ now: EVENING });
    const { data } = prisma.notification.createMany.mock.calls[0][0];
    expect(data).toEqual([
      expect.objectContaining({ recipientUserId: "manager", dedupeKey: "phone-digest:close:2026-12-19" }),
    ]);
  });

  it("skips people with push or the summary turned off", async () => {
    const { service, prisma } = setup([
      { userId: "owner", pushEnabled: false, phoneMorningSummary: true, phoneCloseSummary: true, phoneCloseSummaryTime: "22:00" },
      { userId: "manager", pushEnabled: true, phoneMorningSummary: false, phoneCloseSummary: true, phoneCloseSummaryTime: "22:00" },
    ]);
    expect(await service.run({ now: MORNING })).toBe(0);
    expect(prisma.notification.createMany).not.toHaveBeenCalled();
  });

  it("makes nothing when nobody has a phone signed in", async () => {
    const { service, prisma } = setup();
    prisma.session.findMany.mockResolvedValue([]);
    expect(await service.run({ now: MORNING })).toBe(0);
    expect(prisma.userBranchRole.findMany).not.toHaveBeenCalled();
  });
});
