import { RoleName } from "@prisma/client";
import { OfflineCounterCardService } from "../../src/terminals/offline-counter-card.service";
import { TerminalEnrollmentService } from "../../src/terminals/terminal-enrollment.service";
import {
  access,
  audit,
  counter,
  prisma,
  proofs,
  trust,
  type Counter,
} from "./offline-counter.kit";

/**
 * W6 #68 Phase C: the offline-counter card against PostgreSQL, on a nominated counter holding a
 * real issued grant with the cashier and the manager prepared (the offline-counter kit).
 */
const card = new OfflineCounterCardService(prisma as never, access);
const enrollments = new TerminalEnrollmentService(
  prisma as never,
  access,
  trust,
  proofs,
  audit,
);

afterAll(() => prisma.$disconnect());

/** The manager's open staff session on the counter (the kit leaves one open), for check-ins. */
async function session(c: Counter) {
  const open = await prisma.terminalStaffSession.findFirstOrThrow({
    where: {
      tenantId: c.fx.tenantId,
      enrollmentId: c.identity.enrollmentId,
      staffUserId: c.manager.userId,
      closedAt: null,
    },
  });
  return open.id;
}

describe("offline-counter card (W6 #68 Phase C)", () => {
  it("says there is no offline counter at a branch without one", async () => {
    const c = await counter();
    await prisma.userBranchRole.create({
      data: {
        tenantId: c.fx.tenantId,
        branchId: c.fx.otherBranchId,
        userId: c.fx.ownerId,
        role: RoleName.owner,
      },
    });
    expect(await card.view(c.owner, c.fx.otherBranchId)).toEqual({
      counter: null,
    });
  });

  it("shows the newest permission, its snapshot and who can sign in offline", async () => {
    const c = await counter();
    const view = (await card.view(c.owner, c.fx.mainBranchId)).counter!;
    expect(view).toMatchObject({
      enrollmentId: c.identity.enrollmentId,
      counterLabel: "Front",
      computerLabel: "PC",
      disabled: false,
      grant: {
        version: c.grant.grantVersion,
        issuedAt: c.grant.issuedAt,
        expiresAt: c.grant.expiresAt,
        externalCardAllowed: false,
      },
      snapshotGeneratedAt: c.snapshot.generatedAt,
      health: null,
    });
    const byId = new Map(view.staff.map((s) => [s.staffUserId, s]));
    expect(byId.get(c.cashier.userId)).toMatchObject({
      inGrant: true,
      state: "ready",
    });
    expect(byId.get(c.manager.userId)).toMatchObject({
      inGrant: true,
      state: "ready",
    });
    expect(
      byId.get(c.manager.userId)!.offlineManagerActions.length,
    ).toBeGreaterThan(0);
    expect(byId.get(c.cashier.userId)!.name).toBeTruthy();
  });

  it("flags someone who changed their PIN since signing in on the counter", async () => {
    const c = await counter();
    await prisma.appUser.update({
      where: { id: c.cashier.userId },
      data: { posPinVersion: 2 },
    });
    const staff = (await card.view(c.owner, c.fx.mainBranchId)).counter!.staff;
    expect(staff.find((s) => s.staffUserId === c.cashier.userId)).toMatchObject(
      {
        inGrant: true,
        state: "pin_changed",
      },
    );
    await prisma.appUser.update({
      where: { id: c.cashier.userId },
      data: { posPinHash: null },
    });
    expect(
      (await card.view(c.owner, c.fx.mainBranchId)).counter!.staff.find(
        (s) => s.staffUserId === c.cashier.userId,
      )!.state,
    ).toBe("no_pin");
  });

  it("shows what the counter last reported about itself, and keeps it across an older check-in", async () => {
    const c = await counter();
    const workSessionId = await session(c);
    const health = {
      freeDiskBytes: 600 * 1024 ** 2,
      clock: { trusted: true, anchoredAt: Date.now() - 60_000 },
      lastBackupAt: Date.now() - 3_600_000,
      backupFailures: 0,
      undeliveredSupportRecords: 3,
      unresolvedCardPayments: 1,
    };
    await enrollments.checkIn(
      c.manager,
      c.fx.mainBranchId,
      workSessionId,
      "1.5.1",
      health,
    );
    const first = (await card.view(c.owner, c.fx.mainBranchId)).counter!
      .health!;
    expect(first).toMatchObject(health);
    // A desktop that sends no health leaves the last report, with its own time.
    await enrollments.checkIn(
      c.manager,
      c.fx.mainBranchId,
      workSessionId,
      "1.5.1",
    );
    expect(
      (await card.view(c.owner, c.fx.mainBranchId)).counter!.health,
    ).toEqual(first);
    await expect(
      enrollments.checkIn(
        c.manager,
        c.fx.mainBranchId,
        workSessionId,
        "1.5.1",
        {
          ...health,
          extra: 1,
        },
      ),
    ).rejects.toMatchObject({ response: { code: "INVALID_COMMAND" } });
  });

  it("says someone prepared after the permission was issued joins at the next renewal", async () => {
    const c = await counter();
    await prisma.appUser.update({
      where: { id: c.owner.userId },
      data: { posPinHash: "prepared-in-test", posPinVersion: 1 },
    });
    await prisma.terminalStaffPreparation.create({
      data: { ...c.identity, staffUserId: c.owner.userId, pinVersion: 1 },
    });
    expect(
      (await card.view(c.owner, c.fx.mainBranchId)).counter!.staff.find(
        (s) => s.staffUserId === c.owner.userId,
      ),
    ).toMatchObject({ inGrant: false, state: "next_renewal", offlineManagerActions: [] });
  });

  it("marks a nominated computer whose key was revoked", async () => {
    const c = await counter();
    await prisma.$transaction((tx) =>
      trust.revokeEnrollment(
        tx,
        c.owner,
        c.fx.mainBranchId,
        c.identity.enrollmentId,
        "Lost",
      ),
    );
    expect(
      (await card.view(c.owner, c.fx.mainBranchId)).counter!.disabled,
    ).toBe(true);
  });
});
