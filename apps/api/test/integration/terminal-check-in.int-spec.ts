import { randomUUID } from "node:crypto";
import { Prisma, RoleName } from "@prisma/client";
import type {
  LocalAttendanceAttestation,
  TerminalEnrollmentCommand,
  TerminalSessionCommand,
} from "@pharmaceylon/shared";
import { AuditService } from "../../src/audit/audit.service";
import { AccessService } from "../../src/security/access.service";
import type { RequestUser } from "../../src/security/interfaces/authenticated-request.interface";
import { AttendanceProofsService } from "../../src/terminals/attendance-proofs.service";
import { LocalAttendanceVerifier } from "../../src/terminals/local-attendance.verifier";
import { TerminalEnrollmentService } from "../../src/terminals/terminal-enrollment.service";
import { TerminalTrustService } from "../../src/terminals/terminal-trust.service";
import { boundedCanonical, sha256 } from "../../src/terminals/terminal-wire";
import { terminalDevice } from "../fixtures/terminal-device";
import {
  createPrisma,
  createTenant,
  openTestShift,
  type TenantFixture,
} from "./fixtures";

/**
 * W6 #68 Phase B: a counter's check-in (last seen, app version) through a real enrolled key and
 * staff session, and what Settings → Counters then reads, against PostgreSQL. The enrollment row
 * is immutable (trigger), so this also proves the check-in never writes to it.
 */
const prisma = createPrisma();
const audit = new AuditService(prisma as never);
const access = new AccessService(prisma as never, {} as never);
const trust = new TerminalTrustService(
  access,
  audit,
  new LocalAttendanceVerifier(),
);
const proofs = new AttendanceProofsService(prisma as never, access);
const enrollments = new TerminalEnrollmentService(
  prisma as never,
  access,
  trust,
  proofs,
  audit,
);
const tx = <T>(run: (client: Prisma.TransactionClient) => Promise<T>) =>
  prisma.$transaction(run, { timeout: 15_000 });

let fx: TenantFixture;
let owner: RequestUser;
let manager: RequestUser;

const user = (userId: string): RequestUser => ({
  userId,
  tenantId: fx.tenantId,
  tokenVersion: 0,
  email: "t@example.test",
  fullName: "T",
  authMethod: "bearer",
  branchRoles: [],
});

function attest(
  challenge: TerminalEnrollmentCommand | TerminalSessionCommand,
  purpose: LocalAttendanceAttestation["purpose"],
  actor: RequestUser,
): LocalAttendanceAttestation {
  const counter =
    challenge.kind === "terminal_enrollment"
      ? { registerId: challenge.registerId, tillId: challenge.tillId }
      : {
          registerId: challenge.session.registerId,
          tillId: challenge.session.tillId,
        };
  return {
    contractVersion: 1,
    kind: "local_attendance",
    proofId: randomUUID(),
    purpose,
    identity: challenge.identity,
    actorUserId: actor.userId,
    ...counter,
    payloadDigest: sha256(boundedCanonical(challenge)),
    windowsSession: { sessionId: 1, protocol: "console", remoteSession: false },
    appVersion: "0.0.1",
    observedAt: Date.now(),
  };
}

/** An enrolled counter with the manager signed in there. */
async function signedInCounter(label: string) {
  const device = terminalDevice();
  const proof = (a: LocalAttendanceAttestation, actor: RequestUser) =>
    proofs.record(
      actor,
      fx.mainBranchId,
      device.sign(a, a.identity.keyId, "attendance"),
    );
  const register = await tx((c) =>
    trust.createCounter(c, owner, fx.mainBranchId, label),
  );
  const challenge = await tx((c) =>
    trust.beginEnrollment(c, owner, fx.mainBranchId, {
      registerId: register.id,
      keyId: randomUUID(),
      publicKeyHex: device.publicKeyHex,
      label: `${label} PC`,
    }),
  );
  const ep = await proof(attest(challenge, "enrollment", owner), owner);
  const identity = await tx((c) =>
    trust.finishEnrollment(
      c,
      owner,
      fx.mainBranchId,
      device.sign(challenge, challenge.identity.keyId),
      ep.proofId,
    ),
  );
  const session = await tx((c) =>
    trust.beginSession(c, manager, fx.mainBranchId, identity),
  );
  const sp = await proof(attest(session, "session", manager), manager);
  const { workSessionId } = await tx((c) =>
    trust.finishSession(
      c,
      manager,
      fx.mainBranchId,
      device.sign(session, identity.keyId),
      sp.proofId,
    ),
  );
  return { registerId: register.id, identity, workSessionId };
}

const listed = async (registerId: string) =>
  (await enrollments.listCounters(owner, fx.mainBranchId)).find(
    (c) => c.registerId === registerId,
  )!;

beforeAll(async () => {
  fx = await createTenant(prisma, "check-in");
  owner = user(fx.ownerId);
  manager = user(fx.managerId);
  await prisma.userBranchRole.createMany({
    data: [
      {
        tenantId: fx.tenantId,
        branchId: fx.mainBranchId,
        userId: fx.ownerId,
        role: RoleName.owner,
      },
      {
        tenantId: fx.tenantId,
        branchId: fx.mainBranchId,
        userId: fx.managerId,
        role: RoleName.manager,
      },
    ],
  });
});

afterAll(() => prisma.$disconnect());

describe("counter check-in (W6 #68 Phase B)", () => {
  it("shows nothing until the computer checks in, then its time and version", async () => {
    const c = await signedInCounter("Front");
    expect((await listed(c.registerId)).terminal).toMatchObject({
      lastSeenAt: null,
      appVersion: null,
      hasOpenSession: true,
    });

    const before = Date.now();
    await enrollments.checkIn(
      manager,
      fx.mainBranchId,
      c.workSessionId,
      "1.4.2",
    );
    const first = (await listed(c.registerId)).terminal!;
    expect(first.appVersion).toBe("1.4.2");
    expect(first.lastSeenAt).toBeGreaterThanOrEqual(before - 1_000);

    // The next check-in overwrites the one row: an upgrade shows at once.
    await enrollments.checkIn(
      manager,
      fx.mainBranchId,
      c.workSessionId,
      "1.5.0",
    );
    const second = (await listed(c.registerId)).terminal!;
    expect(second.appVersion).toBe("1.5.0");
    expect(second.lastSeenAt).toBeGreaterThanOrEqual(first.lastSeenAt!);
    expect(
      await prisma.terminalCheckIn.count({
        where: { tenantId: fx.tenantId, enrollmentId: c.identity.enrollmentId },
      }),
    ).toBe(1);
  });

  it("refuses a check-in from someone else's session or a closed one", async () => {
    const c = await signedInCounter("Side");
    await expect(
      enrollments.checkIn(owner, fx.mainBranchId, c.workSessionId, "1.4.2"),
    ).rejects.toMatchObject({ response: { code: "SESSION_INVALID" } });

    await enrollments.endSession(manager, fx.mainBranchId, c.workSessionId);
    await expect(
      enrollments.checkIn(manager, fx.mainBranchId, c.workSessionId, "1.4.2"),
    ).rejects.toMatchObject({ response: { code: "SESSION_INVALID" } });
    const after = (await listed(c.registerId)).terminal!;
    expect(after.lastSeenAt).toBeNull();
    // Nobody is signed in now, so the page won't expect it to check in.
    expect(after.hasOpenSession).toBe(false);
  });

  it("names the open shift, who opened it and when", async () => {
    const c = await signedInCounter("Back");
    expect((await listed(c.registerId)).openShift).toBeNull();
    const shiftId = await openTestShift(prisma, fx.tenantId, c.workSessionId);
    const shift = await prisma.tillShift.findUniqueOrThrow({
      where: { id: shiftId },
    });
    const manager = await prisma.appUser.findUniqueOrThrow({
      where: { id: fx.managerId },
    });

    const view = await listed(c.registerId);
    expect(view.hasOpenShift).toBe(true);
    expect(view.openShift).toEqual({
      shiftId,
      shiftNumber: shift.shiftNumber,
      openedAt: shift.openedAt.getTime(),
      staffUserId: fx.managerId,
      staffName: manager.fullName,
    });
  });
});
