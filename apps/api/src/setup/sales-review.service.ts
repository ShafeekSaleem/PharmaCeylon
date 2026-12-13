import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  COUNTER_OFFLINE_RULES,
  ONLINE_PAYMENT_METHOD_LABELS,
  SALES_REVIEW_SECTIONS,
  defaultCounterPolicy,
  effectiveDefaultPaymentMethod,
  formatAmount,
  parseSalesReviewRecord,
  parseStoredCounterPolicy,
  type CounterPolicy,
  type SalesReviewRecord,
  type SalesReviewSection,
  type SalesReviewSectionKey,
  type SalesReviewView,
} from "@pharmaceylon/shared";
import { AuditService } from "../audit/audit.service";
import { PrismaService } from "../prisma/prisma.service";

const ROLE_LABELS: Record<string, string> = {
  owner: "Owners",
  manager: "Managers",
  pharmacist: "Pharmacists",
  cashier: "Cashiers",
  inventory_clerk: "Inventory clerks",
};

/**
 * OB1 B2 "Review how you sell". Reads today's selling settings for a branch as four sections
 * and records the owner's confirmation of each. Once every section is confirmed the branch's
 * `sales_settings` step is complete (`salesSettingsReviewedAt`), the same field the old single
 * confirm wrote, so readiness and selling rules do not change.
 */
@Injectable()
export class SalesReviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async get(tenantId: string, branchId: string): Promise<SalesReviewView> {
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, tenantId },
      select: {
        id: true,
        name: true,
        city: true,
        pharmacyLicenceNo: true,
        counterPolicy: true,
        salesReview: true,
        tenant: { select: { displayName: true, currency: true } },
      },
    });
    if (!branch) throw new NotFoundException("Branch not found");
    const [settings, nomination] = await Promise.all([
      this.prisma.tenantSettings.findUnique({ where: { tenantId } }),
      this.prisma.offlineTerminalNomination.findFirst({
        where: {
          tenantId,
          branchId,
          enrollment: { revokedAt: null, terminal: { retiredAt: null } },
        },
        select: { terminalId: true },
      }),
    ]);
    const offlineCounter = nomination
      ? await this.prisma.operationalTerminal.findFirst({
          where: { id: nomination.terminalId, tenantId },
          select: { label: true },
        })
      : null;
    const parsed = parseStoredCounterPolicy(branch.counterPolicy);
    const policy: CounterPolicy = parsed.ok
      ? parsed.value
      : defaultCounterPolicy();
    const record = parseSalesReviewRecord(branch.salesReview);
    const currency = branch.tenant.currency || "LKR";
    const money = (value: Prisma.Decimal | number | null | undefined) =>
      `${currency} ${formatAmount(Number(value ?? 0))}`;
    const percent = (value: Prisma.Decimal | number | null | undefined) =>
      `${Number(value ?? 0).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;

    const priceTolerance = Number(
      settings?.purchasePriceVarianceTolerancePercent ?? 0,
    );
    const poThreshold = settings?.approvalRequiredPurchaseOrderThreshold;
    const selfApprovers = (
      settings?.selfApprovalRoleKeys ?? ["owner", "manager"]
    ).map((key, index) => {
      const label = ROLE_LABELS[key] ?? key;
      return index === 0 ? label : label.toLowerCase();
    });

    const showParts = [
      (settings?.receiptShowLogo ?? true) ? "Logo" : null,
      (settings?.receiptShowVatBreakdown ?? true) ? "VAT breakdown" : null,
      (settings?.receiptShowStaffName ?? true) ? "seller name" : null,
      settings?.receiptShowLoyaltyPoints ? "loyalty points" : null,
    ].filter((part): part is string => part !== null);
    const copies = settings?.receiptCopies ?? 1;
    const paper = settings?.receiptPaperSize ?? "80mm";
    const header =
      settings?.receiptHeaderText?.trim() || branch.tenant.displayName;
    const footer = settings?.receiptFooterText?.trim() || "Thank you";

    const methods = [
      "Cash",
      ...policy.onlinePaymentMethods.map(
        (method) => ONLINE_PAYMENT_METHOD_LABELS[method],
      ),
    ];
    const startsAs = effectiveDefaultPaymentMethod(
      settings?.posDefaultPaymentMethod ?? "cash",
      policy.onlinePaymentMethods,
    );
    const merchants = policy.externalCardMerchants;

    const sections: Omit<SalesReviewSection, "confirmedAt">[] = [
      {
        key: "approvals",
        title: "Approvals",
        description: "Who has to agree before the counter can go ahead",
        href: "/settings/approval-rules",
        rows: [
          {
            label: "Discounts up to",
            value: `${percent(settings?.posMaxDiscountPercent ?? 10)} without approval`,
          },
          {
            label: "Purchase orders",
            value:
              poThreshold == null
                ? "No approval needed"
                : `Over ${money(poThreshold)} need approval`,
          },
          {
            label: "Price higher than the order on delivery",
            value:
              priceTolerance > 0
                ? `More than ${percent(priceTolerance)} needs approval`
                : "Any rise needs approval",
          },
          {
            label: "Who may approve their own",
            value: selfApprovers.length ? joinList(selfApprovers) : "Nobody",
          },
        ],
      },
      {
        key: "receipts",
        title: "Receipts",
        description: "Printed after every sale",
        href: "/settings/receipts",
        rows: [
          {
            label: "Paper",
            value: `${paper.replace("mm", " mm")} roll, ${copies} ${copies === 1 ? "copy" : "copies"}`,
          },
          {
            label: "Shows",
            value: showParts.length
              ? showParts.join(", ")
              : "Items and total only",
          },
          { label: "Footer", value: footer },
        ],
      },
      {
        key: "payments",
        title: "Ways to pay",
        description: "From the setup wizard",
        href: "/settings/payments",
        rows: [
          { label: "Turned on", value: joinList(methods) },
          {
            label: "New sales start as",
            value:
              startsAs === "card"
                ? "Card"
                : startsAs === "split"
                  ? "Cash and card"
                  : "Cash",
          },
          ...(policy.onlinePaymentMethods.includes("card")
            ? [
                {
                  label: "Card machine",
                  value: merchants.length
                    ? merchants
                        .map((m) => `${m.provider} ${m.merchantId}`)
                        .join(", ")
                    : "Not named yet",
                },
              ]
            : []),
        ],
      },
      {
        key: "offline",
        title: "When the internet drops",
        description: `Offline selling at ${branch.name}`,
        href: "/settings/offline-selling",
        rows: policy.offlineEnabled
          ? [
              {
                label: "Sells offline",
                value: offlineCounter?.label ?? "No counter chosen yet",
              },
              {
                label: "Card while offline",
                value: policy.offlineExternalCardEnabled
                  ? "Card machine, entered by hand"
                  : "Cash only",
              },
              {
                label: "Never offline",
                value: "Prescription and controlled medicines, discounts",
              },
              {
                label: "Offline permission lasts",
                value: `${COUNTER_OFFLINE_RULES.permissionHours} hours, then the counter must reconnect`,
              },
            ]
          : [
              {
                label: "Sells offline",
                value: "No, counters stop until the internet is back",
              },
              {
                label: "To change it",
                value: "Turn on offline selling and choose one counter",
              },
            ],
      },
    ];

    const full = sections.map((section) => ({
      ...section,
      confirmedAt: record[section.key]?.at ?? null,
    }));
    const confirmedCount = full.filter((s) => s.confirmedAt).length;
    const subline = [branch.city, branch.pharmacyLicenceNo]
      .filter(Boolean)
      .join(" · ");
    return {
      branchId: branch.id,
      branchName: branch.name,
      sections: full,
      receipt: {
        header,
        subline: subline || branch.name,
        footer,
        paperSize: paper,
      },
      confirmedCount,
      allConfirmed: confirmedCount === SALES_REVIEW_SECTIONS.length,
    };
  }

  /** Confirms one or more sections. Completes the `sales_settings` step once all are. */
  async confirm(
    tenantId: string,
    branchId: string,
    userId: string,
    keys: SalesReviewSectionKey[],
  ): Promise<SalesReviewView> {
    const unique = [...new Set(keys)];
    if (unique.length === 0)
      throw new ConflictException("Choose at least one section to confirm.");
    await this.prisma.$transaction(async (tx) => {
      const [branch] = await tx.$queryRaw<
        { sales_review: unknown; sales_settings_reviewed_at: Date | null }[]
      >`SELECT sales_review, sales_settings_reviewed_at FROM branch
          WHERE id = ${branchId}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE`;
      if (!branch) throw new NotFoundException("Branch not found");
      const at = new Date();
      const record: SalesReviewRecord = parseSalesReviewRecord(
        branch.sales_review,
      );
      for (const key of unique)
        record[key] = { at: at.toISOString(), by: userId };
      const complete = SALES_REVIEW_SECTIONS.every((key) => record[key]);
      await tx.branch.updateMany({
        where: { id: branchId, tenantId },
        data: {
          salesReview: record as Prisma.InputJsonValue,
          ...(complete && !branch.sales_settings_reviewed_at
            ? { salesSettingsReviewedAt: at }
            : {}),
        },
      });
      await this.audit.log(
        {
          tenantId,
          branchId,
          actorUserId: userId,
          eventName: "onboarding.sales_review_confirmed",
          entityName: "branch",
          entityId: branchId,
          payload: { sections: unique, allConfirmed: complete },
        },
        tx,
      );
      if (complete && !branch.sales_settings_reviewed_at) {
        await this.audit.log(
          {
            tenantId,
            branchId,
            actorUserId: userId,
            eventName: "onboarding.sales_settings_confirmed",
            entityName: "branch",
            entityId: branchId,
          },
          tx,
        );
      }
    });
    return this.get(tenantId, branchId);
  }
}

function joinList(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
