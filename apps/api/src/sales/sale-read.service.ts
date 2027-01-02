import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import {
  GoodsReturnStatus,
  GoodsReturnType,
  PaymentMethod,
  Prisma,
  RoleName,
  SaleStatus,
} from "@prisma/client";
import {
  OFFLINE_SALE_SYNC_STATE_OPTIONS,
  deriveSaleChannel,
  type FallbackWindow,
  type OfflineSaleSyncState,
  type OfflineJournalCommand,
  type OfflineSaleCommand,
  type SaleChannel,
  type Signed,
} from "@pharmaceylon/shared";
import {
  addDays,
  businessToday,
  dateKeyToUtc,
  safeTimeZone,
  startOfBusinessDay,
} from "../common/business-date.util";
import { creditSaleBalances } from "../customers/receivables";
import { LoyaltyEarningService } from "../loyalty/loyalty-earning.service";
import { PrismaService } from "../prisma/prisma.service";
import { hasBarcode } from "../products/barcode.util";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { PermissionsService } from "../security/permissions.service";
import { POS_ROLLOUT_SELECT } from "../tenant/pos-rollout";
import { invoiceNoWhere } from "./invoice-no-search.util";
import { channelWhere, fallbackWindowsFromAudit } from "./sale-fallback-windows.util";
import { deriveOfflineSyncState, offlineSyncStateWhere } from "./offline-sync-state.util";
import { refundNeedsApprovalSql } from "./refund-approval-queue";
import { saleDisplayStatus, type SaleHistoryView } from "./sale-display-status";
import { SALES_EXPORT_LIMIT, salesHistoryCsv } from "./sale-history-csv";
import {
  collectedMoneyWorkSource,
  paymentRecoveryWorkSource,
  saleIncidentWorkSource,
} from "./sales-recovery-work-sources";
import { paymentRecoveryWhere } from "../terminals/support-queue-predicates";

/** Rows the Needs a look tab shows at most; Daily work holds the rest. */
const NEEDS_LOOK_LIMIT = 200;

/** Most ids one search reading may match (batches, products, customers). */
const SEARCH_ID_CAP = 200;

export type NeedsLookKind = "refund" | "payment_recovery" | "collected_money" | "incident_note";

export type NeedsLookItem = {
  /** `refund:<request id>`, `payment_recovery:<attempt id>`, `collected_money:<payment id>`, `incident:<record id>`. */
  id: string;
  kind: NeedsLookKind;
  status: string;
  detail: string;
  /** The record the item opens: refund request, card attempt, collected payment or note. */
  reference: string;
  branchId: string;
  createdAt: string;
  sale: { id: string; invoiceNo: string | null } | null;
  amount: number | null;
};

export type NeedsLookPage = { items: NeedsLookItem[]; total: number };

type NeedsLookRow = {
  id: string;
  kind: string;
  status: string;
  detail: string;
  reference: string;
  branch_id: string;
  created_at: Date;
  sale_id: string | null;
  invoice_no: string | null;
  amount: Prisma.Decimal | null;
  total: bigint;
};

const NO_SUCH_TILL = "00000000-0000-4000-8000-000000000000";
const FALLBACK_AUDIT_EVENTS = [
  "branch.pos_fallback_started",
  "branch.pos_fallback_extended",
  "branch.pos_fallback_ended",
] as const;

const SALE_PRODUCT_SELECT = { id: true, name: true, sku: true, unit: true } satisfies Prisma.ProductSelect;
const SALE_BATCH_SELECT = { id: true, batchNo: true, expiryDate: true } satisfies Prisma.BatchSelect;

/**
 * Everything a receipt / POS success state needs, in one shape. Checkout, void, refund, invoice
 * lookup and `GET /sales[/:id]` all send it to till users, who don't hold `costs.view` — so the
 * batch is named fields only, never a whole row with its cost.
 */
export const SALE_INCLUDE = {
  items: {
    include: { product: { select: SALE_PRODUCT_SELECT }, batch: { select: SALE_BATCH_SELECT } },
  },
  payments: true,
  customer: { select: { id: true, fullName: true, phone: true } },
  prescription: {
    select: { id: true, rxNumber: true, patientName: true, doctorName: true },
  },
  seller: { select: { id: true, fullName: true } },
  dispenser: { select: { id: true, fullName: true } },
  discountApprover: { select: { id: true, fullName: true } },
} satisfies Prisma.SaleInclude;

/**
 * Which branches a read covers. The till reads its own branch; the back office reads the
 * branches the caller may view sales at, which can be several.
 */
export type SaleBranchScope = string | readonly string[];

/** A refund request still in flight: prepared, or approved and waiting at the counter. */
const OPEN_REFUND_REQUEST_STATUSES = ["prepared", "approved"] as const;

/** The rows a Sales tab shows, on top of the page's filters. */
function historyViewWhere(view: SaleHistoryView): Prisma.SaleWhereInput {
  switch (view) {
    case "refunds":
      return { status: { in: ["refunded", "partially_refunded"] } };
    case "voided":
      return { status: "voided" };
    case "offline":
      return { offlineCommandId: { not: null } };
    default:
      return {};
  }
}

function branchWhere(scope: SaleBranchScope): Prisma.SaleWhereInput {
  return typeof scope === "string" ? { branchId: scope } : { branchId: { in: [...scope] } };
}

/** A sale as one row: the till's recent-sales card and the back office's Sales list. */
const BRANCH_ROLLOUT_SELECT = {
  id: true,
  name: true,
  ...POS_ROLLOUT_SELECT,
} as const;

const SALE_SUMMARY_SELECT = {
  id: true,
  invoiceNo: true,
  status: true,
  soldAt: true,
  grandTotal: true,
  terminalId: true,
  tillId: true,
  shiftId: true,
  offlineCommandId: true,
  stockPosting: true,
  branch: { select: BRANCH_ROLLOUT_SELECT },
  shift: { select: { id: true, shiftNumber: true, openedAt: true, closedAt: true } },
  customer: { select: { id: true, fullName: true, phone: true } },
  seller: { select: { id: true, fullName: true } },
  items: {
    select: {
      qty: true,
      productId: true,
      product: { select: { name: true } },
    },
  },
  payments: { select: { method: true, amount: true } },
} satisfies Prisma.SaleSelect;

type SaleSummaryRow = Prisma.SaleGetPayload<{ select: typeof SALE_SUMMARY_SELECT }>;

type RegisterRow = { id: string; tillId: string; label: string };

type AttributionContext = {
  registersByTill: Map<string, RegisterRow>;
  terminalsById: Map<string, { id: string; label: string }>;
  fallbackByBranch: Map<string, FallbackWindow[]>;
};

function saleAttribution(
  sale: Pick<
    SaleSummaryRow,
    "terminalId" | "tillId" | "shiftId" | "offlineCommandId" | "soldAt" | "branch" | "shift"
  >,
  ctx: AttributionContext,
) {
  const register = sale.tillId ? (ctx.registersByTill.get(sale.tillId) ?? null) : null;
  const channel = deriveSaleChannel(sale, sale.branch, ctx.fallbackByBranch.get(sale.branch.id) ?? []);
  const terminal = sale.terminalId ? (ctx.terminalsById.get(sale.terminalId) ?? null) : null;
  return {
    channel,
    terminal,
    register: register ? { id: register.id, tillId: register.tillId, label: register.label } : null,
    shift: sale.shift
      ? {
          id: sale.shift.id,
          shiftNumber: sale.shift.shiftNumber,
          openedAt: sale.shift.openedAt.toISOString(),
          closedAt: sale.shift.closedAt?.toISOString() ?? null,
        }
      : null,
  };
}

function saleSyncFields(
  sale: Pick<SaleSummaryRow, "offlineCommandId" | "stockPosting">,
  openCaseId: string | null,
) {
  const offlineSyncState = deriveOfflineSyncState({
    offlineCommandId: sale.offlineCommandId,
    stockPosting: sale.stockPosting,
    openDiscrepancy: Boolean(openCaseId),
  });
  return {
    offlineCommandId: sale.offlineCommandId,
    offlineSyncState,
    reconciliationCaseId: openCaseId,
  };
}

function toSaleSummary(
  sale: SaleSummaryRow,
  ctx: AttributionContext,
  openCaseId: string | null,
) {
  return {
    id: sale.id,
    invoiceNo: sale.invoiceNo,
    status: sale.status,
    soldAt: sale.soldAt.toISOString(),
    grandTotal: sale.grandTotal.toFixed(2),
    branch: { id: sale.branch.id, name: sale.branch.name },
    itemCount: sale.items.reduce((sum, i) => sum + i.qty, 0),
    customerName: sale.customer?.fullName ?? null,
    customerPhone: sale.customer?.phone ?? null,
    sellerName: sale.seller.fullName,
    // How the customer paid — refund rows are negative and don't count.
    paymentMethods: [
      ...new Set(sale.payments.filter((p) => p.amount.gt(0)).map((p) => p.method)),
    ],
    productIds: [...new Set(sale.items.map((i) => i.productId))],
    summary: sale.items
      .slice(0, 3)
      .map((i) => `${i.qty}× ${i.product.name}`)
      .join(", "),
    ...saleAttribution(sale, ctx),
    ...saleSyncFields(sale, openCaseId),
  };
}

/** The detail page reads named fields only, so a cost can't ride along on a whole row. */
const SALE_DETAIL_INCLUDE = {
  branch: { select: BRANCH_ROLLOUT_SELECT },
  shift: { select: { id: true, shiftNumber: true, openedAt: true, closedAt: true } },
  items: {
    include: {
      product: { select: SALE_PRODUCT_SELECT },
      batch: { select: SALE_BATCH_SELECT },
    },
    orderBy: { createdAt: "asc" },
  },
  payments: { orderBy: { createdAt: "asc" } },
  customer: { select: { id: true, fullName: true, phone: true } },
  prescription: {
    select: { id: true, rxNumber: true, patientName: true, doctorName: true },
  },
  seller: { select: { id: true, fullName: true } },
  dispenser: { select: { id: true, fullName: true } },
  goodsReturns: {
    where: { type: GoodsReturnType.customer, status: GoodsReturnStatus.completed },
    select: { id: true, returnNumber: true, amount: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  },
} satisfies Prisma.SaleInclude;

type SaleDetailRow = Prisma.SaleGetPayload<{ include: typeof SALE_DETAIL_INCLUDE }>;

function toSaleDetail(
  sale: SaleDetailRow,
  ctx: AttributionContext,
  openCaseId: string | null,
  offlineReceipt: { receiptNumber: string; recordedAt: string; syncedAt: string } | null,
) {
  return {
    id: sale.id,
    invoiceNo: sale.invoiceNo,
    status: sale.status,
    soldAt: sale.soldAt.toISOString(),
    subtotal: sale.subtotal.toFixed(2),
    discountTotal: sale.discountTotal.toFixed(2),
    taxTotal: sale.taxTotal.toFixed(2),
    grandTotal: sale.grandTotal.toFixed(2),
    amountPaid: sale.amountPaid.toFixed(2),
    changeDue: sale.changeDue.toFixed(2),
    // SaleItem has no sale-time cost snapshot. Current batch costs can change after a
    // receipt/repricing, so they cannot establish historical COGS, even for an owner.
    costTotal: null,
    notes: sale.notes,
    branch: { id: sale.branch.id, name: sale.branch.name },
    ...saleAttribution(sale, ctx),
    ...saleSyncFields(sale, openCaseId),
    offlineReceipt,
    customer: sale.customer,
    prescription: sale.prescription,
    seller: sale.seller,
    dispenser: sale.dispenser,
    items: sale.items.map((item) => ({
      id: item.id,
      qty: item.qty,
      unitPrice: item.unitPrice.toFixed(2),
      discountAmount: item.discountAmount.toFixed(2),
      taxAmount: item.taxAmount.toFixed(2),
      lineTotal: item.lineTotal.toFixed(2),
      unitCost: null,
      product: item.product,
      batch: {
        id: item.batch.id,
        batchNo: item.batch.batchNo,
        expiryDate: item.batch.expiryDate.toISOString().slice(0, 10),
      },
    })),
    payments: sale.payments.map((payment) => ({
      id: payment.id,
      method: payment.method,
      amount: payment.amount.toFixed(2),
      reference: payment.reference,
      createdAt: payment.createdAt.toISOString(),
    })),
    refunds: sale.goodsReturns.map((row) => ({
      id: row.id,
      returnNumber: row.returnNumber,
      amount: row.amount.toFixed(2),
      createdAt: row.createdAt.toISOString(),
    })),
  };
}

export type SaleHistoryFilters = {
  page?: number;
  pageSize?: number;
  /** One branch, or `all` for every branch the caller can view. Omitted: the active branch. */
  branchId?: string;
  /** Tenant calendar days, `YYYY-MM-DD`, both inclusive. */
  from?: string;
  to?: string;
  soldBy?: string;
  paymentMethod?: PaymentMethod;
  invoiceNo?: string;
  /**
   * The one search box (SH1 #530): a receipt number, batch number, barcode, customer phone or
   * name (with `customers.view`), exact amount, card last 4 or reference, or a product name.
   */
  q?: string;
  /** Part of the customer's phone; only digits count. Needs `customers.view`. */
  customerPhone?: string;
  /**
   * Sales with a line from this batch (exact, case ignored), voids left out: the batch trace's
   * "Show every sale". `productId` narrows it to one product's batch of that number.
   */
  batchNo?: string;
  productId?: string;
  /** Sale total bounds, both inclusive. */
  minTotal?: string;
  maxTotal?: string;
  terminalId?: string;
  registerId?: string;
  tillId?: string;
  shiftId?: string;
  channel?: SaleChannel;
  offlineSyncState?: OfflineSaleSyncState;
  /** The Sales tab: `all` (default), `refunds`, `voided` or `offline`. */
  view?: SaleHistoryView;
};

/**
 * The digits of a phone that identify the line, whatever way it was written: no separators, no
 * Sri Lankan country code (94) and no trunk 0. "+94 71 482 0937" and "071-482 0937" both give
 * "714820937", which is a substring of either stored form's digits.
 */
export function phoneSearchDigits(value: string): string {
  let digits = value.replace(/\D/g, "").replace(/^0+/, "");
  if (digits.startsWith("94") && digits.length >= 11) digits = digits.slice(2);
  return digits.replace(/^0+/, "");
}

const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;

function isDateKey(value: string): boolean {
  try {
    dateKeyToUtc(value);
    return true;
  } catch {
    return false;
  }
}

/**
 * Reading sales back: the till's recall, invoice lookup and typeahead, the back office's Sales
 * history and sale detail, and global search all go through here, so a sale reads the same
 * wherever it is looked up. Every query is scoped by tenant and by a branch scope; the
 * back-office reads derive that scope from the branches where the caller holds `sales.view`.
 */
@Injectable()
export class SaleReadService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionsService,
    @Optional() private readonly loyaltyEarning?: LoyaltyEarningService,
  ) {}

  private async tenantZone(tenantId: string): Promise<string> {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { timezone: true },
    });
    return safeTimeZone(tenant?.timezone);
  }

  /**
   * `soldAt` bounds for a run of the tenant's calendar days, `from` and `to` inclusive. Either
   * end may be left open.
   */
  private soldAtWhere(zone: string, from?: string, to?: string): Prisma.SaleWhereInput {
    if (!from && !to) return {};
    return {
      soldAt: {
        ...(from ? { gte: startOfBusinessDay(zone, from) } : {}),
        ...(to
          ? {
              lt: startOfBusinessDay(
                zone,
                addDays(dateKeyToUtc(to), 1).toISOString().slice(0, 10),
              ),
            }
          : {}),
      },
    };
  }

  /**
   * The branch's latest sales. A range keeps to the tenant's calendar days — `todayOnly` (the
   * till's "today's sales"), the last `days` business days, or one `date` (`YYYY-MM-DD`) — and
   * allows a range's worth of rows rather than the recall lane's 50.
   */
  async recent(
    tenantId: string,
    branchId: string,
    take = 12,
    range: { todayOnly?: boolean; days?: number; date?: string } = {},
  ) {
    const days = range.todayOnly ? 1 : range.days;
    const ranged = Boolean(days || range.date);
    let soldAt: Prisma.SaleWhereInput = {};
    if (ranged) {
      const zone = await this.tenantZone(tenantId);
      if (range.date && /^\d{4}-\d{2}-\d{2}$/.test(range.date)) {
        soldAt = this.soldAtWhere(zone, range.date, range.date);
      } else if (days) {
        const first = addDays(businessToday(zone), -(Math.min(Math.max(days, 1), 31) - 1));
        soldAt = this.soldAtWhere(zone, first.toISOString().slice(0, 10));
      }
    }
    const sales = await this.prisma.sale.findMany({
      where: { tenantId, branchId, ...soldAt },
      orderBy: { soldAt: "desc" },
      take: Math.min(Math.max(take, 1), ranged ? 500 : 50),
      select: SALE_SUMMARY_SELECT,
    });
    const ctx = await this.attributionContext(tenantId, [branchId], sales);
    const openCases = await this.openDiscrepancyCaseIds(
      tenantId,
      sales.map((row) => row.id),
    );
    return sales.map((row) => toSaleSummary(row, ctx, openCases.get(row.id) ?? null));
  }

  /** Invoice lookup for the POS returns lane (exact, contains, then suffix). */
  async findByInvoice(tenantId: string, scope: SaleBranchScope, invoiceNo: string) {
    const term = invoiceNo.trim().replace(/\s+/g, "");
    if (!term) throw new BadRequestException("Enter an invoice number");

    const base = { tenantId, ...branchWhere(scope) };

    const sale =
      (await this.prisma.sale.findFirst({
        where: { ...base, invoiceNo: { equals: term, mode: "insensitive" } },
        include: SALE_INCLUDE,
      })) ??
      (await this.prisma.sale.findFirst({
        where: { ...base, invoiceNo: { contains: term, mode: "insensitive" } },
        orderBy: { soldAt: "desc" },
        include: SALE_INCLUDE,
      })) ??
      (await this.prisma.sale.findFirst({
        where: { ...base, invoiceNo: { endsWith: term, mode: "insensitive" } },
        orderBy: { soldAt: "desc" },
        include: SALE_INCLUDE,
      }));

    if (!sale) throw new NotFoundException(`No sale found for invoice ${term}`);
    // C1 #397: a copy of the receipt prints the rewards box too. Its balance is the balance now.
    const loyaltyReceipt = await this.loyaltyEarning?.receiptFor(this.prisma, tenantId, sale.id);
    return loyaltyReceipt ? { ...sale, loyaltyReceipt } : sale;
  }

  /**
   * Typeahead for the POS returns lane and global search — match invoice number or customer.
   * Prefers posted sales (refundable) but still surfaces voided/refunded so cashiers
   * can see why a bill cannot be refunded again.
   */
  async searchInvoices(tenantId: string, scope: SaleBranchScope, q: string, take = 12) {
    const term = q.trim();
    if (term.length < 1) return [];

    const limit = Math.min(Math.max(take, 1), 25);

    const rows = await this.prisma.sale.findMany({
      where: {
        tenantId,
        ...branchWhere(scope),
        OR: [
          { invoiceNo: { contains: term, mode: "insensitive" } },
          {
            customer: {
              is: { fullName: { contains: term, mode: "insensitive" } },
            },
          },
          { customer: { is: { phone: { contains: term } } } },
        ],
      },
      orderBy: { soldAt: "desc" },
      take: Math.min(limit * 3, 50),
      select: {
        id: true,
        invoiceNo: true,
        status: true,
        soldAt: true,
        grandTotal: true,
        branch: { select: { id: true, name: true } },
        customer: { select: { fullName: true, phone: true } },
        seller: { select: { fullName: true } },
        payments: { select: { method: true, amount: true } },
        _count: { select: { items: true } },
      },
    });

    const statusRank = (status: SaleStatus) => {
      if (status === SaleStatus.posted) return 0;
      if (status === SaleStatus.partially_refunded) return 1;
      return 2;
    };

    return rows
      .sort((a, b) => {
        const rank = statusRank(a.status) - statusRank(b.status);
        if (rank !== 0) return rank;
        return b.soldAt.getTime() - a.soldAt.getTime();
      })
      .slice(0, limit)
      // The till shows a hit as a sale card: who sold it and how it was paid, refunds left out.
      .map(({ payments, seller, ...row }) => ({
        ...row,
        sellerName: seller.fullName,
        paymentMethods: [...new Set(payments.filter((p) => p.amount.gt(0)).map((p) => p.method))],
      }));
  }

  /**
   * Permission keys the caller holds at each branch they work at, or `null` for an owner, who
   * holds every key at every branch of the tenant (the same shortcut `RolesGuard` takes).
   */
  private async grantsByBranch(user: RequestUser): Promise<Map<string, ReadonlySet<string>> | null> {
    if (user.branchRoles.some((entry) => entry.role === RoleName.owner)) return null;
    const byBranch = new Map<string, RequestUser["branchRoles"]>();
    for (const entry of user.branchRoles) {
      byBranch.set(entry.branchId, [...(byBranch.get(entry.branchId) ?? []), entry]);
    }
    const grants = new Map<string, ReadonlySet<string>>();
    for (const [branchId, entries] of byBranch) {
      grants.set(branchId, await this.permissions.resolveGrantedKeys(entries));
    }
    return grants;
  }

  /**
   * The branches whose sales the caller may read: every active branch for an owner, otherwise
   * those where one of their roles grants `sales.view`. A role elsewhere doesn't widen it, and
   * a counter login is held to the counter's branch.
   */
  async viewableBranches(user: RequestUser) {
    const branches = await this.branchesWithSalesView(user, await this.grantsByBranch(user));
    // A counter login reaches only its own branch, whatever the person's roles elsewhere: the
    // list, a sale's activity and its notes at the till never show another branch's sales.
    return user.counter ? branches.filter((branch) => branch.id === user.counter!.branchId) : branches;
  }

  private branchesWithSalesView(
    user: RequestUser,
    grants: Map<string, ReadonlySet<string>> | null,
  ) {
    const ids = grants
      ? [...grants].filter(([, keys]) => keys.has("sales.view")).map(([branchId]) => branchId)
      : null;
    return this.prisma.branch.findMany({
      where: { tenantId: user.tenantId, isActive: true, ...(ids ? { id: { in: ids } } : {}) },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    });
  }

  /** `branchId` from a filter → the branch ids to read. Asking for a branch you can't view is a 403. */
  private async historyScope(
    user: RequestUser,
    activeBranchId: string | undefined,
    requested: string | undefined,
  ): Promise<string[]> {
    const viewable = (await this.viewableBranches(user)).map((branch) => branch.id);
    const target = requested === "all" ? undefined : (requested ?? activeBranchId);
    if (!target) return viewable;
    if (!viewable.includes(target)) {
      throw new ForbiddenException("You can't view sales at that branch");
    }
    return [target];
  }

  /**
   * The Sales list's filters as one `where`, plus the branches it reads. The list and the tab
   * counts share it, so a tab's count is always the rows that tab would show.
   */
  private async historyWhere(
    user: RequestUser,
    activeBranchId: string | undefined,
    filters: SaleHistoryFilters,
  ): Promise<{ where: Prisma.SaleWhereInput; branchIds: string[] }> {
    for (const key of ["from", "to"] as const) {
      const value = filters[key];
      if (value !== undefined && !isDateKey(value)) {
        throw new BadRequestException(`${key} must be a date (YYYY-MM-DD)`);
      }
    }
    if (filters.from && filters.to && filters.from > filters.to) {
      throw new BadRequestException("from must not be after to");
    }
    const minTotal = filters.minTotal ? new Prisma.Decimal(filters.minTotal) : null;
    const maxTotal = filters.maxTotal ? new Prisma.Decimal(filters.maxTotal) : null;
    if (minTotal && maxTotal && minTotal.gt(maxTotal)) {
      throw new BadRequestException("minTotal must not be more than maxTotal");
    }
    const phoneDigits = filters.customerPhone !== undefined ? phoneSearchDigits(filters.customerPhone) : null;
    if (phoneDigits !== null && phoneDigits.length < 4) {
      throw new BadRequestException("Enter at least 4 digits of the phone number");
    }

    const branchIds = await this.historyScope(user, activeBranchId, filters.branchId);
    const mayViewCustomers = await this.hasAtAll(user, branchIds, "customers.view");
    if (phoneDigits !== null && !mayViewCustomers) {
      throw new ForbiddenException("You can't search sales by customer phone");
    }
    const q = filters.q?.trim().replace(/\s+/g, " ") ?? "";
    const search = q ? await this.searchWhere(user.tenantId, branchIds, q, mayViewCustomers) : null;
    const invoiceNo = filters.invoiceNo?.trim().replace(/\s+/g, "");
    const batchNo = filters.batchNo?.trim();
    const counterScoped = Boolean(invoiceNo && (filters.registerId || filters.terminalId));
    const zone = filters.from || filters.to ? await this.tenantZone(user.tenantId) : null;
    const customerIds = phoneDigits ? await this.customersByPhone(user.tenantId, phoneDigits) : null;

    const [rolloutBranches, fallbackHistory, registerTillId] = await Promise.all([
      filters.channel
        ? this.prisma.branch.findMany({
            where: { tenantId: user.tenantId, id: { in: branchIds } },
            select: BRANCH_ROLLOUT_SELECT,
          })
        : Promise.resolve([]),
      filters.channel
        ? this.prisma.auditEvent.findMany({
            where: {
              tenantId: user.tenantId,
              branchId: { in: branchIds },
              eventName: { in: [...FALLBACK_AUDIT_EVENTS] },
            },
            select: { branchId: true, eventName: true, payload: true, createdAt: true },
            orderBy: { createdAt: "asc" },
          })
        : Promise.resolve([]),
      filters.registerId
        ? this.prisma.terminalCounter.findFirst({
            where: { tenantId: user.tenantId, branchId: { in: branchIds }, id: filters.registerId },
            select: { tillId: true },
          })
        : Promise.resolve(null),
    ]);
    const historicalFallbacks = filters.channel ? fallbackWindowsFromAudit(fallbackHistory) : new Map();

    const where: Prisma.SaleWhereInput = {
      tenantId: user.tenantId,
      ...branchWhere(branchIds),
      ...(zone ? this.soldAtWhere(zone, filters.from, filters.to) : {}),
      ...(filters.soldBy ? { soldBy: filters.soldBy } : {}),
      // A refund row is negative; a sale paid by cash and refunded to card wasn't "a card sale".
      ...(filters.paymentMethod
        ? { payments: { some: { method: filters.paymentMethod, amount: { gt: 0 } } } }
        : {}),
      ...(invoiceNo ? invoiceNoWhere(invoiceNo, counterScoped) : {}),
      ...(customerIds ? { customerId: { in: customerIds } } : {}),
      ...(search || batchNo
        ? {
            AND: [
              ...(search ? [search] : []),
              ...(batchNo ? batchSalesWhere(batchNo, filters.productId) : []),
            ],
          }
        : {}),
      ...(minTotal || maxTotal
        ? { grandTotal: { ...(minTotal ? { gte: minTotal } : {}), ...(maxTotal ? { lte: maxTotal } : {}) } }
        : {}),
      ...(filters.terminalId ? { terminalId: filters.terminalId } : {}),
      ...(filters.shiftId ? { shiftId: filters.shiftId } : {}),
      ...(filters.tillId
        ? { tillId: filters.tillId }
        : filters.registerId
          ? { tillId: registerTillId?.tillId ?? NO_SUCH_TILL }
          : {}),
      ...(filters.channel && rolloutBranches.length
        ? channelWhere(filters.channel, rolloutBranches, historicalFallbacks)
        : filters.channel
          ? channelWhere(filters.channel, [], historicalFallbacks)
          : {}),
      ...(filters.offlineSyncState
        ? offlineSyncStateWhere(filters.offlineSyncState)
        : {}),
    };
    return { where, branchIds };
  }

  /** Back-office Sales list: newest first, paged on the server. */
  async history(user: RequestUser, activeBranchId: string | undefined, filters: SaleHistoryFilters) {
    const page = Math.max(filters.page ?? 1, 1);
    const pageSize = Math.min(Math.max(filters.pageSize ?? DEFAULT_PAGE_SIZE, 1), MAX_PAGE_SIZE);
    const scoped = await this.historyWhere(user, activeBranchId, filters);
    const { branchIds } = scoped;
    const where: Prisma.SaleWhereInput = {
      ...scoped.where,
      ...historyViewWhere(filters.view ?? "all"),
    };

    const [rows, total] = await Promise.all([
      this.prisma.sale.findMany({
        where,
        orderBy: [{ soldAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: SALE_SUMMARY_SELECT,
      }),
      this.prisma.sale.count({ where }),
    ]);
    return {
      items: await this.historyItems(user.tenantId, branchIds, rows),
      total,
      page,
      pageSize,
    };
  }

  /** List rows with their one display status; shared by the page and the export. */
  private async historyItems(tenantId: string, branchIds: string[], rows: SaleSummaryRow[]) {
    const ctx = await this.attributionContext(tenantId, branchIds, rows);
    const openCases = await this.openDiscrepancyCaseIds(
      tenantId,
      rows.map((row) => row.id),
    );
    const flags = await this.saleAttentionFlags(tenantId, rows);
    return rows.map((row) => {
      const summary = toSaleSummary(row, ctx, openCases.get(row.id) ?? null);
      return {
        ...summary,
        displayStatus: saleDisplayStatus({
          status: row.status,
          offlineSyncState: summary.offlineSyncState,
          refundWaiting: flags.refundWaiting.has(row.id),
          paymentIssue: flags.paymentIssue.has(row.id),
        }),
      };
    });
  }

  /**
   * SH1 #530 PR 8: every sale the list's filters and tab match, as a CSV, newest first. More than
   * {@link SALES_EXPORT_LIMIT} sales is refused rather than cut short, so an export is never
   * silently incomplete. Customer columns need `customers.view` at every branch exported.
   */
  async historyExport(
    user: RequestUser,
    activeBranchId: string | undefined,
    filters: SaleHistoryFilters,
  ): Promise<{ csv: string; count: number; branchIds: string[] }> {
    const scoped = await this.historyWhere(user, activeBranchId, filters);
    // The guard checked `sales.export` at the header's branch only. Export just the branches
    // that grant it, and refuse a branch picked by name (or a scope with none) that doesn't.
    const grants = await this.grantsByBranch(user);
    const branchIds =
      grants === null
        ? scoped.branchIds
        : scoped.branchIds.filter((id) => grants.get(id)?.has("sales.export"));
    const allBranches = filters.branchId === "all" || (!filters.branchId && !activeBranchId);
    if (!branchIds.length || (!allBranches && branchIds.length < scoped.branchIds.length)) {
      throw new ForbiddenException("You can't export sales at that branch");
    }
    const where: Prisma.SaleWhereInput = {
      AND: [scoped.where, { branchId: { in: branchIds } }],
      ...historyViewWhere(filters.view ?? "all"),
    };
    const count = await this.prisma.sale.count({ where });
    if (count > SALES_EXPORT_LIMIT) {
      throw new BadRequestException(
        `These filters match ${count.toLocaleString("en")} sales; one export holds ${SALES_EXPORT_LIMIT.toLocaleString("en")}. Pick shorter dates or one branch.`,
      );
    }
    const [rows, timeZone, withCustomers] = await Promise.all([
      this.prisma.sale.findMany({
        where,
        orderBy: [{ soldAt: "desc" }, { id: "desc" }],
        take: SALES_EXPORT_LIMIT,
        select: SALE_SUMMARY_SELECT,
      }),
      this.tenantZone(user.tenantId),
      this.hasAtAll(user, branchIds, "customers.view"),
    ]);
    const items = await this.historyItems(user.tenantId, branchIds, rows);
    return {
      csv: salesHistoryCsv(items, timeZone, withCustomers),
      count: items.length,
      branchIds,
    };
  }

  /**
   * Which of these sales have something open: a refund prepared and not yet paid out or
   * cancelled, or an offline card payment held for a manager. Two queries for the whole page.
   */
  private async saleAttentionFlags(
    tenantId: string,
    rows: Array<Pick<SaleSummaryRow, "id" | "offlineCommandId" | "branch">>,
  ): Promise<{ refundWaiting: Set<string>; paymentIssue: Set<string> }> {
    if (!rows.length) return { refundWaiting: new Set(), paymentIssue: new Set() };
    const offline = rows.filter((row) => row.offlineCommandId);
    const [refunds, held] = await Promise.all([
      this.prisma.saleRefundRequest.findMany({
        where: {
          tenantId,
          saleId: { in: rows.map((row) => row.id) },
          status: { in: [...OPEN_REFUND_REQUEST_STATUSES] },
        },
        select: { saleId: true },
      }),
      offline.length
        ? this.prisma.offlineSupportRecord.findMany({
            where: {
              OR: [...new Set(offline.map((row) => row.branch.id))].map((branchId) => ({
                ...paymentRecoveryWhere(tenantId, branchId),
                saleCommandId: {
                  in: offline
                    .filter((row) => row.branch.id === branchId)
                    .map((row) => row.offlineCommandId as string),
                },
              })),
            },
            select: { branchId: true, saleCommandId: true },
          })
        : Promise.resolve([]),
    ]);
    const heldKeys = new Set(held.map((record) => `${record.branchId}:${record.saleCommandId}`));
    return {
      refundWaiting: new Set(refunds.map((request) => request.saleId)),
      paymentIssue: new Set(
        offline
          .filter((row) => heldKeys.has(`${row.branch.id}:${row.offlineCommandId}`))
          .map((row) => row.id),
      ),
    };
  }

  /**
   * How many rows each Sales tab holds under the same filters (the page's `view` is ignored),
   * and how many records wait in "Needs a look" at the branches in scope: refunds over the
   * approval line for someone who may approve them, and for managers the counters' held card
   * payments, incident notes and collected card money — the same rows Daily work shows.
   */
  async historyViews(user: RequestUser, activeBranchId: string | undefined, filters: SaleHistoryFilters) {
    const { where } = await this.historyWhere(user, activeBranchId, filters);
    // Counted over the branches the Needs a look list reads, so the badge matches the list.
    const lookBranches = await this.lookBranchIds(user, activeBranchId, filters.branchId);
    const count = (view: SaleHistoryView) =>
      this.prisma.sale.count({ where: { ...where, ...historyViewWhere(view) } });
    const [all, refunds, voided, offline, needsLook] = await Promise.all([
      count("all"),
      count("refunds"),
      count("voided"),
      count("offline"),
      this.needsLookCount(user, lookBranches),
    ]);
    return { all, refunds, voided, offline, needsLook };
  }

  private async needsLookCount(user: RequestUser, branchIds: string[]): Promise<number> {
    const sources = await this.needsLookSources(user, branchIds);
    if (!sources.length) return 0;
    const [row] = await this.prisma.$queryRaw<{ count: bigint }[]>`
      SELECT count(*)::bigint AS count FROM (${Prisma.join(sources, " UNION ALL ")}) needs_look`;
    return Number(row?.count ?? 0);
  }

  /**
   * The "Needs a look" tab: refunds over the counter limit, card payments that did not go
   * through, card money no sale explains and incident notes: refunds first (a backlog of card records must not push them past the cap), then oldest first. The rows come from
   * the same SQL as Daily work, so clearing one there clears it here. Each branch adds only the
   * kinds the caller may act on there (`returns.approve`, `tenant.management`), so an approver
   * without `sales.view` still sees their refunds.
   */
  async needsLook(
    user: RequestUser,
    activeBranchId: string | undefined,
    requested?: string,
  ): Promise<NeedsLookPage> {
    const branchIds = await this.lookBranchIds(user, activeBranchId, requested);
    const sources = await this.needsLookSources(user, branchIds);
    if (!sources.length) return { items: [], total: 0 };
    const rows = await this.prisma.$queryRaw<NeedsLookRow[]>`
      SELECT n.*, count(*) OVER ()::bigint AS total
      FROM (${Prisma.join(sources, " UNION ALL ")}) n
      ORDER BY (n.kind = 'refund') DESC, n.created_at ASC, n.id ASC
      LIMIT ${NEEDS_LOOK_LIMIT}`;
    return {
      total: Number(rows[0]?.total ?? 0),
      items: rows.map((row) => ({
        id: row.id,
        kind: row.kind as NeedsLookKind,
        status: row.status,
        detail: row.detail,
        reference: row.reference,
        branchId: row.branch_id,
        createdAt: row.created_at.toISOString(),
        sale: row.sale_id ? { id: row.sale_id, invoiceNo: row.invoice_no } : null,
        amount: row.amount === null ? null : Number(row.amount),
      })),
    };
  }

  /**
   * The branches Needs a look reads: the one asked for (else the header's), or with `all` every
   * branch the caller holds a role at (every active branch for an owner). Each branch then adds
   * only the kinds the caller may act on there, so a branch they have no say at adds nothing.
   */
  private async lookBranchIds(
    user: RequestUser,
    activeBranchId: string | undefined,
    requested: string | undefined,
  ): Promise<string[]> {
    const target = requested === "all" ? undefined : (requested ?? activeBranchId);
    if (target) return [target];
    if (user.branchRoles.some((entry) => entry.role === RoleName.owner)) {
      const branches = await this.prisma.branch.findMany({
        where: { tenantId: user.tenantId, isActive: true },
        select: { id: true },
      });
      return branches.map((branch) => branch.id);
    }
    return [...new Set(user.branchRoles.map((entry) => entry.branchId))];
  }

  /** One SELECT per branch and kind, all with the same columns. */
  private async needsLookSources(user: RequestUser, branchIds: string[]): Promise<Prisma.Sql[]> {
    if (!branchIds.length) return [];
    const grants = await this.grantsByBranch(user);
    const has = (branchId: string, key: string) => grants === null || Boolean(grants.get(branchId)?.has(key));
    const sources: Prisma.Sql[] = [];
    for (const branchId of branchIds) {
      if (has(branchId, "returns.approve")) {
        sources.push(Prisma.sql`
          SELECT 'refund:' || r.id::text AS id, 'refund' AS kind, r.status::text AS status,
            concat_ws(' · ', 'Asked by ' || u.full_name, NULLIF(r.reason, '')) AS detail,
            r.id::text AS reference, r.branch_id::text AS branch_id, r.requested_at AS created_at,
            s.id::text AS sale_id, s.invoice_no AS invoice_no, r.amount AS amount
          FROM sale_refund_request r
            JOIN sale s ON s.id = r.sale_id AND s.tenant_id = r.tenant_id AND s.branch_id = r.branch_id
            LEFT JOIN app_user u ON u.id = r.requested_by
            LEFT JOIN tenant_settings ts ON ts.tenant_id = r.tenant_id
            LEFT JOIN management_approval a
              ON a.tenant_id = r.tenant_id AND a.branch_id = r.branch_id AND a.id = r.execution_approval_id
          WHERE r.tenant_id = ${user.tenantId}::uuid AND r.branch_id = ${branchId}::uuid
            AND r.status IN ('prepared', 'approved') AND ${refundNeedsApprovalSql()}`);
      }
      if (has(branchId, "tenant.management")) {
        const work = (kind: NeedsLookKind, source: Prisma.Sql) => Prisma.sql`
          SELECT w.id, ${kind}::text AS kind, w.status::text, w.detail, w.reference, ${branchId}::text AS branch_id,
            w.created_at, NULL::text AS sale_id, NULL::text AS invoice_no, NULL::numeric AS amount
          FROM (${source}) w`;
        sources.push(
          work("payment_recovery", paymentRecoveryWorkSource(user.tenantId, branchId)),
          // No age window here: this tab replaced the queue pages, which had none.
          work("collected_money", collectedMoneyWorkSource(user.tenantId, branchId, { fresh: false })),
          work("incident_note", saleIncidentWorkSource(user.tenantId, branchId, { fresh: false })),
        );
      }
    }
    return sources;
  }

  /** Whether the caller holds `key` at every one of these branches (an owner always does). */
  private async hasAtAll(user: RequestUser, branchIds: string[], key: string): Promise<boolean> {
    const grants = await this.grantsByBranch(user);
    if (grants === null) return true;
    return branchIds.length > 0 && branchIds.every((branchId) => grants.get(branchId)?.has(key));
  }

  /**
   * What the search box matches, as one OR: a receipt number, a batch number at these branches,
   * a barcode, a phone or customer name (only with `customers.view`), an exact total, a card's
   * last 4 or reference, and product or generic names. Names are matched through the sale's own
   * lines and customer, not a capped id list, so thousands of never-sold register products
   * matching "para" can't crowd out the ones that were sold.
   */
  private async searchWhere(
    tenantId: string,
    branchIds: string[],
    q: string,
    mayViewCustomers: boolean,
  ): Promise<Prisma.SaleWhereInput> {
    const compact = q.replace(/\s+/g, "");
    const digits = compact.replace(/[^0-9]/g, "");
    const amount = compact.replace(/,/g, "");
    const or: Prisma.SaleWhereInput[] = [];
    const hasLetters = /[a-z]/i.test(q);

    if (/\d/.test(compact) && compact.length >= 3) or.push(invoiceNoWhere(compact, false));

    const [batches, barcodeProducts, phoneCustomers] = await Promise.all([
      compact.length >= 3
        ? this.prisma.batch.findMany({
            where: { tenantId, branchId: { in: branchIds }, batchNo: { equals: compact, mode: "insensitive" } },
            select: { id: true },
            take: SEARCH_ID_CAP,
          })
        : Promise.resolve([]),
      /^\d{8,14}$/.test(compact)
        ? this.prisma.product.findMany({
            where: { tenantId, ...hasBarcode(tenantId, compact) },
            select: { id: true },
            take: SEARCH_ID_CAP,
          })
        : Promise.resolve([]),
      // "+94 71 482 0937" and "071 482 0937" read as the same line, as the phone filter does.
      mayViewCustomers && !hasLetters && digits.length >= 7
        ? this.customersByPhone(tenantId, phoneSearchDigits(compact))
        : Promise.resolve([]),
    ]);

    if (batches.length) or.push({ items: { some: { batchId: { in: batches.map((b) => b.id) } } } });
    const productIds = barcodeProducts.map((product) => product.id);
    if (productIds.length) or.push({ items: { some: { productId: { in: productIds } } } });
    if (hasLetters && q.length >= 3) {
      const name = { contains: q, mode: "insensitive" as const };
      or.push({ items: { some: { product: { is: { OR: [{ name }, { genericName: name }] } } } } });
      if (mayViewCustomers) or.push({ customer: { is: { fullName: name } } });
    }
    if (phoneCustomers.length) or.push({ customerId: { in: phoneCustomers } });
    if (/^\d{1,10}(\.\d{1,2})?$/.test(amount)) or.push({ grandTotal: new Prisma.Decimal(amount) });
    // A card's last 4, or a longer terminal reference, on a payment taken (not a refund row).
    if (/^\d{4}$/.test(compact)) {
      or.push({ payments: { some: { amount: { gt: 0 }, reference: { endsWith: compact } } } });
    } else if (/^[a-z0-9-]{6,}$/i.test(compact)) {
      or.push({ payments: { some: { amount: { gt: 0 }, reference: { equals: compact, mode: "insensitive" } } } });
    }
    // Nothing the text could be: no sale matches, rather than every sale.
    return or.length ? { OR: or } : { id: { in: [] } };
  }

  /**
   * Customers whose phone holds these digits, ignoring how the phone was typed in. Phones are
   * free text ("071 482 0937", "+94714820937"), so the comparison strips non-digits in SQL.
   */
  private async customersByPhone(tenantId: string, digits: string): Promise<string[]> {
    const pattern = `%${digits}%`;
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM customer
      WHERE tenant_id = ${tenantId}::uuid
        AND phone IS NOT NULL
        AND regexp_replace(phone, '[^0-9]', '', 'g') LIKE ${pattern}
      LIMIT 200`;
    return rows.map((row) => row.id);
  }

  /** What the Sales filters offer: the branches the caller can view, and who has sold there. */
  async historyOptions(user: RequestUser) {
    const branches = await this.viewableBranches(user);
    const branchIds = branches.map((branch) => branch.id);
    const [sellers, registers, terminals] = await Promise.all([
      this.prisma.sale.findMany({
        where: { tenantId: user.tenantId, ...branchWhere(branchIds) },
        distinct: ["soldBy"],
        select: { seller: { select: { id: true, fullName: true } } },
      }),
      this.prisma.terminalCounter.findMany({
        where: { tenantId: user.tenantId, branchId: { in: branchIds }, isActive: true },
        select: { id: true, tillId: true, label: true, branchId: true },
        orderBy: [{ branchId: "asc" }, { label: "asc" }],
      }),
      this.prisma.operationalTerminal.findMany({
        where: { tenantId: user.tenantId, branchId: { in: branchIds }, retiredAt: null },
        select: { id: true, label: true, branchId: true },
        orderBy: [{ branchId: "asc" }, { label: "asc" }],
      }),
    ]);
    const shifts = await this.prisma.tillShift.findMany({
      where: {
        tenantId: user.tenantId,
        branchId: { in: branchIds },
        sales: { some: {} },
      },
      select: {
        id: true,
        shiftNumber: true,
        branchId: true,
        registerId: true,
        openedAt: true,
        closedAt: true,
        counter: { select: { label: true } },
      },
      orderBy: { openedAt: "desc" },
      take: 200,
    });
    return {
      branches,
      // The zone `from`/`to` are read in, so the web's "Today" is the same day as the API's.
      timezone: await this.tenantZone(user.tenantId),
      sellers: sellers
        .map((row) => row.seller)
        .sort((a, b) => a.fullName.localeCompare(b.fullName)),
      registers: registers.map((row) => ({
        registerId: row.id,
        tillId: row.tillId,
        label: row.label,
        branchId: row.branchId,
      })),
      terminals: terminals.map((row) => ({
        terminalId: row.id,
        label: row.label,
        branchId: row.branchId,
      })),
      shifts: shifts.map((row) => ({
        shiftId: row.id,
        shiftNumber: row.shiftNumber,
        branchId: row.branchId,
        registerId: row.registerId,
        registerLabel: row.counter.label,
        openedAt: row.openedAt.toISOString(),
        closedAt: row.closedAt?.toISOString() ?? null,
      })),
      offlineSyncStates: [...OFFLINE_SALE_SYNC_STATE_OPTIONS],
    };
  }

  /**
   * One sale for the back office, at any branch the caller can view — so a row from "All
   * branches" opens without switching branch. Historical costs are unavailable until sales
   * store a sale-time cost snapshot.
   * A sale outside that scope is a 404, not a 403, so its existence isn't confirmed.
   */
  async detail(user: RequestUser, id: string) {
    const grants = await this.grantsByBranch(user);
    const branchIds = (await this.branchesWithSalesView(user, grants)).map((branch) => branch.id);
    const sale = await this.prisma.sale.findFirst({
      where: { id, tenantId: user.tenantId, ...branchWhere(branchIds) },
      include: SALE_DETAIL_INCLUDE,
    });
    if (!sale) throw new NotFoundException("Sale not found");
    const ctx = await this.attributionContext(user.tenantId, branchIds, [sale]);
    const openCases = await this.openDiscrepancyCaseIds(user.tenantId, [sale.id]);
    const offlineReceipt = await this.offlineReceiptForSale(
      user.tenantId,
      sale.branchId,
      sale.offlineCommandId,
    );
    const detail = toSaleDetail(sale, ctx, openCases.get(sale.id) ?? null, offlineReceipt);
    const flags = await this.saleAttentionFlags(user.tenantId, [
      { id: sale.id, offlineCommandId: sale.offlineCommandId, branch: sale.branch },
    ]);
    return {
      ...detail,
      credit: await this.saleCredit(user, sale),
      displayStatus: saleDisplayStatus({
        status: sale.status,
        offlineSyncState: detail.offlineSyncState,
        refundWaiting: flags.refundWaiting.has(sale.id),
        paymentIssue: flags.paymentIssue.has(sale.id),
      }),
    };
  }

  /**
   * What the customer has paid back on this sale's credit and still owes, by the same rule as
   * their customer page. That is customer information, so it needs `customers.view` at the branch.
   */
  private async saleCredit(
    user: RequestUser,
    sale: { id: string; branchId: string; payments: ReadonlyArray<{ method: PaymentMethod }> },
  ): Promise<{ paidBack: string; owed: string } | null> {
    if (!sale.payments.some((payment) => payment.method === PaymentMethod.credit)) return null;
    if (!(await this.hasAtAll(user, [sale.branchId], "customers.view"))) return null;
    const [balance] = await creditSaleBalances(this.prisma, user.tenantId, { saleIds: [sale.id] });
    return balance
      ? { paidBack: balance.paid.toFixed(2), owed: balance.unpaid.toFixed(2) }
      : null;
  }

  private async openDiscrepancyCaseIds(
    tenantId: string,
    saleIds: readonly string[],
  ): Promise<Map<string, string>> {
    const ids = [...new Set(saleIds)];
    if (!ids.length) return new Map();
    const rows = await this.prisma.offlineStockDiscrepancy.findMany({
      where: { tenantId, saleId: { in: ids }, status: "open" },
      select: { saleId: true, id: true },
    });
    return new Map(rows.map((row) => [row.saleId, row.id]));
  }

  private async offlineReceiptForSale(
    tenantId: string,
    branchId: string,
    offlineCommandId: string | null,
  ): Promise<{ receiptNumber: string; recordedAt: string; syncedAt: string } | null> {
    if (!offlineCommandId) return null;
    const row = await this.prisma.terminalCommandReceipt.findFirst({
      where: { tenantId, branchId, commandId: offlineCommandId },
      select: { recordedAt: true, command: true },
    });
    if (!row) return null;
    const signed = row.command as Signed<OfflineJournalCommand>;
    const payload: OfflineJournalCommand =
      signed && typeof signed === "object" && "payload" in signed
        ? signed.payload
        : (row.command as OfflineJournalCommand);
    if (payload.kind !== "ordinary_sale") return null;
    const sale = payload as OfflineSaleCommand;
    const receiptNumber = sale.receiptNumber;
    if (typeof receiptNumber !== "string") return null;
    const syncedAt = row.recordedAt.toISOString();
    if (typeof sale.occurredAt === "number" && Number.isFinite(sale.occurredAt)) {
      return {
        receiptNumber,
        recordedAt: new Date(sale.occurredAt).toISOString(),
        syncedAt,
      };
    }
    return { receiptNumber, recordedAt: syncedAt, syncedAt };
  }

  private async attributionContext(
    tenantId: string,
    branchIds: readonly string[],
    sales: ReadonlyArray<{ tillId: string | null; terminalId: string | null; branch: { id: string } }>,
  ): Promise<AttributionContext> {
    const tillIds = [...new Set(sales.map((s) => s.tillId).filter((id): id is string => Boolean(id)))];
    const terminalIds = [...new Set(sales.map((s) => s.terminalId).filter((id): id is string => Boolean(id)))];
    const [registers, terminals, auditRows] = await Promise.all([
      tillIds.length
        ? this.prisma.terminalCounter.findMany({
            where: { tenantId, branchId: { in: [...branchIds] }, tillId: { in: tillIds } },
            select: { id: true, tillId: true, label: true },
          })
        : Promise.resolve([]),
      terminalIds.length
        ? this.prisma.operationalTerminal.findMany({
            where: { tenantId, branchId: { in: [...branchIds] }, id: { in: terminalIds } },
            select: { id: true, label: true },
          })
        : Promise.resolve([]),
      this.prisma.auditEvent.findMany({
        where: {
          tenantId,
          branchId: { in: [...branchIds] },
          eventName: { in: [...FALLBACK_AUDIT_EVENTS] },
        },
        select: { branchId: true, eventName: true, payload: true, createdAt: true },
        orderBy: { createdAt: "asc" },
      }),
    ]);
    return {
      registersByTill: new Map(registers.map((row) => [row.tillId, row])),
      terminalsById: new Map(terminals.map((row) => [row.id, row])),
      fallbackByBranch: fallbackWindowsFromAudit(auditRows),
    };
  }
}

/** A batch's sales for the batch trace: a line from the batch, and never a voided sale. */
function batchSalesWhere(batchNo: string, productId: string | undefined): Prisma.SaleWhereInput[] {
  return [
    { status: { not: SaleStatus.voided } },
    {
      items: {
        some: {
          ...(productId ? { productId } : {}),
          batch: { is: { batchNo: { equals: batchNo, mode: "insensitive" } } },
        },
      },
    },
  ];
}
