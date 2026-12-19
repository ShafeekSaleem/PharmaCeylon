import { BadRequestException, Injectable } from "@nestjs/common";
import type {
  OwnerDigest,
  OwnerDigestBranch,
  OwnerDigestCash,
  OwnerDigestKind,
  OwnerDigestSales,
} from "@pharmaceylon/shared";
import {
  businessDateKey,
  safeTimeZone,
  startOfBusinessDay,
} from "../../common/business-date.util";
import { PrismaService } from "../../prisma/prisma.service";
import { AccessService } from "../../security/access.service";
import type { RequestUser } from "../../security/interfaces/authenticated-request.interface";
import { assertOwnerOrManager, ownerBranches } from "../owner-scope";
import { shiftDateKey } from "./digest-rules";

/** How far back a summary can be read. */
export const DIGEST_MAX_DAYS_BACK = 31;
/** The notices that carry the summaries, kept out of "what needs you". */
export const DIGEST_SOURCE = "phone_digest";

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Phone app plan, Phase 3 item 1: the figures behind the morning and day-close summaries. The
 * push only says a summary is ready (D5); the phone reads this, signed in.
 *
 * For each branch where the caller is the owner or a manager: the day's sales (refunds taken
 * off, as Today counts them) against the same weekday a week before, with `sales.view` there;
 * counter shifts closed that day whose counted cash differed from what was expected, with
 * `tenant.management` there (the web's Counters page). And what is waiting on the caller now.
 */
@Injectable()
export class OwnerDigestService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
  ) {}

  async read(
    user: RequestUser,
    kind: OwnerDigestKind,
    date?: string,
    now: Date = new Date(),
  ): Promise<OwnerDigest> {
    assertOwnerOrManager(user);
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: user.tenantId },
      select: { timezone: true },
    });
    const zone = safeTimeZone(tenant?.timezone);
    const today = businessDateKey(zone, now);
    const dateKey = date ?? (kind === "morning" ? shiftDateKey(today, -1) : today);
    if (!DATE_KEY.test(dateKey) || dateKey > today || dateKey < shiftDateKey(today, -DIGEST_MAX_DAYS_BACK)) {
      throw new BadRequestException(`Pick a day in the last ${DIGEST_MAX_DAYS_BACK} days.`);
    }
    const lastWeekKey = shiftDateKey(dateKey, -7);

    const branches: OwnerDigestBranch[] = [];
    for (const branch of await ownerBranches(this.prisma, user)) {
      branches.push(await this.readBranch(user, branch, dateKey, lastWeekKey, now));
    }
    return {
      kind,
      dateKey,
      lastWeekKey,
      asOf: now.toISOString(),
      branches,
      needsYou: await this.needsYou(user, now),
    };
  }

  private async readBranch(
    user: RequestUser,
    branch: { id: string; name: string; timezone: string },
    dateKey: string,
    lastWeekKey: string,
    now: Date,
  ): Promise<OwnerDigestBranch> {
    const zone = safeTimeZone(branch.timezone);
    const from = startOfBusinessDay(zone, dateKey);
    const dayEnd = startOfBusinessDay(zone, shiftDateKey(dateKey, 1));
    // A day still running is compared with last week up to the same time of day.
    const to = now < dayEnd ? now : dayEnd;
    const lastFrom = startOfBusinessDay(zone, lastWeekKey);
    const lastTo = new Date(lastFrom.getTime() + (to.getTime() - from.getTime()));
    const actor = await this.access.resolve(user, branch.id);
    const maySales = actor.has("sales.view");
    const [sales, lastWeek, cash] = await Promise.all([
      maySales ? this.sales(user.tenantId, branch.id, from, to) : null,
      maySales ? this.sales(user.tenantId, branch.id, lastFrom, lastTo) : null,
      actor.has("tenant.management")
        ? this.cash(user.tenantId, branch.id, from, to, to < dayEnd)
        : null,
    ]);
    return { branchId: branch.id, name: branch.name, sales, lastWeek, cash };
  }

  private async sales(
    tenantId: string,
    branchId: string,
    from: Date,
    to: Date,
  ): Promise<OwnerDigestSales> {
    const [row] = await this.prisma.$queryRaw<Array<{ total: number; count: number }>>`
      WITH sales AS (
        SELECT grand_total AS amount, 1 AS completed
        FROM sale
        WHERE tenant_id = ${tenantId}::uuid AND branch_id = ${branchId}::uuid
          AND status IN ('posted', 'partially_refunded', 'refunded')
          AND sold_at >= ${from} AND sold_at < ${to}
        UNION ALL
        SELECT -amount, 0
        FROM goods_return
        WHERE tenant_id = ${tenantId}::uuid AND branch_id = ${branchId}::uuid
          AND type = 'customer' AND status = 'completed'
          AND created_at >= ${from} AND created_at < ${to}
      )
      SELECT coalesce(sum(amount), 0)::float8 AS total, coalesce(sum(completed), 0)::int AS count
      FROM sales
    `;
    return { total: row?.total ?? 0, count: row?.count ?? 0 };
  }

  private async cash(
    tenantId: string,
    branchId: string,
    from: Date,
    to: Date,
    running: boolean,
  ): Promise<OwnerDigestCash> {
    const [closed, openShifts] = await Promise.all([
      this.prisma.tillShift.findMany({
        where: { tenantId, branchId, closedAt: { gte: from, lt: to } },
        select: {
          id: true,
          shiftNumber: true,
          staffUserId: true,
          varianceMinor: true,
          varianceNote: true,
          closedAt: true,
          counter: { select: { label: true } },
        },
        orderBy: { closedAt: "asc" },
      }),
      running ? this.prisma.tillShift.count({ where: { tenantId, branchId, closedAt: null } }) : 0,
    ]);
    const differing = closed.filter((shift) => (shift.varianceMinor ?? 0) !== 0);
    const staff = await this.prisma.appUser.findMany({
      where: { id: { in: [...new Set(differing.map((shift) => shift.staffUserId))] } },
      select: { id: true, fullName: true },
    });
    const names = new Map(staff.map((person) => [person.id, person.fullName]));
    let short = 0;
    let over = 0;
    const differences = differing.map((shift) => {
      const difference = (shift.varianceMinor ?? 0) / 100;
      if (difference < 0) short += -difference;
      else over += difference;
      return {
        shiftId: shift.id,
        shiftNumber: shift.shiftNumber,
        counterName: shift.counter?.label ?? null,
        staffName: names.get(shift.staffUserId) ?? null,
        difference,
        note: shift.varianceNote,
        closedAt: (shift.closedAt as Date).toISOString(),
      };
    });
    return { closedShifts: closed.length, openShifts, short, over, differences };
  }

  private async needsYou(user: RequestUser, now: Date) {
    const open = {
      tenantId: user.tenantId,
      recipientUserId: user.userId,
      archivedAt: null,
      resolvedAt: null,
      source: { not: DIGEST_SOURCE },
      OR: [{ snoozedUntil: null }, { snoozedUntil: { lte: now } }],
    };
    const [decisions, alerts] = await Promise.all([
      this.prisma.notification.count({ where: { ...open, requiresAction: true } }),
      this.prisma.notification.count({ where: { ...open, requiresAction: false, readAt: null } }),
    ]);
    return { decisions, alerts };
  }
}
