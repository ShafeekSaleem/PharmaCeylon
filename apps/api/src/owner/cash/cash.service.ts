import { BadRequestException, Injectable } from "@nestjs/common";
import { TillShiftCloseKind } from "@prisma/client";
import type { OwnerCashBranch, OwnerCashByCounter, OwnerCashCounter } from "@pharmaceylon/shared";
import {
  addDays,
  businessDateKey,
  dateKeyToUtc,
  safeTimeZone,
  startOfBusinessDay,
} from "../../common/business-date.util";
import { PrismaService } from "../../prisma/prisma.service";
import { AccessService } from "../../security/access.service";
import type { RequestUser } from "../../security/interfaces/authenticated-request.interface";
import { expectedCash } from "../../terminals/shifts/till-shift-math";
import { TillShiftsService } from "../../terminals/shifts/till-shifts.service";
import { assertOwnerOrManager, ownerBranches } from "../owner-scope";

export const CASH_MAX_DAYS_BACK = 31;
const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

const lkr = (minor: number) => minor / 100;

function shiftKey(key: string, days: number): string {
  return addDays(dateKeyToUtc(key), days).toISOString().slice(0, 10);
}

/**
 * Phone plan Phase 3 item 2: cash per counter and shift for one pharmacy day, read only. For
 * each branch where the caller is owner or manager and holds `tenant.management` (the web's
 * Counters page): shifts opened or closed that day, and today any shift still open. A closed
 * shift shows the server's expected cash and the count at close; an open one shows what the
 * drawer should hold so far, worked out as the counter's close works it out (`expectedCash`).
 */
@Injectable()
export class OwnerCashService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly shifts: TillShiftsService,
  ) {}

  async read(
    user: RequestUser,
    pickedBranchId: string | null,
    date?: string,
    now: Date = new Date(),
  ): Promise<OwnerCashByCounter> {
    assertOwnerOrManager(user);
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: user.tenantId },
      select: { timezone: true },
    });
    const today = businessDateKey(safeTimeZone(tenant?.timezone), now);
    const dateKey = date ?? today;
    if (!DATE_KEY.test(dateKey) || dateKey > today || dateKey < shiftKey(today, -CASH_MAX_DAYS_BACK)) {
      throw new BadRequestException(`Pick a day in the last ${CASH_MAX_DAYS_BACK} days.`);
    }
    const branches: OwnerCashBranch[] = [];
    for (const branch of await ownerBranches(this.prisma, user, pickedBranchId)) {
      const actor = await this.access.resolve(user, branch.id);
      if (!actor.has("tenant.management")) continue;
      branches.push(await this.readBranch(user.tenantId, branch, dateKey, dateKey === today));
    }
    return { dateKey, asOf: now.toISOString(), branches };
  }

  private async readBranch(
    tenantId: string,
    branch: { id: string; name: string; timezone: string },
    dateKey: string,
    isToday: boolean,
  ): Promise<OwnerCashBranch> {
    const zone = safeTimeZone(branch.timezone);
    const from = startOfBusinessDay(zone, dateKey);
    const to = startOfBusinessDay(zone, shiftKey(dateKey, 1));
    const rows = await this.prisma.tillShift.findMany({
      where: {
        tenantId,
        branchId: branch.id,
        OR: [
          { openedAt: { gte: from, lt: to } },
          { closedAt: { gte: from, lt: to } },
          ...(isToday ? [{ closedAt: null }] : []),
        ],
      },
      orderBy: { openedAt: "asc" },
      include: { counter: { select: { id: true, label: true } } },
    });
    const people = await this.prisma.appUser.findMany({
      where: { id: { in: [...new Set(rows.map((row) => row.staffUserId))] } },
      select: { id: true, fullName: true },
    });
    const names = new Map(people.map((person) => [person.id, person.fullName]));

    const counters = new Map<string, OwnerCashCounter>();
    const totals = { expected: 0, counted: 0, short: 0, over: 0, openShifts: 0 };
    for (const row of rows) {
      const open = row.closedAt === null;
      const expectedMinor = open
        ? expectedCash(await this.shifts.parts(this.prisma, row))
        : (row.expectedCashMinor ?? 0);
      const difference = open ? null : lkr(row.varianceMinor ?? 0);
      totals.expected += lkr(expectedMinor);
      if (open) totals.openShifts += 1;
      else {
        totals.counted += lkr(row.closingCashCountMinor ?? 0);
        if (difference! < 0) totals.short += -difference!;
        else totals.over += difference!;
      }
      const counterId = row.counter?.id ?? row.registerId;
      let counter = counters.get(counterId);
      if (!counter) {
        counter = { counterId, counterName: row.counter?.label ?? "Counter", shifts: [] };
        counters.set(counterId, counter);
      }
      counter.shifts.push({
        shiftId: row.id,
        shiftNumber: row.shiftNumber,
        staffName: names.get(row.staffUserId) ?? null,
        openedAt: row.openedAt.toISOString(),
        closedAt: row.closedAt?.toISOString() ?? null,
        openingCash: lkr(row.openingCashMinor),
        expectedCash: lkr(expectedMinor),
        countedCash: open ? null : lkr(row.closingCashCountMinor ?? 0),
        difference,
        note: row.varianceNote,
        assisted: row.closeKind === TillShiftCloseKind.assisted,
      });
    }
    const round = (value: number) => Math.round(value * 100) / 100;
    return {
      branchId: branch.id,
      name: branch.name,
      counters: [...counters.values()].sort((a, b) => a.counterName.localeCompare(b.counterName)),
      totals: {
        expected: round(totals.expected),
        counted: round(totals.counted),
        short: round(totals.short),
        over: round(totals.over),
        openShifts: totals.openShifts,
      },
    };
  }
}
