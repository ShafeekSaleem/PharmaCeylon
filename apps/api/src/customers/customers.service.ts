import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { LoyaltyMemberStatus, Prisma } from "@prisma/client";
import {
  LOYALTY_CLOSE_SHARE,
  LOYALTY_CLOSE_VISITS,
  LOYALTY_DIRECTORY_CLOSE,
  LOYALTY_DIRECTORY_EXPIRING,
  LOYALTY_DIRECTORY_LAPSING,
  LOYALTY_DIRECTORY_MEMBERS,
  LOYALTY_EXPIRING_DAYS,
  LOYALTY_LAPSING_DAYS,
} from "@pharmaceylon/shared";
import { assertOneScopedMutation } from "../common/scoped-mutation.util";
import { PrismaService } from "../prisma/prisma.service";
import { CreateCustomerDto } from "./dto/create-customer.dto";
import { UpdateCustomerDto } from "./dto/update-customer.dto";
import { NOT_CANCELLED, PRESCRIPTION_PEOPLE_SELECT, presentPrescription } from "./prescriptions.service";
import { endByRule, endsBetween, endsFrom, readValidityRule, type ValidityRule } from "./prescription-validity";
import { addDays } from "../common/business-date.util";
import { ageBucket, creditSaleBalances, owedByCustomer, sumUnpaid, unpaidByAge } from "./receivables";

const CUSTOMER_SELECT = {
  id: true,
  fullName: true,
  phone: true,
  email: true,
  address: true,
  notes: true,
  isActive: true,
  createdAt: true,
} satisfies Prisma.CustomerSelect;

/** One purchase as the customer page lists it. */
const PURCHASE_SELECT = {
  id: true,
  invoiceNo: true,
  status: true,
  soldAt: true,
  grandTotal: true,
  branch: { select: { name: true } },
  prescription: { select: { id: true, rxNumber: true } },
  _count: { select: { items: true } },
} satisfies Prisma.SaleSelect;

/** The most credit sales and prescriptions the profile carries; the page pages through them. */
const PROFILE_CREDIT_SALES = 200;
const PROFILE_PRESCRIPTIONS = 100;

/** A prescription ending this many days ahead or sooner is a refill to plan for. */
export const REFILL_DUE_DAYS = 14;

export type DirectoryFilters = {
  q?: string;
  /** `all`, `owes`, `refill`, `active` or `inactive`. */
  status?: string;
  loyalty?: string;
  /** `over90` or `none`. */
  owes?: string;
  /** `30`, `90` (bought within that many days), `over90` or `never`. */
  lastVisit?: string;
  /** `active` or `none`. */
  prescriptions?: string;
  /** `name`, `lastVisit`, `bought` or `owes`. */
  sort?: string;
  dir?: string;
  page?: number;
  pageSize?: number;
};

@Injectable()
export class CustomersService {
  constructor(private readonly prisma: PrismaService) {}

  async search(tenantId: string, q: string | undefined, take = 20) {
    const term = q?.trim();
    return this.prisma.customer.findMany({
      where: {
        tenantId,
        isActive: true,
        ...(term
          ? {
              OR: [
                { fullName: { contains: term, mode: "insensitive" } },
                { phone: { contains: term, mode: "insensitive" } },
                { email: { contains: term, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      select: CUSTOMER_SELECT,
      orderBy: { fullName: "asc" },
      take: Math.min(Math.max(take, 1), 50),
    });
  }

  /**
   * Paginated directory for the Customers page.
   *
   * Distinct from `search`, which exists for the POS picker: that one is capped
   * at 50 and hides inactive records because the counter must never attach a
   * retired profile to a new sale. A management screen needs the opposite —
   * a total count, real paging, and the ability to see what has been
   * deactivated.
   */
  async list(
    tenantId: string,
    filters: DirectoryFilters = {},
    now = new Date(),
  ) {
    const term = filters.q?.trim();
    const pageSize = Math.min(Math.max(filters.pageSize ?? 25, 1), 100);
    const page = Math.max(filters.page ?? 1, 1);

    // #365: everyone who owes money, for the "Owes money" chip's count and its filter.
    const unpaid = await creditSaleBalances(this.prisma, tenantId, { onlyUnpaid: true });
    const owed = new Map<string, Prisma.Decimal>();
    const overdue = new Set<string>();
    for (const sale of unpaid) {
      owed.set(sale.customerId, (owed.get(sale.customerId) ?? new Prisma.Decimal(0)).add(sale.unpaid));
      if (ageBucket(sale.soldAt, now) === "d90_plus") overdue.add(sale.customerId);
    }
    const rule = await readValidityRule(this.prisma, tenantId, now);
    const { today } = rule;
    const refillBy = addDays(today, REFILL_DUE_DAYS);
    // "Close to next tier" compares each member with the tier above theirs, so it needs the tiers.
    const tiers =
      filters.loyalty === LOYALTY_DIRECTORY_CLOSE
        ? await this.prisma.loyaltyTier.findMany({
            where: { tenantId },
            select: { id: true, rank: true, qualifyingSpend: true, minVisits: true },
            orderBy: { rank: "asc" },
          })
        : [];
    const narrowed = panelFilters(filters, { owing: [...owed.keys()], overdue: [...overdue], rule, now });
    // The search and filters, without the status: what each status chip counts within.
    const base: Prisma.CustomerWhereInput = {
      tenantId,
      ...loyaltyFilter(filters.loyalty, now, tiers),
      ...(term
        ? {
            OR: [
              { fullName: { contains: term, mode: "insensitive" } },
              { phone: { contains: term, mode: "insensitive" } },
              { email: { contains: term, mode: "insensitive" } },
            ],
          }
        : {}),
      ...(narrowed.length > 0 ? { AND: narrowed } : {}),
    };
    const owes: Prisma.CustomerWhereInput = { id: { in: [...owed.keys()] } };
    // Nobody plans a refill for someone deactivated.
    const refill: Prisma.CustomerWhereInput = {
      isActive: true,
      prescriptions: { some: { AND: [NOT_CANCELLED, endsBetween(rule, today, refillBy)] } },
    };
    const where: Prisma.CustomerWhereInput =
      filters.status === "owes"
        ? // "Close to next tier" with no tier above anyone sets its own `id`, so keep both.
          base.id
          ? { AND: [base, owes] }
          : { ...base, ...owes }
        : filters.status === "refill"
          ? { ...base, ...refill }
          : filters.status === "active"
            ? { ...base, isActive: true }
            : filters.status === "inactive"
              ? { ...base, isActive: false }
              : base;

    const [items, total, active, inactive, owingShown, refillShown, refillAll] = await Promise.all([
      this.directoryPage(tenantId, where, filters, { page, pageSize }, owed),
      this.prisma.customer.count({ where }),
      this.prisma.customer.count({ where: { ...base, isActive: true } }),
      this.prisma.customer.count({ where: { ...base, isActive: false } }),
      owed.size === 0 ? 0 : this.prisma.customer.count({ where: { AND: [base, owes] } }),
      this.prisma.customer.count({ where: { AND: [base, refill] } }),
      this.prisma.customer.count({ where: { AND: [{ tenantId }, refill] } }),
    ]);

    const withActivity = await this.withListActivity(tenantId, items, rule);
    return {
      items: withActivity.map((c) => ({ ...c, owes: owed.get(c.id)?.toFixed(2) ?? "0.00" })),
      total,
      page,
      pageSize,
      owesCount: owed.size,
      /** What each status chip holds under the same search and filters. */
      views: { all: active + inactive, owes: owingShown, refill: refillShown, active, inactive },
      owesTotal: sumUnpaid(unpaid).toFixed(2),
      /** Everyone with a prescription ending from today to `by`, whatever the filters. */
      refillDue: { count: refillAll, by: refillBy.toISOString().slice(0, 10) },
    };
  }

  /**
   * One page of the directory in the order asked for. Names sort in the database. Last visit,
   * bought and owes come from other tables, so those rank every match first and then read the
   * page; someone who never visited, bought nothing or owes nothing is last either way round.
   */
  private async directoryPage(
    tenantId: string,
    where: Prisma.CustomerWhereInput,
    filters: DirectoryFilters,
    { page, pageSize }: { page: number; pageSize: number },
    owed: ReadonlyMap<string, Prisma.Decimal>,
  ) {
    const select = {
      ...CUSTOMER_SELECT,
      _count: { select: { sales: true, prescriptions: true } },
    } satisfies Prisma.CustomerSelect;
    const dir = filters.dir === "desc" ? "desc" : "asc";
    const skip = (page - 1) * pageSize;
    if (filters.sort !== "lastVisit" && filters.sort !== "bought" && filters.sort !== "owes") {
      return this.prisma.customer.findMany({
        where,
        select,
        // The id settles two people with one name, so neither is skipped or repeated across pages.
        orderBy: [{ fullName: dir }, { id: "asc" }],
        skip,
        take: pageSize,
      });
    }

    const matches = await this.prisma.customer.findMany({
      where,
      select: { id: true },
      orderBy: [{ fullName: "asc" }, { id: "asc" }],
    });
    const rank = new Map<string, number>();
    if (filters.sort === "owes") {
      for (const [id, amount] of owed) rank.set(id, amount.toNumber());
    } else {
      const sales = await this.prisma.sale.groupBy({
        by: ["customerId"],
        where: { tenantId, customerId: { not: null }, status: "posted" },
        _max: { soldAt: true },
        _sum: { grandTotal: true },
      });
      for (const row of sales) {
        const value = filters.sort === "lastVisit" ? row._max.soldAt?.getTime() : row._sum.grandTotal?.toNumber();
        if (row.customerId && value) rank.set(row.customerId, value);
      }
    }
    const sign = dir === "desc" ? -1 : 1;
    const ids = matches
      .map((m) => m.id)
      .sort((a, b) => {
        const left = rank.get(a);
        const right = rank.get(b);
        if (left === undefined || right === undefined) {
          return (left === undefined ? 1 : 0) - (right === undefined ? 1 : 0);
        }
        return sign * (left - right);
      })
      .slice(skip, skip + pageSize);
    const found = await this.prisma.customer.findMany({ where: { tenantId, id: { in: ids } }, select });
    const byId = new Map(found.map((c) => [c.id, c]));
    return ids.flatMap((id) => byId.get(id) ?? []);
  }

  /**
   * What each customer owes on account (#365), by customer id, for customers who owe more than
   * nothing: credit on their sales, net of refunds to credit, less customer payments that still
   * stand (receivables.ts, the same rule as the dashboard's receivables figure).
   */
  async owedByCustomer(tenantId: string): Promise<Map<string, string>> {
    const owed = await owedByCustomer(this.prisma, tenantId);
    return new Map([...owed].map(([customerId, owes]) => [customerId, owes.toFixed(2)]));
  }

  /**
   * Last visit, spend and prescriptions for one page of the list (UI1 Phase 5 board), in two
   * grouped queries rather than one per row. Spend counts posted sales only, as the profile
   * does; a prescription is active while it isn't cancelled and ends today or later in the
   * tenant's time zone, or never.
   */
  private async withListActivity<T extends { id: string }>(tenantId: string, items: T[], rule: ValidityRule) {
    if (items.length === 0) return [];
    const ids = items.map((c) => c.id);
    const active = { tenantId, customerId: { in: ids }, AND: [NOT_CANCELLED, endsFrom(rule)] };
    const [sales, prescriptions, byRule] = await Promise.all([
      this.prisma.sale.groupBy({
        by: ["customerId"],
        where: { tenantId, customerId: { in: ids }, status: "posted" },
        _max: { soldAt: true },
        _sum: { grandTotal: true },
      }),
      this.prisma.prescription.groupBy({
        by: ["customerId"],
        where: active,
        _count: { _all: true },
        _min: { validUntil: true },
      }),
      // Those with no end date of their own end by the pharmacy's rule, oldest issued first.
      this.prisma.prescription.groupBy({
        by: ["customerId"],
        where: { ...active, validUntil: null },
        _min: { issuedOn: true },
      }),
    ]);
    const saleBy = new Map(sales.map((g) => [g.customerId, g]));
    const rxBy = new Map(prescriptions.map((g) => [g.customerId, g]));
    const ruleBy = new Map(byRule.map((g) => [g.customerId, g._min.issuedOn]));
    return items.map((c) => {
      const sale = saleBy.get(c.id);
      const oldest = ruleBy.get(c.id);
      const ends = [rxBy.get(c.id)?._min.validUntil, oldest ? endByRule(oldest, rule.months) : null]
        .filter((day): day is Date => Boolean(day))
        .sort((a, b) => a.getTime() - b.getTime());
      const rx = rxBy.get(c.id);
      return {
        ...c,
        lastVisitAt: sale?._max.soldAt ?? null,
        spend: sale?._sum.grandTotal?.toFixed(2) ?? "0.00",
        activePrescriptions: rx?._count._all ?? 0,
        /** The soonest end date among active prescriptions; null when none ends. */
        nextPrescriptionEnd: ends[0] ?? null,
      };
    });
  }

  async getOne(tenantId: string, id: string) {
    const customer = await this.prisma.customer.findFirst({
      where: { id, tenantId },
      select: CUSTOMER_SELECT,
    });
    if (!customer) throw new NotFoundException("Customer not found");
    return customer;
  }

  /**
   * Profile plus the dispensing record behind it.
   *
   * This is the reason the page exists: checking a repeat means seeing what
   * someone was actually given and when, which was previously only reachable
   * mid-sale through the POS. Deliberately tenant-scoped rather than
   * branch-scoped — a customer who filled a prescription at one branch and
   * comes back to another is the normal case, not an edge case.
   */
  async getProfile(tenantId: string, id: string, historyLimit = 20, now = new Date()) {
    const customer = await this.getOne(tenantId, id);

    const [rule, sales, prescriptions, totals, creditSales] = await Promise.all([
      readValidityRule(this.prisma, tenantId, now),
      this.prisma.sale.findMany({
        where: { tenantId, customerId: id },
        select: PURCHASE_SELECT,
        orderBy: { soldAt: "desc" },
        take: Math.min(Math.max(historyLimit, 1), 100),
      }),
      this.prisma.prescription.findMany({
        where: { tenantId, customerId: id },
        select: {
          id: true,
          rxNumber: true,
          patientName: true,
          doctorName: true,
          issuedOn: true,
          validUntil: true,
          validUntilByRule: true,
          cancelledAt: true,
          cancelReason: true,
          canceller: { select: { id: true, fullName: true } },
          branch: { select: { id: true, name: true } },
          ...PRESCRIPTION_PEOPLE_SELECT,
        },
        orderBy: { issuedOn: "desc" },
        take: PROFILE_PRESCRIPTIONS,
      }),
      // Lifetime value counts posted sales only — a voided or refunded sale is
      // not spend, and showing it as such would misread the relationship.
      this.prisma.sale.aggregate({
        where: { tenantId, customerId: id, status: "posted" },
        _sum: { grandTotal: true },
        _count: true,
      }),
      // The customer page's credit: every sale put on credit, with what has been paid on it and what is left.
      // The same rule as the customer list and the dashboard (receivables.ts), so the figures agree.
      creditSaleBalances(this.prisma, tenantId, { customerId: id }),
    ]);

    const onCredit = creditSales.filter((sale) => sale.credit.gt(0)).reverse();
    const shown = onCredit.slice(0, PROFILE_CREDIT_SALES);
    const saleDetails = new Map(
      (
        await this.prisma.sale.findMany({
          where: { tenantId, id: { in: shown.map((sale) => sale.saleId) } },
          select: { id: true, status: true, grandTotal: true, branch: { select: { name: true } } },
        })
      ).map((sale) => [sale.id, sale]),
    );
    const owes = sumUnpaid(onCredit);
    const [credit, lastPayment] = await Promise.all([
      this.prisma.customer.findFirst({
        where: { id, tenantId },
        select: {
          creditAllowed: true,
          creditLimit: true,
          _count: { select: { sales: true, prescriptions: true } },
        },
      }),
      this.prisma.customerPayment.findFirst({
        where: { tenantId, customerId: id, voidedAt: null },
        select: { amount: true, createdAt: true },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    return {
      customer,
      sales,
      /** How many there are in all, voided sales included; `sales` holds only the latest. */
      counts: {
        purchases: credit?._count?.sales ?? sales.length,
        prescriptions: credit?._count?.prescriptions ?? prescriptions.length,
      },
      prescriptions: prescriptions.map((rx) => presentPrescription(rx, rule)),
      account: {
        owes: owes.toFixed(2),
        /** What they owe by how long ago each sale was made, in the aged receivables bands. */
        unpaidByAge: unpaidByAge(onCredit, now),
        /** The newest payment that still stands; null when they haven't paid any credit back. */
        lastPayment: lastPayment
          ? { amount: lastPayment.amount.toFixed(2), paidAt: lastPayment.createdAt }
          : null,
        creditAllowed: credit?.creditAllowed ?? false,
        creditLimit: credit?.creditLimit?.toFixed(2) ?? null,
        creditSales: shown.map((sale) => {
          const detail = saleDetails.get(sale.saleId);
          return {
            id: sale.saleId,
            kind: sale.kind,
            invoiceNo: sale.invoiceNo,
            status: detail?.status,
            soldAt: sale.soldAt,
            grandTotal: detail?.grandTotal,
            // An opening balance has no sale or branch: say where it came from instead.
            branch: { name: sale.kind === "opening" ? "Carried over when you started" : (detail?.branch.name ?? "") },
            creditAmount: sale.credit.toFixed(2),
            paidAmount: sale.paid.toFixed(2),
            unpaidAmount: sale.unpaid.toFixed(2),
          };
        }),
        creditSaleCount: onCredit.length,
      },
      stats: {
        postedSaleCount: totals._count,
        lifetimeValue: totals._sum.grandTotal?.toFixed(2) ?? "0.00",
        lastPurchaseAt: sales.find((s) => s.status === "posted")?.soldAt ?? null,
      },
    };
  }

  /** One page of everything the customer bought, at every branch, newest first. */
  async purchases(tenantId: string, id: string, filters: { page?: number; pageSize?: number } = {}) {
    await this.getOne(tenantId, id);
    const pageSize = Math.min(Math.max(Math.trunc(filters.pageSize ?? 10) || 10, 1), 100);
    const page = Math.max(Math.trunc(filters.page ?? 1) || 1, 1);
    const where = { tenantId, customerId: id };
    const [items, total] = await Promise.all([
      this.prisma.sale.findMany({
        where,
        select: PURCHASE_SELECT,
        orderBy: [{ soldAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.sale.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  /**
   * Partial update. A customer entered with a typo at the counter used to be
   * permanent — there was no PATCH at all.
   */
  async update(tenantId: string, id: string, dto: UpdateCustomerDto) {
    await this.getOne(tenantId, id);

    const phone = dto.phone === undefined ? undefined : dto.phone?.trim() || null;
    if (phone) {
      const clash = await this.prisma.customer.findFirst({
        where: { tenantId, phone, id: { not: id } },
        select: { id: true, fullName: true },
      });
      if (clash) {
        throw new BadRequestException(
          `Phone ${phone} already belongs to ${clash.fullName}`,
        );
      }
    }

    const mutation = await this.prisma.customer.updateMany({
      where: { id, tenantId },
      data: {
        ...(dto.fullName !== undefined ? { fullName: dto.fullName.trim() } : {}),
        ...(phone !== undefined ? { phone } : {}),
        ...(dto.email !== undefined ? { email: dto.email?.trim() || null } : {}),
        ...(dto.address !== undefined
          ? { address: dto.address?.trim() || null }
          : {}),
        ...(dto.notes !== undefined ? { notes: dto.notes?.trim() || null } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });
    assertOneScopedMutation(mutation, "Customer");

    return this.getOne(tenantId, id);
  }

  async create(tenantId: string, dto: CreateCustomerDto) {
    const phone = dto.phone?.trim() || null;
    if (phone) {
      const clash = await this.prisma.customer.findFirst({
        where: { tenantId, phone },
        select: { id: true, fullName: true },
      });
      if (clash) {
        throw new BadRequestException(
          `Phone ${phone} already belongs to ${clash.fullName}`,
        );
      }
    }

    return this.prisma.customer.create({
      data: {
        tenantId,
        fullName: dto.fullName.trim(),
        phone,
        email: dto.email?.trim() || null,
        address: dto.address?.trim() || null,
        notes: dto.notes?.trim() || null,
      },
      select: CUSTOMER_SELECT,
    });
  }
}

/** The Filter menu's choices, each narrowing the list on top of the others. Unknown values filter nothing. */
function panelFilters(
  filters: DirectoryFilters,
  ctx: { owing: string[]; overdue: string[]; rule: ValidityRule; now: Date },
): Prisma.CustomerWhereInput[] {
  const out: Prisma.CustomerWhereInput[] = [];
  if (filters.owes === "over90") out.push({ id: { in: ctx.overdue } });
  else if (filters.owes === "none") out.push({ id: { notIn: ctx.owing } });

  const since = (days: number): Prisma.SaleWhereInput => ({
    status: "posted",
    soldAt: { gte: new Date(ctx.now.getTime() - days * 86_400_000) },
  });
  if (filters.lastVisit === "30" || filters.lastVisit === "90") {
    out.push({ sales: { some: since(Number(filters.lastVisit)) } });
  } else if (filters.lastVisit === "over90") {
    out.push({ sales: { some: { status: "posted" }, none: since(90) } });
  } else if (filters.lastVisit === "never") {
    out.push({ sales: { none: { status: "posted" } } });
  }

  const current: Prisma.PrescriptionWhereInput = { AND: [NOT_CANCELLED, endsFrom(ctx.rule)] };
  if (filters.prescriptions === "active") out.push({ prescriptions: { some: current } });
  else if (filters.prescriptions === "none") out.push({ prescriptions: { none: current } });
  return out;
}

type TierStep = {
  id: string;
  rank: number;
  qualifyingSpend: Prisma.Decimal | number | string;
  minVisits: number;
};

/**
 * C1 #397: the directory's membership chips. `members` is everyone enrolled now; a tier id is the
 * members whose tier in force is that one: the owner's hand-set tier while it lasts, otherwise
 * the tier reached. The follow-up lists are all for current members:
 * - `close`: the tier they reached has one above it, their 12-month spend is at least
 *   `LOYALTY_CLOSE_SHARE` of its threshold and they are at most `LOYALTY_CLOSE_VISITS` visits short.
 *   Goes by the tier reached, not a hand-set one, because that is what their next sale moves.
 * - `lapsing`: joined more than `LOYALTY_LAPSING_DAYS` ago and no member sale since then, the same
 *   rule as the loyalty report's lapsing count.
 * - `expiring`: some points expire within `LOYALTY_EXPIRING_DAYS`.
 * Anything else filters nothing.
 */
export function loyaltyFilter(
  value: string | undefined,
  now: Date,
  tiers: readonly TierStep[] = [],
): Prisma.CustomerWhereInput {
  if (!value) return {};
  const active = LoyaltyMemberStatus.active;
  if (value === LOYALTY_DIRECTORY_MEMBERS) return { loyalty: { is: { status: active } } };
  if (value === LOYALTY_DIRECTORY_LAPSING) {
    const cutoff = new Date(now.getTime() - LOYALTY_LAPSING_DAYS * 86_400_000);
    return {
      loyalty: {
        is: {
          status: active,
          enrolledAt: { lt: cutoff },
          sales: { none: { voidedAt: null, soldAt: { gte: cutoff } } },
        },
      },
    };
  }
  if (value === LOYALTY_DIRECTORY_EXPIRING) {
    const soon = new Date(now.getTime() + LOYALTY_EXPIRING_DAYS * 86_400_000);
    return {
      loyalty: {
        is: {
          status: active,
          ledgerEntries: { some: { remainingPoints: { gt: 0 }, expiresAt: { gt: now, lte: soon } } },
        },
      },
    };
  }
  if (value === LOYALTY_DIRECTORY_CLOSE) {
    const ordered = [...tiers].sort((a, b) => a.rank - b.rank);
    const steps = ordered.slice(0, -1).map((tier, index): Prisma.CustomerLoyaltyWhereInput => {
      const next = ordered[index + 1]!;
      const spendFloor = new Prisma.Decimal(next.qualifyingSpend).mul(LOYALTY_CLOSE_SHARE).toDecimalPlaces(2);
      return {
        tierId: tier.id,
        qualifyingSpend: { gte: spendFloor },
        qualifyingVisits: { gte: Math.max(0, next.minVisits - LOYALTY_CLOSE_VISITS) },
      };
    });
    // No tiers stored yet, or only one: nobody has a tier above theirs.
    if (steps.length === 0) return { id: { in: [] } };
    return { loyalty: { is: { status: active, OR: steps } } };
  }
  if (!/^[0-9a-f-]{36}$/i.test(value)) return {};
  const overrideLive: Prisma.CustomerLoyaltyWhereInput = {
    overrideTierId: { not: null },
    OR: [{ overrideUntil: null }, { overrideUntil: { gt: now } }],
  };
  return {
    loyalty: {
      is: {
        status: active,
        OR: [
          { ...overrideLive, overrideTierId: value },
          { tierId: value, NOT: overrideLive },
        ],
      },
    },
  };
}
