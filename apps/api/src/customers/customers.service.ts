import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { LoyaltyMemberStatus, Prisma } from "@prisma/client";
import { assertOneScopedMutation } from "../common/scoped-mutation.util";
import { PrismaService } from "../prisma/prisma.service";
import { CreateCustomerDto } from "./dto/create-customer.dto";
import { UpdateCustomerDto } from "./dto/update-customer.dto";
import { PRESCRIPTION_PEOPLE_SELECT, withPrescriptionPeople } from "./prescriptions.service";
import { businessToday, safeTimeZone } from "../common/business-date.util";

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
    const where: Prisma.CustomerWhereInput = {
      tenantId,
      ...(filters.status === "owes"
        ? { id: { in: [...owing.keys()] } }
        : {}),
      ...(filters.status === "active"
        ? { isActive: true }
        : filters.status === "inactive"
          ? { isActive: false }
          : {}),
      ...loyaltyFilter(filters.loyalty, now),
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

    const [items, total] = await Promise.all([
      this.prisma.customer.findMany({
        where,
        select: {
          ...CUSTOMER_SELECT,
          _count: { select: { sales: true, prescriptions: true } },
        },
        orderBy: { fullName: "asc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.customer.count({ where }),
    ]);

    const withActivity = await this.withListActivity(tenantId, items);
    return {
      items: withActivity.map((c) => ({ ...c, owes: owing.get(c.id) ?? "0.00" })),
      total,
      page,
      pageSize,
      owesCount: owing.size,
      owesTotal: [...owing.values()].reduce((sum, v) => sum.add(v), new Prisma.Decimal(0)).toFixed(2),
    };
  }

  /**
   * What each customer owes on account (#365), by customer id, for customers who owe more than
   * nothing. There is no settlement ledger yet, so this is the credit tendered on their posted
   * and part-refunded sales, net of any refund placed back on credit: the same rule as the
   * dashboard's receivables figure (analytics financialSnapshot), so the two always agree.
   */
  async owedByCustomer(tenantId: string): Promise<Map<string, string>> {
    const rows = await this.prisma.$queryRaw<{ customerId: string; owes: string }[]>`
      SELECT s.customer_id AS "customerId", SUM(p.amount)::numeric(14, 2)::text AS owes
      FROM sale_payment p
      JOIN sale s ON s.id = p.sale_id AND s.tenant_id = p.tenant_id
      WHERE p.tenant_id = ${tenantId}::uuid
        AND p.method = 'credit'
        AND s.status IN ('posted', 'partially_refunded')
        AND s.customer_id IS NOT NULL
      GROUP BY s.customer_id
      HAVING SUM(p.amount) > 0`;
    return new Map(rows.map((r) => [r.customerId, r.owes]));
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

    const [sales, prescriptions, totals] = await Promise.all([
      this.prisma.sale.findMany({
        where: { tenantId, customerId: id },
        select: {
          id: true,
          invoiceNo: true,
          status: true,
          soldAt: true,
          grandTotal: true,
          branch: { select: { name: true } },
          prescription: { select: { id: true, rxNumber: true } },
          _count: { select: { items: true } },
        },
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
        take: 20,
      }),
      // Lifetime value counts posted sales only — a voided or refunded sale is
      // not spend, and showing it as such would misread the relationship.
      this.prisma.sale.aggregate({
        where: { tenantId, customerId: id, status: "posted" },
        _sum: { grandTotal: true },
        _count: true,
      }),
    ]);

    return {
      customer,
      sales,
      prescriptions: prescriptions.map(withPrescriptionPeople),
      stats: {
        postedSaleCount: totals._count,
        lifetimeValue: totals._sum.grandTotal?.toFixed(2) ?? "0.00",
        lastPurchaseAt: sales.find((s) => s.status === "posted")?.soldAt ?? null,
      },
    };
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

/**
 * C1 #397: the directory's membership chips. `members` is everyone enrolled now; a tier id is the
 * members whose tier in force is that one: the owner's hand-set tier while it lasts, otherwise
 * the tier reached. Anything else filters nothing.
 */
export function loyaltyFilter(value: string | undefined, now: Date): Prisma.CustomerWhereInput {
  if (!value) return {};
  if (value === "members") return { loyalty: { is: { status: LoyaltyMemberStatus.active } } };
  if (!/^[0-9a-f-]{36}$/i.test(value)) return {};
  const overrideLive: Prisma.CustomerLoyaltyWhereInput = {
    overrideTierId: { not: null },
    OR: [{ overrideUntil: null }, { overrideUntil: { gt: now } }],
  };
  return {
    loyalty: {
      is: {
        status: LoyaltyMemberStatus.active,
        OR: [
          { ...overrideLive, overrideTierId: value },
          { tierId: value, NOT: overrideLive },
        ],
      },
    },
  };
}
