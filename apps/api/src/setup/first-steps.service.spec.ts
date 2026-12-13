import { BadRequestException } from "@nestjs/common";
import { FirstStepsService } from "./first-steps.service";

function setup(options: {
  roles: string[];
  firstSteps?: unknown;
  joinedAt?: Date;
  enrolled?: number;
  openingStockConfirmedAt?: Date | null;
  registration?: { slmcNumber: string; expiresOn: Date } | null;
}) {
  const tx = {
    $queryRaw: jest
      .fn()
      .mockResolvedValue([{ first_steps: options.firstSteps ?? null }]),
    tenantMembership: { update: jest.fn() },
  };
  const prisma = {
    userBranchRole: {
      findMany: jest
        .fn()
        .mockResolvedValue(options.roles.map((role) => ({ role }))),
    },
    tenantMembership: {
      findUnique: jest
        .fn()
        .mockResolvedValue({
          firstSteps: options.firstSteps ?? null,
          joinedAt: options.joinedAt ?? new Date(),
        }),
    },
    branch: {
      findFirst: jest.fn().mockResolvedValue({
        name: "Nugegoda",
        timezone: "Asia/Colombo",
        plannedCounterCount: 3,
        openingStockConfirmedAt: options.openingStockConfirmedAt ?? null,
      }),
    },
    appUser: {
      findUnique: jest.fn().mockResolvedValue({ fullName: "Sanduni Fernando" }),
      findMany: jest.fn().mockResolvedValue([]),
    },
    terminalEnrollment: {
      count: jest.fn().mockResolvedValue(options.enrolled ?? 1),
    },
    terminalCounter: { count: jest.fn().mockResolvedValue(3) },
    terminalStaffPreparation: { findMany: jest.fn().mockResolvedValue([]) },
    terminalTestReceipt: { count: jest.fn().mockResolvedValue(0) },
    pharmacistRegistration: {
      findFirst: jest.fn().mockResolvedValue(options.registration ?? null),
    },
    $transaction: jest.fn((fn: (client: typeof tx) => unknown) => fn(tx)),
  };
  return { service: new FirstStepsService(prisma as never), prisma, tx };
}

describe("FirstStepsService", () => {
  it("gives owners nothing; they keep Get started", async () => {
    const { service } = setup({ roles: ["owner", "manager"] });
    expect(await service.get("t", "b", "u")).toBeNull();
  });

  it("is only for people who joined in the last 30 days", async () => {
    const { service } = setup({
      roles: ["manager"],
      joinedAt: new Date(Date.now() - 31 * 86_400_000),
    });
    expect(await service.get("t", "b", "u")).toBeNull();
  });

  it("gives a manager their first week, done from records", async () => {
    const { service } = setup({ roles: ["manager"], enrolled: 1 });
    const view = await service.get("t", "b", "u");
    expect(view?.title).toBe("Sanduni, here is your first week");
    expect(view?.steps.map((s) => [s.key, s.state, s.detail])).toEqual([
      ["password", "done", "Done when you accepted the invite"],
      ["counters", "now", "1 of 3 ready · needs you at each computer"],
      ["opening_stock", "todo", "Spot-check your fast movers"],
      [
        "approvals",
        "todo",
        "Refunds, price changes and orders that wait for you",
      ],
    ]);
  });

  it("counts a step as done once it was opened", async () => {
    const { service } = setup({
      roles: ["manager"],
      enrolled: 3,
      openingStockConfirmedAt: new Date(),
      firstSteps: { seen: ["approvals"] },
    });
    const view = await service.get("t", "b", "u");
    expect(view?.complete).toBe(true);
  });

  it("shows a pharmacist's SLMC registration", async () => {
    const { service } = setup({
      roles: ["pharmacist"],
      registration: {
        slmcNumber: "30214",
        expiresOn: new Date("2028-03-31T00:00:00Z"),
      },
    });
    const view = await service.get("t", "b", "u");
    expect(view?.steps[0]).toEqual(
      expect.objectContaining({
        state: "done",
        detail: "30214 · valid to 31 Mar 2028",
      }),
    );
    expect(view?.steps[1]).toEqual(
      expect.objectContaining({ key: "pin", state: "now" }),
    );
  });

  it("records an opened step and refuses unknown ones", async () => {
    const { service, tx } = setup({ roles: ["manager"] });
    await service.markSeen("t", "b", "u", "approvals");
    expect(tx.tenantMembership.update.mock.calls[0][0].data.firstSteps).toEqual(
      {
        seen: ["approvals"],
      },
    );
    await expect(
      service.markSeen("t", "b", "u", "anything"),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("hides the list for this person", async () => {
    const { service, tx } = setup({ roles: ["cashier"] });
    await service.setHidden("t", "b", "u", true);
    expect(tx.tenantMembership.update.mock.calls[0][0].data.firstSteps).toEqual(
      expect.objectContaining({ hiddenAt: expect.any(String) }),
    );
  });
});
