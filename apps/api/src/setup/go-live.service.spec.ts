import { ConflictException } from "@nestjs/common";
import { GoLiveService } from "./go-live.service";

const user = {
  userId: "u1",
  tenantId: "t1",
  email: "o@x.test",
  fullName: "Owner",
  branchRoles: [{ branchId: "b1", role: "owner" }],
  authMethod: "cookie",
} as never;

function setup(opts: {
  ready?: boolean;
  counters?: number;
  testReceipt?: boolean;
  staff?: boolean;
  offline?: boolean;
  pharmacist?: boolean;
  online?: number;
  state?: "not_live" | "live";
  email?: string;
}) {
  const readiness = {
    get: jest.fn().mockResolvedValue({
      readyForSales: opts.ready ?? true,
      completedCount: opts.ready === false ? 10 : 12,
      totalCount: 12,
      desktopSetup: {
        enrolledCounters: opts.counters ?? 2,
        staffPrepared: opts.staff ?? true,
        testReceipt: opts.testReceipt ?? true,
        offlineCounterChosen: opts.offline ?? true,
      },
      tasks: [{ key: "opening_inventory", complete: true, href: "/inventory" }],
    }),
  };
  const rollout = {
    get: jest.fn().mockResolvedValue({
      state: opts.state ?? "not_live",
      liveSince: null,
      canGoLive: true,
    }),
    goLive: jest.fn().mockResolvedValue({}),
  };
  const prisma = {
    branch: {
      findFirstOrThrow: jest.fn().mockResolvedValue({
        id: "b1",
        name: "Nugegoda",
        timezone: "Asia/Colombo",
      }),
    },
    terminalCheckIn: { count: jest.fn().mockResolvedValue(opts.online ?? 2) },
    pharmacistRegistration: {
      findFirst: jest.fn().mockResolvedValue(
        opts.pharmacist === false
          ? null
          : {
              slmcNumber: "SLMC-30214",
              expiresOn: new Date("2028-03-31T00:00:00Z"),
              membership: { user: { fullName: "Dr. Anjali Fernando" } },
            },
      ),
    },
  };
  const service = new GoLiveService(
    prisma as never,
    readiness as never,
    { get: () => rollout } as never,
    { get: () => opts.email ?? "console" } as never,
  );
  return { service, rollout, prisma };
}

describe("GoLiveService", () => {
  it("passes when every must-pass check does, whatever the good-to-have rows say", async () => {
    const { service } = setup({ online: 0, offline: false });
    const report = await service.report(user, "b1");
    expect(report.mustPass.every((r) => r.status === "passed")).toBe(true);
    expect(report.goodToHave.map((r) => r.status)).toEqual([
      "warn",
      "warn",
      "warn",
    ]);
    expect(report.canGoLive).toBe(true);
    expect(report.mustPass.find((r) => r.key === "pharmacist")?.detail).toBe(
      "Dr. Anjali Fernando · SLMC 30214 valid to 2028",
    );
  });

  it("blocks without a registered pharmacist, and points to where to record one", async () => {
    const { service } = setup({ pharmacist: false });
    const report = await service.report(user, "b1");
    expect(report.canGoLive).toBe(false);
    expect(report.mustPass.find((r) => r.key === "pharmacist")).toMatchObject({
      status: "missing",
      href: "/users/registrations",
    });
  });

  it("counts setup steps still to do", async () => {
    const { service } = setup({ ready: false });
    const row = (await service.report(user, "b1")).mustPass[0];
    expect(row).toMatchObject({
      status: "missing",
      detail: "2 required steps still to do",
    });
  });

  it("says email is set up only when email really goes out", async () => {
    const { service } = setup({ email: "resend" });
    const email = (await service.report(user, "b1")).goodToHave.find(
      (r) => r.key === "email",
    );
    expect(email).toMatchObject({ status: "passed", label: "Email is set up" });
  });

  it("re-checks before switching, and refuses when something must still pass", async () => {
    const blocked = setup({ testReceipt: false });
    await expect(blocked.service.goLive(user, "b1")).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(blocked.rollout.goLive).not.toHaveBeenCalled();

    const ok = setup({});
    await ok.service.goLive(user, "b1");
    expect(ok.rollout.goLive).toHaveBeenCalledWith(user, "b1");
  });

  it("refuses a branch that is already live", async () => {
    const { service, rollout } = setup({ state: "live" });
    await expect(service.goLive(user, "b1")).rejects.toThrow("already live");
    expect(rollout.goLive).not.toHaveBeenCalled();
  });
});
