import { Injectable } from "@nestjs/common";
import {
  MAX_SNAPSHOT_AGE_AT_OUTAGE_MS,
  type OfflineCounterCardView,
  type OfflineGrant,
  type Signed,
  type TerminalHealthReport,
} from "@pharmaceylon/shared";
import { PrismaService } from "../prisma/prisma.service";
import { AccessService } from "../security/access.service";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { readOfflineGrantStaff } from "./offline-grant-staff";
import { MAX_PIN_LOCKOUTS } from "./pos-pin";
import { denied, uuid } from "./terminal-wire";

type Card = NonNullable<OfflineCounterCardView["counter"]>;
type StaffState = Card["staff"][number]["state"];

/**
 * W6 #68 Phase C: the branch's offline counter on one card. What the server knows — the newest
 * permission it issued, the stock snapshot that came with it, who may sign in offline there — read
 * the same way issuance reads it (`readOfflineGrantStaff`), so "ready" here is what the next
 * renewal would grant. What only the counter knows (disk, trusted time, backups, records not yet
 * sent) is its own last report from the check-in, shown as such.
 */
@Injectable()
export class OfflineCounterCardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
  ) {}

  async view(
    user: RequestUser,
    branchId: string,
  ): Promise<OfflineCounterCardView> {
    return this.prisma.$transaction(
      async (tx): Promise<OfflineCounterCardView> => {
        const actor = await this.access.resolveLive(user, uuid(branchId), tx);
        if (!actor.has("tenant.management")) denied("PERMISSION_DENIED");
        const tenantId = user.tenantId;
        const nomination = await tx.offlineTerminalNomination.findUnique({
          where: { tenantId_branchId: { tenantId, branchId } },
          select: { enrollmentId: true },
        });
        if (!nomination) return { counter: null };

        const enrollment = await tx.terminalEnrollment.findFirst({
          where: { tenantId, branchId, id: nomination.enrollmentId },
          select: {
            id: true,
            keyId: true,
            terminalId: true,
            revokedAt: true,
            terminal: {
              select: {
                label: true,
                retiredAt: true,
                registerId: true,
                counter: { select: { label: true } },
              },
            },
            checkIn: { select: { health: true, healthReportedAt: true } },
          },
        });
        // A nomination always names a real enrollment (foreign key).
        if (!enrollment) return { counter: null };
        const identity = {
          tenantId,
          branchId,
          terminalId: enrollment.terminalId,
          enrollmentId: enrollment.id,
          keyId: enrollment.keyId,
        };

        // The newest permission by its version, as renewal numbers them.
        const [issued] = await tx.$queryRaw<{ grant: unknown }[]>`
        SELECT "grant"
          FROM offline_authority_issuance
         WHERE tenant_id = ${tenantId}::uuid AND branch_id = ${branchId}::uuid
           AND enrollment_id = ${enrollment.id}::uuid
         ORDER BY ("grant" -> 'payload' ->> 'grantVersion')::int DESC
         LIMIT 1`;
        const grant = issued
          ? (issued.grant as Signed<OfflineGrant>).payload
          : null;
        const snapshot = await tx.offlineStockSnapshot.findFirst({
          where: { tenantId, branchId, enrollmentId: enrollment.id },
          orderBy: { version: "desc" },
          select: { generatedAt: true },
        });

        const preparations = await tx.terminalStaffPreparation.findMany({
          where: { ...identity },
          select: { staffUserId: true, pinVersion: true },
          orderBy: { staffUserId: "asc" },
        });
        const checkedAt = new Date();
        const eligible = new Map(
          (
            await readOfflineGrantStaff(tx, this.access, identity, checkedAt)
          ).map((s) => [s.staffUserId, s]),
        );
        const ids = preparations.map((p) => p.staffUserId);
        // tenant-scope: verified-parent — the membership filter scopes the accounts to this tenant.
        const people = ids.length
          ? await tx.appUser.findMany({
              where: {
                id: { in: ids },
                tenantMemberships: { some: { tenantId } },
              },
              select: {
                id: true,
                fullName: true,
                isActive: true,
                posPinHash: true,
                posPinVersion: true,
                posPinLockouts: true,
                posPinLockedUntil: true,
              },
            })
          : [];
        const person = new Map(people.map((p) => [p.id, p]));
        const granted = new Map(
          (grant?.authorizedStaff ?? []).map((s) => [s.staffUserId, s]),
        );

        const staff = preparations.map((prepared) => {
          const account = person.get(prepared.staffUserId);
          const inGrant = granted.get(prepared.staffUserId);
          const now = eligible.get(prepared.staffUserId);
          let state: StaffState;
          if (now)
            state =
              inGrant && inGrant.credentialVersion === now.credentialVersion
                ? "ready"
                : "next_renewal";
          else if (!account || !account.isActive) state = "not_allowed";
          else if (!account.posPinHash) state = "no_pin";
          else if (account.posPinVersion !== prepared.pinVersion)
            state = "pin_changed";
          // Prepared at the current version yet not eligible: the PIN is locked or switched off
          // (issuance's own rule), or else the role here no longer lets them sell.
          else
            state =
              account.posPinLockouts >= MAX_PIN_LOCKOUTS ||
              (account.posPinLockedUntil !== null &&
                account.posPinLockedUntil > checkedAt)
                ? "no_pin"
                : "not_allowed";
          return {
            staffUserId: prepared.staffUserId,
            name: account?.fullName ?? null,
            inGrant: inGrant !== undefined,
            offlineManagerActions: inGrant?.offlineManagerActions ?? [],
            state,
          };
        });

        const health =
          enrollment.checkIn?.health && enrollment.checkIn.healthReportedAt
            ? {
                ...(enrollment.checkIn
                  .health as unknown as TerminalHealthReport),
                reportedAt: enrollment.checkIn.healthReportedAt.getTime(),
              }
            : null;

        return {
          counter: {
            registerId: enrollment.terminal.registerId,
            counterLabel: enrollment.terminal.counter?.label ?? null,
            terminalId: enrollment.terminalId,
            computerLabel: enrollment.terminal.label,
            enrollmentId: enrollment.id,
            disabled:
              enrollment.revokedAt !== null ||
              enrollment.terminal.retiredAt !== null,
            grant: grant
              ? {
                  version: grant.grantVersion,
                  issuedAt: grant.issuedAt,
                  expiresAt: grant.expiresAt,
                  externalCardAllowed: grant.externalCardAllowed,
                }
              : null,
            snapshotGeneratedAt: snapshot?.generatedAt.getTime() ?? null,
            maxSnapshotAgeAtOutageMs: MAX_SNAPSHOT_AGE_AT_OUTAGE_MS,
            staff,
            health,
          },
        };
      },
    );
  }
}
