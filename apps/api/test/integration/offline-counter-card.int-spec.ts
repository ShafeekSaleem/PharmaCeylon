import { randomUUID } from "node:crypto";
import { RoleName } from "@prisma/client";
import {
  acceptedJournalState,
  issueOfflineAuthority,
} from "../../src/terminals/offline-authority-issuance";
import { OfflineCounterCardService } from "../../src/terminals/offline-counter-card.service";
import { TerminalEnrollmentService } from "../../src/terminals/terminal-enrollment.service";
import {
  access,
  audit,
  counter,
  prisma,
  proofs,
  signer,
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
    ).toMatchObject({
      inGrant: false,
      state: "next_renewal",
      offlineManagerActions: [],
    });
  });

  it("is for branch management only", async () => {
    const c = await counter();
    await expect(card.view(c.cashier, c.fx.mainBranchId)).rejects.toMatchObject(
      {
        response: { code: "PERMISSION_DENIED" },
      },
    );
  });

  it("shows the newest of several permissions", async () => {
    const c = await counter();
    const renewed = await issueOfflineAuthority(prisma as never, access, {
      signer,
      defaultVatRatePercent: 18,
      authenticate: async () => ({
        identity: c.identity,
        commandId: randomUUID(),
      }),
      readState: acceptedJournalState,
    });
    expect(renewed.grant.payload.grantVersion).toBeGreaterThan(
      c.grant.grantVersion,
    );
    expect(
      (await card.view(c.owner, c.fx.mainBranchId)).counter!.grant,
    ).toMatchObject({
      version: renewed.grant.payload.grantVersion,
      expiresAt: renewed.grant.payload.expiresAt,
    });
  });

  it("tells ready from next_renewal by the PIN version the permission vouches for", async () => {
    const c = await counter();
    // The cashier changed their PIN and signed in on the counter again: prepared at version 2,
    // while the permission issued earlier still vouches for version 1.
    await prisma.appUser.update({
      where: { id: c.cashier.userId },
      data: { posPinVersion: 2 },
    });
    await prisma.terminalStaffPreparation.updateMany({
      where: {
        tenantId: c.fx.tenantId,
        enrollmentId: c.identity.enrollmentId,
        staffUserId: c.cashier.userId,
      },
      data: { pinVersion: 2 },
    });
    const staff = (await card.view(c.owner, c.fx.mainBranchId)).counter!.staff;
    expect(staff.find((s) => s.staffUserId === c.cashier.userId)).toMatchObject(
      {
        inGrant: true,
        state: "next_renewal",
      },
    );
    expect(staff.find((s) => s.staffUserId === c.manager.userId)!.state).toBe(
      "ready",
    );
  });

  it("keeps the newest health report when a later check-in brings another", async () => {
    const c = await counter();
    const workSessionId = await session(c);
    const report = (freeDiskBytes: number) => ({
      freeDiskBytes,
      clock: { trusted: true, anchoredAt: Date.now() - 60_000 },
      lastBackupAt: null,
      backupFailures: 0,
      undeliveredSupportRecords: 0,
      unresolvedCardPayments: 0,
    });
    await enrollments.checkIn(
      c.manager,
      c.fx.mainBranchId,
      workSessionId,
      "1.5.1",
      report(5 * 1024 ** 3),
    );
    const first = (await card.view(c.owner, c.fx.mainBranchId)).counter!
      .health!;
    await enrollments.checkIn(
      c.manager,
      c.fx.mainBranchId,
      workSessionId,
      "1.5.1",
      report(1024 ** 2),
    );
    const second = (await card.view(c.owner, c.fx.mainBranchId)).counter!
      .health!;
    expect(second.freeDiskBytes).toBe(1024 ** 2);
    expect(second.reportedAt).toBeGreaterThanOrEqual(first.reportedAt);
  });

  it("marks a nominated computer that was retired", async () => {
    const c = await counter();
    await prisma.$transaction((tx) =>
      trust.retireTerminal(
        tx,
        c.owner,
        c.fx.mainBranchId,
        c.identity.terminalId,
        "Replaced",
      ),
    );
    expect(
      (await card.view(c.owner, c.fx.mainBranchId)).counter!.disabled,
    ).toBe(true);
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
