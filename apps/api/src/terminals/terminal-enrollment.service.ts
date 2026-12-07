import { Injectable, NotFoundException, Optional } from "@nestjs/common";
import type {
  LocalAttendanceProofReceipt,
  TerminalCounterView,
  TerminalEnrollmentCommand,
  TerminalEnrollmentStatusView,
  TerminalHealthReport,
  TerminalIdentity,
  TerminalSessionCommand,
  WorkSessionIdentity,
} from "@pharmaceylon/shared";
import type { Prisma } from "@prisma/client";
import { AuditService } from "../audit/audit.service";
import { PrismaService } from "../prisma/prisma.service";
import { AccessService } from "../security/access.service";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { AttendanceProofsService } from "./attendance-proofs.service";
import { buildEnrollmentOfflineBackup } from "./enrollment-status.util";
import { LostDeviceAlerts } from "./lost-device-alerts.service";
import { parseHealthReport } from "./terminal-health";
import { TerminalTrustService } from "./terminal-trust.service";
import { denied, object, parseIdentity, text, uuid } from "./terminal-wire";

/** `{ envelope, attendanceProofId }` — exactly these keys, as the finish routes accept. */
function signedWithProof(raw: unknown) {
  const body = object(raw, ["envelope", "attendanceProofId"]);
  return { envelope: body.envelope, proofId: text(body.attendanceProofId) };
}

/**
 * P2 HTTP surface over P1's `TerminalTrustService`: counters, desktop enrollment and staff
 * sessions. Each call is one transaction; the trust service does every authority, challenge,
 * signature and attendance check. Enrollment and sessions bind no offline grant, nomination or
 * financial shift.
 */
@Injectable()
export class TerminalEnrollmentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly trust: TerminalTrustService,
    private readonly attendance: AttendanceProofsService,
    private readonly audit: AuditService,
    @Optional() private readonly lostAlerts?: LostDeviceAlerts,
  ) {}

  async listCounters(
    user: RequestUser,
    branchId: string,
    includeInactive = false,
  ): Promise<TerminalCounterView[]> {
    return this.prisma.$transaction(
      async (tx): Promise<TerminalCounterView[]> => {
        const access = await this.access.resolveLive(user, uuid(branchId), tx);
        if (!access.has("tenant.management")) denied("PERMISSION_DENIED");
        const counters = await tx.terminalCounter.findMany({
          where: {
            tenantId: user.tenantId,
            branchId,
            ...(includeInactive ? {} : { isActive: true }),
          },
          orderBy: [{ label: "asc" }, { id: "asc" }],
          include: {
            _count: {
              select: {
                terminals: true,
                sessions: true,
                shifts: true,
                enrollmentCodes: true,
              },
            },
            terminals: {
              where: { retiredAt: null },
              include: {
                enrollments: {
                  where: { revokedAt: null },
                  orderBy: { createdAt: "desc" },
                  take: 1,
                  include: {
                    checkIn: {
                      select: {
                        lastSeenAt: true,
                        appVersion: true,
                        health: true,
                        healthReportedAt: true,
                      },
                    },
                  },
                },
              },
            },
          },
        });
        // One open shift per till at most (partial unique index), so keying by counter is safe.
        const shifts = await tx.tillShift.findMany({
          where: { tenantId: user.tenantId, branchId, closedAt: null },
          select: {
            id: true,
            registerId: true,
            shiftNumber: true,
            openedAt: true,
            staffUserId: true,
          },
        });
        const staffIds = [...new Set(shifts.map((shift) => shift.staffUserId))];
        // tenant-scope: verified-parent — the membership filter scopes the accounts to this tenant.
        const staff = staffIds.length
          ? await tx.appUser.findMany({
              where: {
                id: { in: staffIds },
                tenantMemberships: { some: { tenantId: user.tenantId } },
              },
              select: { id: true, fullName: true },
            })
          : [];
        const names = new Map(
          staff.map((person) => [person.id, person.fullName]),
        );
        // Current keys with someone's staff session still open on them: only then is a silent
        // computer worth a warning, because a check-in needs a signed-in session to carry it.
        const currentKeys = counters.flatMap((counter) =>
          counter.terminals.flatMap((terminal) =>
            terminal.enrollments.map((e) => e.id),
          ),
        );
        const signedIn = new Set(
          currentKeys.length
            ? (
                await tx.terminalStaffSession.findMany({
                  where: {
                    tenantId: user.tenantId,
                    branchId,
                    enrollmentId: { in: currentKeys },
                    closedAt: null,
                  },
                  select: { enrollmentId: true },
                  distinct: ["enrollmentId"],
                })
              ).map((session) => session.enrollmentId)
            : [],
        );
        const openShifts = new Map(
          shifts.map((shift) => [
            shift.registerId,
            {
              shiftId: shift.id,
              shiftNumber: shift.shiftNumber,
              openedAt: shift.openedAt.getTime(),
              staffUserId: shift.staffUserId,
              staffName: names.get(shift.staffUserId) ?? null,
            },
          ]),
        );
        // W6 #68 lost-device reporting: for a computer whose key is gone, the newest revoked key,
        // who revoked it, and how long an offline permission it held still runs.
        const keyless = counters.flatMap((counter) =>
          counter.terminals
            .filter((t) => t.enrollments.length === 0)
            .map((t) => t.id),
        );
        const revokedRows = keyless.length
          ? await tx.terminalEnrollment.findMany({
              where: {
                tenantId: user.tenantId,
                branchId,
                terminalId: { in: keyless },
                revokedAt: { not: null },
              },
              orderBy: { revokedAt: "desc" },
              select: {
                id: true,
                terminalId: true,
                revokedAt: true,
                revocationReason: true,
              },
            })
          : [];
        const revokedByTerminal = new Map<
          string,
          (typeof revokedRows)[number]
        >();
        for (const row of revokedRows)
          if (!revokedByTerminal.has(row.terminalId))
            revokedByTerminal.set(row.terminalId, row);
        const revokedKeys = [...revokedByTerminal.values()].map(
          (row) => row.id,
        );
        const revocations = revokedKeys.length
          ? await tx.auditEvent.findMany({
              where: {
                tenantId: user.tenantId,
                eventName: "terminal.revoked",
                entityId: { in: revokedKeys },
              },
              select: { entityId: true, actorUserId: true },
            })
          : [];
        const revokerIds = [
          ...new Set(
            revocations.flatMap((e) => (e.actorUserId ? [e.actorUserId] : [])),
          ),
        ];
        // tenant-scope: verified-parent — the membership filter scopes the accounts to this tenant.
        const revokers = revokerIds.length
          ? await tx.appUser.findMany({
              where: {
                id: { in: revokerIds },
                tenantMemberships: { some: { tenantId: user.tenantId } },
              },
              select: { id: true, fullName: true },
            })
          : [];
        const revokerName = new Map(revokers.map((u) => [u.id, u.fullName]));
        const revokedBy = new Map(
          revocations.map((e) => [
            e.entityId,
            e.actorUserId ? (revokerName.get(e.actorUserId) ?? null) : null,
          ]),
        );
        // Newest offline permission per key, from the signed grants issued to it.
        const grantKeys = [...currentKeys, ...revokedKeys];
        const grantRows = grantKeys.length
          ? await tx.$queryRaw<
              { enrollment_id: string; expires_at: bigint | null }[]
            >`
              SELECT enrollment_id::text AS enrollment_id,
                     MAX(("grant" -> 'payload' ->> 'expiresAt')::bigint) AS expires_at
                FROM offline_authority_issuance
               WHERE tenant_id = ${user.tenantId}::uuid
                 AND branch_id = ${branchId}::uuid
                 AND enrollment_id = ANY(${grantKeys}::uuid[])
               GROUP BY enrollment_id`
          : [];
        const grantExpiry = new Map(
          grantRows.map((r) => [
            r.enrollment_id,
            r.expires_at === null ? null : Number(r.expires_at),
          ]),
        );
        const now = Date.now();

        const revokedKeyView = (
          row: (typeof revokedRows)[number] | undefined,
        ): NonNullable<TerminalCounterView["terminal"]>["revokedKey"] => {
          if (!row?.revokedAt) return null;
          const expires = grantExpiry.get(row.id) ?? null;
          return {
            enrollmentId: row.id,
            revokedAt: row.revokedAt.getTime(),
            reason: row.revocationReason,
            revokedByName: revokedBy.get(row.id) ?? null,
            offlineGrantExpiresAt:
              expires !== null && expires > now ? expires : null,
          };
        };
        return counters.map((counter) => {
          const terminal = counter.terminals[0] ?? null;
          const enrollment = terminal?.enrollments[0] ?? null;
          return {
            registerId: counter.id,
            tillId: counter.tillId,
            label: counter.label,
            isActive: counter.isActive,
            hasHistory: Object.values(counter._count).some((n) => n > 0),
            hasOpenShift: openShifts.has(counter.id),
            openShift: openShifts.get(counter.id) ?? null,
            terminal: terminal
              ? {
                  terminalId: terminal.id,
                  label: terminal.label,
                  enrollmentId: enrollment?.id ?? null,
                  enrolledAt: enrollment?.createdAt.getTime() ?? null,
                  lastSeenAt: enrollment?.checkIn?.lastSeenAt.getTime() ?? null,
                  appVersion: enrollment?.checkIn?.appVersion ?? null,
                  unsyncedSales: reportedUnsyncedSales(enrollment?.checkIn),
                  hasOpenSession: enrollment
                    ? signedIn.has(enrollment.id)
                    : false,
                  offlineGrantExpiresAt: enrollment
                    ? (grantExpiry.get(enrollment.id) ?? null)
                    : null,
                  revokedKey: revokedKeyView(
                    revokedByTerminal.get(terminal.id),
                  ),
                }
              : null,
          };
        });
      },
    );
  }

  async createCounter(
    user: RequestUser,
    branchId: string,
    label: string,
  ): Promise<TerminalCounterView> {
    const counter = await this.prisma.$transaction((tx) =>
      this.trust.createCounter(tx, user, branchId, label),
    );
    return {
      registerId: counter.id,
      tillId: counter.tillId,
      label: counter.label,
      isActive: counter.isActive,
      hasHistory: false,
      hasOpenShift: false,
      openShift: null,
      terminal: null,
    };
  }

  async updateCounter(
    user: RequestUser,
    branchId: string,
    registerId: string,
    changes: { label?: string; isActive?: boolean },
  ): Promise<TerminalCounterView> {
    const counter = await this.prisma.$transaction((tx) =>
      this.trust.updateCounter(tx, user, branchId, registerId, changes),
    );
    const all = await this.listCounters(user, branchId, true);
    return all.find((c) => c.registerId === counter.id)!;
  }

  async deleteCounter(
    user: RequestUser,
    branchId: string,
    registerId: string,
  ): Promise<void> {
    await this.prisma.$transaction((tx) =>
      this.trust.deleteCounter(tx, user, branchId, registerId),
    );
  }

  beginEnrollment(
    user: RequestUser,
    branchId: string,
    input: {
      registerId: string;
      keyId: string;
      publicKeyHex: string;
      label: string;
    },
  ): Promise<TerminalEnrollmentCommand> {
    return this.prisma.$transaction((tx) =>
      this.trust.beginEnrollment(tx, user, branchId, input),
    );
  }

  finishEnrollment(
    user: RequestUser,
    branchId: string,
    raw: unknown,
  ): Promise<TerminalIdentity> {
    const { envelope, proofId } = signedWithProof(raw);
    return this.prisma.$transaction((tx) =>
      this.trust.finishEnrollment(tx, user, branchId, envelope, proofId),
    );
  }

  /** Lets a desktop learn, at start-up or after an error, whether its enrollment still stands. */
  async enrollmentStatus(
    user: RequestUser,
    branchId: string,
    enrollmentId: string,
  ): Promise<TerminalEnrollmentStatusView> {
    return this.prisma.$transaction(
      async (tx): Promise<TerminalEnrollmentStatusView> => {
        await this.access.resolveLive(user, uuid(branchId), tx);
        const enrollment = await tx.terminalEnrollment.findFirst({
          where: { tenantId: user.tenantId, branchId, id: uuid(enrollmentId) },
          include: { terminal: true },
        });
        if (!enrollment) throw new NotFoundException("Enrollment not found.");
        const terminal = enrollment.terminal;
        let counterLabel: string | null = null;
        if (terminal.registerId !== null && terminal.tillId !== null) {
          const counter = await tx.terminalCounter.findFirst({
            where: {
              tenantId: user.tenantId,
              branchId,
              id: terminal.registerId,
              tillId: terminal.tillId,
            },
            select: { label: true },
          });
          counterLabel = counter?.label ?? null;
        }

        const nomination = await tx.offlineTerminalNomination.findUnique({
          where: { tenantId_branchId: { tenantId: user.tenantId, branchId } },
          select: {
            enrollmentId: true,
            authorizationId: true,
            activatedAt: true,
            activatedByUserId: true,
            version: true,
          },
        });
        const nominationVersion = nomination?.version ?? 0;

        const outstandingAuthorization =
          await tx.offlineTerminalAssignmentAuthorization.findFirst({
            where: {
              tenantId: user.tenantId,
              branchId,
              targetEnrollmentId: enrollment.id,
              status: "authorized",
              expectedNominationVersion: nominationVersion,
            },
            select: { authorizedAt: true, authorizedByUserId: true },
          });

        const nominationAuthorization =
          nomination?.enrollmentId === enrollment.id
            ? await tx.offlineTerminalAssignmentAuthorization.findFirst({
                where: {
                  tenantId: user.tenantId,
                  branchId,
                  id: nomination.authorizationId,
                  targetEnrollmentId: enrollment.id,
                  status: "consumed",
                },
                select: { authorizedAt: true, authorizedByUserId: true },
              })
            : null;

        // The last confirmed test receipt from this enrollment (go-live evidence), so the counter
        // can show it after a restart rather than only in the session that confirmed it.
        const lastTestReceipt = await tx.terminalTestReceipt.findFirst({
          where: {
            tenantId: user.tenantId,
            branchId,
            enrollmentId: enrollment.id,
          },
          orderBy: { confirmedAt: "desc" },
          select: { confirmedAt: true, confirmedBy: true, printerName: true },
        });

        const actorIds = [
          nomination?.activatedByUserId,
          nominationAuthorization?.authorizedByUserId,
          outstandingAuthorization?.authorizedByUserId,
          lastTestReceipt?.confirmedBy,
        ].filter((id): id is string => id !== undefined && id !== null);
        const names =
          actorIds.length === 0
            ? new Map<string, string>()
            : new Map(
                (
                  await tx.appUser.findMany({
                    where: {
                      tenantId: user.tenantId,
                      id: { in: [...new Set(actorIds)] },
                    },
                    select: { id: true, fullName: true },
                  })
                ).map((u) => [u.id, u.fullName] as const),
              );
        const fullName = (id: string) => names.get(id) ?? null;

        return {
          enrollmentId: enrollment.id,
          terminalId: enrollment.terminalId,
          registerId: terminal.registerId,
          tillId: terminal.tillId,
          label: terminal.label,
          counterLabel,
          status: terminal.retiredAt
            ? "retired"
            : enrollment.revokedAt
              ? "revoked"
              : "active",
          offlineBackup: buildEnrollmentOfflineBackup(
            enrollment.id,
            nomination,
            nominationAuthorization,
            outstandingAuthorization,
            fullName,
          ),
          lastTestReceipt: lastTestReceipt && {
            confirmedAt: lastTestReceipt.confirmedAt.getTime(),
            confirmedByName: fullName(lastTestReceipt.confirmedBy),
            printerName: lastTestReceipt.printerName,
          },
        };
      },
    );
  }

  beginSession(
    user: RequestUser,
    branchId: string,
    raw: unknown,
  ): Promise<TerminalSessionCommand> {
    const body = object(raw, ["identity"]);
    const identity = parseIdentity(body.identity);
    return this.prisma.$transaction((tx) =>
      this.trust.beginSession(tx, user, branchId, identity),
    );
  }

  finishSession(
    user: RequestUser,
    branchId: string,
    raw: unknown,
  ): Promise<WorkSessionIdentity> {
    const { envelope, proofId } = signedWithProof(raw);
    return this.prisma.$transaction((tx) =>
      this.trust.finishSession(tx, user, branchId, envelope, proofId),
    );
  }

  async endSession(
    user: RequestUser,
    branchId: string,
    workSessionId: string,
  ): Promise<void> {
    await this.prisma.$transaction((tx) =>
      this.trust.endSession(tx, user, branchId, workSessionId),
    );
  }

  async revokeEnrollment(
    user: RequestUser,
    branchId: string,
    enrollmentId: string,
    reason: string,
  ) {
    // Stored, audited and announced as the person wrote it, without stray spaces.
    const why = reason.trim();
    await this.prisma.$transaction(async (tx) => {
      const revoked = await this.trust.revokeEnrollment(
        tx,
        user,
        branchId,
        enrollmentId,
        why,
      );
      // W6 #68: the first time only, in the same transaction so it can't be lost; its own
      // savepoint means a failed alert never fails the revocation.
      if (revoked && this.lostAlerts)
        await this.lostAlerts.reported(
          tx,
          user.tenantId,
          branchId,
          enrollmentId,
          why,
          user.userId,
        );
    });
  }

  async retireTerminal(
    user: RequestUser,
    branchId: string,
    terminalId: string,
    reason: string,
  ) {
    await this.prisma.$transaction((tx) =>
      this.trust.retireTerminal(tx, user, branchId, terminalId, reason),
    );
  }

  /** Go-live evidence (D-W1): the signed-in person confirmed the test receipt printed here. */
  async recordTestReceipt(
    user: RequestUser,
    branchId: string,
    workSessionId: string,
    printerName: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const { identity, session } = await this.trust.requireOpenSession(
        tx,
        user,
        branchId,
        workSessionId,
      );
      const row = await tx.terminalTestReceipt.create({
        data: {
          tenantId: user.tenantId,
          branchId,
          terminalId: identity.terminalId,
          enrollmentId: identity.enrollmentId,
          keyId: identity.keyId,
          workSessionId: session.id,
          confirmedBy: user.userId,
          printerName: text(printerName, 260),
        },
      });
      await this.audit.log(
        {
          tenantId: user.tenantId,
          branchId,
          actorUserId: user.userId,
          eventName: "terminal.test_receipt_confirmed",
          entityName: "terminal_test_receipt",
          entityId: row.id,
          payload: {
            enrollmentId: identity.enrollmentId,
            printerName: row.printerName,
          },
        },
        tx,
      );
      return { testReceiptId: row.id, confirmedAt: row.confirmedAt.getTime() };
    });
  }

  /**
   * W6 #68 Phase B: the computer behind this open staff session is up and online. Overwrites the
   * enrollment's one check-in row. Telemetry only: no audit row, and nothing reads it as evidence.
   */
  async checkIn(
    user: RequestUser,
    branchId: string,
    workSessionId: string,
    appVersion: string,
    rawHealth?: unknown,
  ): Promise<void> {
    const version = text(appVersion, 64);
    const health = rawHealth === undefined ? undefined : parseHealthReport(rawHealth);
    await this.prisma.$transaction(async (tx) => {
      const { identity } = await this.trust.requireOpenSession(
        tx,
        user,
        branchId,
        workSessionId,
      );
      const lastSeenAt = new Date();
      await tx.terminalCheckIn.upsert({
        where: {
          tenantId_enrollmentId: {
            tenantId: user.tenantId,
            enrollmentId: identity.enrollmentId,
          },
        },
        create: {
          tenantId: user.tenantId,
          branchId,
          terminalId: identity.terminalId,
          enrollmentId: identity.enrollmentId,
          keyId: identity.keyId,
          lastSeenAt,
          appVersion: version,
          staffUserId: user.userId,
          ...(health ? { health, healthReportedAt: lastSeenAt } : {}),
        },
        // An older desktop sends no health: the last report stays, with its own time.
        update: {
          lastSeenAt,
          appVersion: version,
          staffUserId: user.userId,
          ...(health ? { health, healthReportedAt: lastSeenAt } : {}),
        },
      });
    });
  }

  recordAttendance(
    user: RequestUser,
    branchId: string,
    raw: unknown,
  ): Promise<LocalAttendanceProofReceipt> {
    return this.attendance.record(user, branchId, raw);
  }
}

/** W9 #71: the unsent offline sales the counter's newest health report gave, when it gave them. */
export function reportedUnsyncedSales(
  checkIn:
    | { health: Prisma.JsonValue | null; healthReportedAt: Date | null }
    | null
    | undefined,
): { count: number; totalMinor: number; reportedAt: number } | null {
  const health = checkIn?.health as Partial<TerminalHealthReport> | null | undefined;
  const sales = health?.unsyncedSales;
  if (!sales || !checkIn?.healthReportedAt) return null;
  return {
    count: sales.count,
    totalMinor: sales.totalMinor,
    reportedAt: checkIn.healthReportedAt.getTime(),
  };
}
