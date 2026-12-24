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
import { PRESCRIPTION_PEOPLE_SELECT, withPrescriptionPeople } from "./prescriptions.service";
import { businessToday, safeTimeZone } from "../common/business-date.util";
import { creditSaleBalances, owedByCustomer, sumUnpaid } from "./receivables";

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
    filters: { q?: string; status?: string; loyalty?: string; page?: number; pageSize?: number } = {},
    now = new Date(),
  ) {
    const term = filters.q?.trim();
    const pageSize = Math.min(Math.max(filters.pageSize ?? 25, 1), 100);
    const page = Math.max(filters.page ?? 1, 1);

    // #365: everyone who owes money, for the "Owes money" chip's count and its filter.
    const owing = await this.owedByCustomer(tenantId);
    // "Close to next tier" compares each member with the tier above theirs, so it needs the tiers.
    const tiers =
      filters.loyalty === LOYALTY_DIRECTORY_CLOSE
        ? await this.prisma.loyaltyTier.findMany({
            where: { tenantId },
            select: { id: true, rank: true, qualifyingSpend: true, minVisits: true },
            orderBy: { rank: "asc" },
          })
        : [];
    // The search and rewards filter, without the status: what each status tab counts within.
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
    };
    const owes: Prisma.CustomerWhereInput = { id: { in: [...owing.keys()] } };
    const where: Prisma.CustomerWhereInput = {
      ...base,
      ...(filters.status === "owes"
        ? // "Close to next tier" with no tier above anyone sets its own `id`, so keep both.
          base.id
          ? { AND: [owes] }
          : owes
        : filters.status === "active"
          ? { isActive: true }
          : filters.status === "inactive"
            ? { isActive: false }
            : {}),
    };

    const [items, total, active, inactive, owingShown] = await Promise.all([
      this.prisma.customer.findMany({
        where,
        select: {
          ...CUSTOMER_SELECT,
          _count: { select: { sales: true, prescriptions: true } },
        },
        // The id settles two people with one name, so neither is skipped or repeated across pages.
        orderBy: [{ fullName: "asc" }, { id: "asc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.customer.count({ where }),
      this.prisma.customer.count({ where: { ...base, isActive: true } }),
      this.prisma.customer.count({ where: { ...base, isActive: false } }),
      owing.size === 0 ? 0 : this.prisma.customer.count({ where: { AND: [base, owes] } }),
    ]);

    const withActivity = await this.withListActivity(tenantId, items);
    return {
      items: withActivity.map((c) => ({ ...c, owes: owing.get(c.id) ?? "0.00" })),
      total,
      page,
      pageSize,
      owesCount: owing.size,
      /** What each status tab holds under the same search and rewards filter. */
      views: { all: active + inactive, owes: owingShown, active, inactive },
      owesTotal: [...owing.values()].reduce((sum, v) => sum.add(v), new Prisma.Decimal(0)).toFixed(2),
    };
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
   * does; a prescription is active when it has no end date or ends today or later in the
   * tenant's time zone.
   */
  private async withListActivity<T extends { id: string }>(tenantId: string, items: T[]) {
    if (items.length === 0) return [];
    const ids = items.map((c) => c.id);
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { timezone: true },
    });
    const today = businessToday(safeTimeZone(tenant?.timezone));
    const [sales, prescriptions] = await Promise.all([
      this.prisma.sale.groupBy({
        by: ["customerId"],
        where: { tenantId, customerId: { in: ids }, status: "posted" },
        _max: { soldAt: true },
        _sum: { grandTotal: true },
      }),
      this.prisma.prescription.groupBy({
        by: ["customerId"],
        where: {
          tenantId,
          customerId: { in: ids },
          OR: [{ validUntil: null }, { validUntil: { gte: today } }],
        },
        _count: { _all: true },
        _min: { validUntil: true },
      }),
    ]);
    const saleBy = new Map(sales.map((g) => [g.customerId, g]));
    const rxBy = new Map(prescriptions.map((g) => [g.customerId, g]));
    return items.map((c) => {
      const sale = saleBy.get(c.id);
      const rx = rxBy.get(c.id);
      return {
        ...c,
        lastVisitAt: sale?._max.soldAt ?? null,
        spend: sale?._sum.grandTotal?.toFixed(2) ?? "0.00",
        activePrescriptions: rx?._count._all ?? 0,
        /** The soonest end date among active prescriptions; null when none ends. */
        nextPrescriptionEnd: rx?._min.validUntil ?? null,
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
  async getProfile(tenantId: string, id: string, historyLimit = 20) {
    const customer = await this.getOne(tenantId, id);

    const [sales, prescriptions, totals, creditSales] = await Promise.all([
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
          branch: { select: { name: true } },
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
      // The Account tab: every sale put on credit, with what has been paid on it and what is left.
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
    const credit = await this.prisma.customer.findFirst({
      where: { id, tenantId },
      select: {
        creditAllowed: true,
        creditLimit: true,
        _count: { select: { sales: true, prescriptions: true } },
      },
    });

    return {
      customer,
      sales,
      /** How many there are in all, voided sales included; `sales` holds only the latest. */
      counts: {
        purchases: credit?._count?.sales ?? sales.length,
        prescriptions: credit?._count?.prescriptions ?? prescriptions.length,
      },
      prescriptions: prescriptions.map(withPrescriptionPeople),
      account: {
        owes: owes.toFixed(2),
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
