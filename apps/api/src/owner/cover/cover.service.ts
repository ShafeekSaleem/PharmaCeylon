import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { NotificationCategory, NotificationSeverity, RoleName } from "@prisma/client";
import {
  APPROVAL_COVER_MAX_AHEAD_DAYS,
  APPROVAL_COVER_MAX_DAYS,
  type ApprovalCoverList,
  type ApprovalCoverView,
} from "@pharmaceylon/shared";
import { AuditService } from "../../audit/audit.service";
import {
  addDays,
  businessDateKey,
  dateKeyToUtc,
  safeTimeZone,
  startOfBusinessDay,
} from "../../common/business-date.util";
import { activeMemberIds } from "../../notifications/notification-members";
import { PrismaService } from "../../prisma/prisma.service";
import type { RequestUser } from "../../security/interfaces/authenticated-request.interface";
import { assertOwner, ownerBranches } from "../owner-scope";
import { CreateApprovalCoverDto } from "./cover.dto";
import { lockGrantorCovers } from "./cover-lock";

const DAY_MS = 86_400_000;

function shiftKey(key: string, days: number): string {
  return addDays(dateKeyToUtc(key), days).toISOString().slice(0, 10);
}

function dayLabel(key: string): string {
  return dateKeyToUtc(key).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

/**
 * Phone plan Phase 3 item 6: an owner hands their approvals to a manager for set dates while
 * away. The rule that makes it work is beside self-approval (`coverLetsSelfApprove` in
 * `AccessService`): while a cover runs, the manager may also approve requests they raised
 * themselves at the covered branches. It grants no other permission, so the manager must already
 * be a manager at each covered branch. Giving and ending cover need `tenant.approval_rules`
 * (owners by default), the same as changing who may approve their own requests; both are
 * audited, and the manager hears about it in Alerts.
 */
@Injectable()
export class ApprovalCoverService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async zone(tenantId: string): Promise<string> {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { timezone: true },
    });
    return safeTimeZone(tenant?.timezone);
  }

  async list(user: RequestUser, mayGive: boolean, now: Date = new Date()): Promise<ApprovalCoverList> {
    const zone = await this.zone(user.tenantId);
    const todayKey = businessDateKey(zone, now);
    const rows = await this.prisma.approvalCover.findMany({
      where: {
        tenantId: user.tenantId,
        OR: [{ grantorUserId: user.userId }, { coverUserId: user.userId }],
        endsAt: { gt: new Date(now.getTime() - 30 * DAY_MS) },
      },
      include: { branches: { select: { branchId: true } } },
      orderBy: { startsAt: "desc" },
      take: 50,
    });
    const owner = mayGive && user.branchRoles.some((entry) => entry.role === RoleName.owner);
    const branches = owner ? await ownerBranches(this.prisma, user) : [];
    const candidates = owner ? await this.candidates(user, branches.map((b) => b.id)) : [];
    const views = await this.views(user.tenantId, rows, zone, now);
    return {
      todayKey,
      covers: views,
      candidates,
      branches: branches.map((branch) => ({ id: branch.id, name: branch.name })),
    };
  }

  async create(user: RequestUser, dto: CreateApprovalCoverDto, now: Date = new Date()): Promise<ApprovalCoverView> {
    assertOwner(user);
    if (dto.coverUserId === user.userId) {
      throw new BadRequestException("Pick someone else to cover your approvals.");
    }
    const zone = await this.zone(user.tenantId);
    const todayKey = businessDateKey(zone, now);
    for (const key of [dto.startsOn, dto.endsOn]) {
      try {
        dateKeyToUtc(key);
      } catch {
        throw new BadRequestException("Pick real dates.");
      }
    }
    if (dto.startsOn < todayKey) throw new BadRequestException("Cover can't start in the past.");
    if (dto.endsOn < dto.startsOn) throw new BadRequestException("The last day is before the first.");
    if (dto.startsOn > shiftKey(todayKey, APPROVAL_COVER_MAX_AHEAD_DAYS)) {
      throw new BadRequestException(`Cover can start at most ${APPROVAL_COVER_MAX_AHEAD_DAYS} days ahead.`);
    }
    const days = (dateKeyToUtc(dto.endsOn).getTime() - dateKeyToUtc(dto.startsOn).getTime()) / DAY_MS + 1;
    if (days > APPROVAL_COVER_MAX_DAYS) {
      throw new BadRequestException(`Cover can last at most ${APPROVAL_COVER_MAX_DAYS} days.`);
    }

    const mine = await ownerBranches(this.prisma, user);
    const branchIds = [...new Set(dto.branchIds)];
    const unknown = branchIds.filter((id) => !mine.some((branch) => branch.id === id));
    if (unknown.length) throw new ForbiddenException("You can only hand over approvals at your own branches.");

    const [members, roles, person] = await Promise.all([
      activeMemberIds(this.prisma, user.tenantId, [dto.coverUserId]),
      this.prisma.userBranchRole.findMany({
        where: { tenantId: user.tenantId, userId: dto.coverUserId, branchId: { in: branchIds }, role: RoleName.manager },
        select: { branchId: true },
      }),
      this.prisma.appUser.findFirst({
        where: { id: dto.coverUserId, isActive: true },
        select: { id: true, fullName: true },
      }),
    ]);
    if (!person || !members.has(dto.coverUserId)) throw new NotFoundException("That person isn't on the team.");
    const notManager = branchIds.filter((id) => !roles.some((role) => role.branchId === id));
    if (notManager.length) {
      const names = mine.filter((branch) => notManager.includes(branch.id)).map((branch) => branch.name);
      throw new BadRequestException(
        `${person.fullName} isn't a manager at ${names.join(", ")}. Cover only goes to a manager of each branch.`,
      );
    }

    const startsAt = startOfBusinessDay(zone, dto.startsOn);
    const endsAt = startOfBusinessDay(zone, shiftKey(dto.endsOn, 1));
    const reason = dto.reason?.trim() || null;
    const cover = await this.prisma.$transaction(async (tx) => {
      // One owner's covers are checked and written one request at a time, so two requests sent
      // together can't both pass the overlap check (review on #503).
      await lockGrantorCovers(tx, user.tenantId, user.userId);
      const overlap = await tx.approvalCover.findFirst({
        where: {
          tenantId: user.tenantId,
          grantorUserId: user.userId,
          revokedAt: null,
          startsAt: { lt: endsAt },
          endsAt: { gt: startsAt },
        },
        select: { id: true },
      });
      if (overlap) throw new ConflictException("You already have cover on some of those days. End it first.");

      const created = await tx.approvalCover.create({
        data: {
          tenantId: user.tenantId,
          grantorUserId: user.userId,
          coverUserId: dto.coverUserId,
          startsAt,
          endsAt,
          reason,
          branches: { create: branchIds.map((branchId) => ({ tenantId: user.tenantId, branchId })) },
        },
        include: { branches: { select: { branchId: true } } },
      });
      await this.audit.log(
        {
          tenantId: user.tenantId,
          actorUserId: user.userId,
          eventName: "approval_cover.created",
          entityName: "approval_cover",
          entityId: created.id,
          payload: { coverUserId: dto.coverUserId, startsOn: dto.startsOn, endsOn: dto.endsOn, branchIds },
        },
        tx,
      );
      const names = mine.filter((branch) => branchIds.includes(branch.id)).map((branch) => branch.name);
      await tx.notification.create({
        data: {
          tenantId: user.tenantId,
          recipientUserId: dto.coverUserId,
          branchId: null,
          category: NotificationCategory.system,
          severity: NotificationSeverity.info,
          title: "You're covering approvals",
          message: `${user.fullName} handed you their approvals at ${names.join(", ")} from ${dayLabel(dto.startsOn)} to ${dayLabel(dto.endsOn)}. You can also approve your own requests there while it runs.`,
          dedupeKey: `approval-cover:${created.id}`,
          source: "approval_cover",
          entityType: "approval_cover",
          entityId: created.id,
          requiresAction: false,
        },
      });
      return created;
    });
    const [view] = await this.views(user.tenantId, [cover], zone, now);
    return view;
  }

  async end(user: RequestUser, id: string, now: Date = new Date()): Promise<ApprovalCoverView> {
    assertOwner(user);
    const cover = await this.prisma.approvalCover.findFirst({
      where: { id, tenantId: user.tenantId },
      include: { branches: { select: { branchId: true } } },
    });
    if (!cover) throw new NotFoundException("Cover not found");
    const mine = new Set((await ownerBranches(this.prisma, user)).map((branch) => branch.id));
    const yours =
      cover.grantorUserId === user.userId || cover.branches.every((branch) => mine.has(branch.branchId));
    if (!yours) throw new ForbiddenException("This cover is for branches that aren't yours.");
    if (cover.revokedAt || cover.endsAt <= now) throw new ConflictException("This cover has already ended.");
    const ended = await this.prisma.$transaction(async (tx) => {
      const changed = await tx.approvalCover.updateMany({
        where: { id, tenantId: user.tenantId, revokedAt: null },
        data: { revokedAt: now, revokedBy: user.userId },
      });
      if (changed.count !== 1) throw new ConflictException("This cover has already ended.");
      const updated = await tx.approvalCover.findFirstOrThrow({
        where: { id, tenantId: user.tenantId },
        include: { branches: { select: { branchId: true } } },
      });
      await this.audit.log(
        {
          tenantId: user.tenantId,
          actorUserId: user.userId,
          eventName: "approval_cover.ended",
          entityName: "approval_cover",
          entityId: id,
          payload: { coverUserId: cover.coverUserId },
        },
        tx,
      );
      return updated;
    });
    const [view] = await this.views(user.tenantId, [ended], await this.zone(user.tenantId), now);
    return view;
  }

  /** Managers at the caller's branches (other than the caller), with where they manage. */
  private async candidates(user: RequestUser, branchIds: string[]) {
    if (!branchIds.length) return [];
    const rows = await this.prisma.userBranchRole.findMany({
      where: {
        tenantId: user.tenantId,
        branchId: { in: branchIds },
        role: RoleName.manager,
        userId: { not: user.userId },
        user: { isActive: true },
      },
      select: { userId: true, branchId: true, user: { select: { fullName: true } } },
    });
    const active = await activeMemberIds(this.prisma, user.tenantId, rows.map((row) => row.userId));
    const byUser = new Map<string, { userId: string; name: string; branchIds: string[] }>();
    for (const row of rows) {
      if (!active.has(row.userId)) continue;
      const entry = byUser.get(row.userId) ?? { userId: row.userId, name: row.user.fullName, branchIds: [] };
      if (!entry.branchIds.includes(row.branchId)) entry.branchIds.push(row.branchId);
      byUser.set(row.userId, entry);
    }
    return [...byUser.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  private async views(
    tenantId: string,
    rows: {
      id: string;
      grantorUserId: string;
      coverUserId: string;
      startsAt: Date;
      endsAt: Date;
      reason: string | null;
      revokedAt: Date | null;
      branches: { branchId: string }[];
    }[],
    zone: string,
    now: Date,
  ): Promise<ApprovalCoverView[]> {
    const people = await this.prisma.appUser.findMany({
      where: { id: { in: [...new Set(rows.flatMap((row) => [row.grantorUserId, row.coverUserId]))] } },
      select: { id: true, fullName: true },
    });
    const branches = await this.prisma.branch.findMany({
      where: { tenantId, id: { in: [...new Set(rows.flatMap((row) => row.branches.map((b) => b.branchId)))] } },
      select: { id: true, name: true },
    });
    const name = (id: string) => people.find((person) => person.id === id)?.fullName ?? "Someone";
    return rows.map((row) => {
      const ended = row.revokedAt !== null || row.endsAt <= now;
      return {
        id: row.id,
        grantor: { id: row.grantorUserId, name: name(row.grantorUserId) },
        cover: { id: row.coverUserId, name: name(row.coverUserId) },
        startsOn: businessDateKey(zone, row.startsAt),
        endsOn: businessDateKey(zone, new Date(row.endsAt.getTime() - 1)),
        branches: row.branches
          .map((entry) => ({
            id: entry.branchId,
            name: branches.find((branch) => branch.id === entry.branchId)?.name ?? "",
          }))
          .sort((a, b) => a.name.localeCompare(b.name)),
        reason: row.reason,
        state: ended ? "ended" : row.startsAt <= now ? "running" : "upcoming",
        endedEarlyAt: row.revokedAt ? row.revokedAt.toISOString() : null,
      };
    });
  }
}
