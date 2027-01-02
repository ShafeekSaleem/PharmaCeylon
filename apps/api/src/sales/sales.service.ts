import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  PaymentMethod,
  Prisma,
  RoleName,
  SaleStatus,
  SaleStockPosting,
  StockMovementType,
  GoodsReturnStatus,
  GoodsReturnType,
} from "@prisma/client";
import { randomUUID } from "node:crypto";
import { nextDocumentNumber } from "../common/document-sequence.util";
import { IDEMPOTENCY_SCOPE } from "../common/idempotency.constants";
import {
  isPrismaUniqueFieldError,
  normalizeIdempotencyKey,
} from "../common/idempotency.util";
import { PrismaService } from "../prisma/prisma.service";
import { AuditService } from "../audit/audit.service";
import { businessToday, safeTimeZone } from "../common/business-date.util";
import { LoyaltyEarningService } from "../loyalty/loyalty-earning.service";
import { classifyLoyaltyItem, memberDiscountCents, toCents } from "../loyalty/loyalty-math";
import { LoyaltyRedemptionService } from "../loyalty/loyalty-redemption.service";
import { StockService } from "../inventory/stock/stock.service";
import { blockedBatchIds } from "../inventory/stock/sale-blocks";
import { TaxService } from "../pricing/tax.service";
import { CheckoutDto } from "./dto/checkout.dto";
import {
  REFUND_REASON_LABELS,
  RefundSaleDto,
  type RefundDisposition,
} from "./dto/refund-sale.dto";
import { allocateRefund } from "./refund-allocation";
import { readValidityRule, validityOf } from "../customers/prescription-validity";
import { assertCreditSaleAllowed } from "../customers/receivables";
import { meetsApprovalThreshold } from "../common/approval-threshold.util";
import type { ActorAccess } from "../security/access.service";
import { PharmacistApprovalService } from "./pharmacist-approval.service";
import { ApproverCoSignService } from "./approver-cosign.service";
import { softRxMatchWarnings } from "./rx-match.util";
import { SetupReadinessService } from "../setup/setup-readiness.service";
import {
  getSaleReturnableByLine,
  refundUnitPrice,
  saleLineKey,
  totalRemainingQty,
} from "./sale-returnable";
import { SALE_INCLUDE } from "./sale-read.service";
import { CHECKOUT_SEALED_SCOPE, lockCheckoutKey } from "./checkout-lock";
import type { CommandProvenance } from "../terminals/command-provenance";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { OperatingHoursEvidence } from "../terminals/operating-hours.evidence";
import { TerminalTrustService } from "../terminals/terminal-trust.service";
import { TillShiftsService } from "../terminals/shifts/till-shifts.service";
import {
  type ClinicalEvidence,
  PharmacistRegistrationService,
} from "../clinical/pharmacist-registration.service";
import { POS_ROLLOUT_SELECT, resolvePosRollout } from "../tenant/pos-rollout";

/**
 * D-W1 (P1 #47): a branch live on PharmaCeylon POS sells, voids and refunds at its enrolled
 * counters, so the browser may not, owners included. A running fallback lifts this for that
 * branch only, so it is never left unable to sell. Read on the caller's transaction.
 */
async function assertWebPosOpen(
  tx: Prisma.TransactionClient,
  tenantId: string,
  branchId: string,
  what: string,
): Promise<void> {
  const branch = await tx.branch.findFirst({ where: { id: branchId, tenantId }, select: POS_ROLLOUT_SELECT });
  if (branch && resolvePosRollout(branch).state === "live")
    throw new ForbiddenException({
      code: "SALE_AT_COUNTER",
      message: `This branch uses PharmaCeylon POS: ${what} at a counter.`,
    });
}

function d(s: string): Prisma.Decimal {
  return new Prisma.Decimal(s);
}

const prescriptionCancelled = (rxNumber: string) =>
  new BadRequestException({
    code: "PRESCRIPTION_CANCELLED",
    message: `${rxNumber} was cancelled and can't be dispensed. Link another prescription.`,
  });

function isBatchExpired(expiryDate: Date, todayUtc: Date): boolean {
  const exp = new Date(expiryDate);
  const expUtc = new Date(
    Date.UTC(exp.getUTCFullYear(), exp.getUTCMonth(), exp.getUTCDate()),
  );
  return expUtc < todayUtc;
}

/** Thrown inside the checkout transaction when the same key's first attempt has committed. */
class CheckoutReplay extends Error {
  constructor(readonly saleId: string) {
    super("checkout replay");
  }
}

/**
 * P5 #51 (approved D1): an offline sale whose stock is still waiting on its discrepancy case took
 * nothing off the shelf in the books, so a void or refund would put back stock that was never
 * taken. It waits for the case to be accounted for.
 */
function assertStockPosted(sale: { stockPosting?: SaleStockPosting }): void {
  if (sale.stockPosting === SaleStockPosting.pending_reconciliation)
    throw new ConflictException({
      code: "STOCK_POSTING_PENDING",
      message: "This offline sale's stock is still being reconciled. Resolve its stock review before a void or refund.",
    });
}

/** `INV-YYMM-000123` — human-readable at the counter, unique per branch. */
async function nextInvoiceNo(
  tx: Prisma.TransactionClient,
  tenantId: string,
  branchId: string,
): Promise<string> {
  const now = new Date();
  const period = `${String(now.getUTCFullYear()).slice(2)}${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  return nextDocumentNumber(
    tx,
    tenantId,
    branchId,
    "sale",
    `INV-${period}-`,
    6,
  );
}

type BranchRoleEntry = { branchId: string; role: RoleName };

/** Who dispenses a sale's controlled lines: a PIN co-signer, or the seller alone. */
type ClinicalCheck =
  | { kind: "co_sign"; userId: string; name: string }
  | { kind: "self"; userId: string };

/** Who approved a discount over the limit: the seller under their own authority, or a co-signer. */
type DiscountAuthority = {
  kind: "self" | "co_sign";
  userId: string;
  name: string | null;
  limitPercent: number;
  maxPercent: number;
};

export const REFUND_SALE_INCLUDE = {
  items: {
    include: {
      product: {
        select: { id: true, isControlled: true, requiresPrescription: true, name: true },
      },
    },
  },
  customer: { select: { fullName: true } },
  payments: { select: { method: true, amount: true } },
  // Customer payments that still stand against the sale's credit: that part is paid, so it can
  // no longer be "refunded to credit".
  customerPaymentAllocations: { where: { payment: { voidedAt: null } }, select: { amount: true } },
} as const;
export type RefundSale = Prisma.SaleGetPayload<{ include: typeof REFUND_SALE_INCLUDE }>;
export type PlannedRefundLine = {
  productId: string;
  batchId: string;
  qty: number;
  unitPrice: Prisma.Decimal;
  disposition: RefundDisposition;
};
export type RefundPlan = {
  requested: PlannedRefundLine[];
  refundTotal: Prisma.Decimal;
  remainingBefore: number;
};

/** The stored reason: the listed reason, with the cashier's note when there is one. */
export function refundReason(dto: { reasonCode?: keyof typeof REFUND_REASON_LABELS; reason?: string }): string {
  const note = dto.reason?.trim() || null;
  if (!dto.reasonCode && !note) throw new BadRequestException("Choose a reason for the refund");
  if (dto.reasonCode === "other" && !note) {
    throw new BadRequestException("Say what the reason is when it's Other");
  }
  return dto.reasonCode
    ? note && dto.reasonCode !== "other"
      ? `${REFUND_REASON_LABELS[dto.reasonCode]} — ${note}`
      : (note ?? REFUND_REASON_LABELS[dto.reasonCode])
    : note!;
}

@Injectable()
export class SalesService {
  private static readonly VOID_ROLES: RoleName[] = [
    RoleName.owner,
    RoleName.manager,
    RoleName.pharmacist,
  ];

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly tax: TaxService,
    private readonly pharmacistApproval: PharmacistApprovalService,
    private readonly setupReadiness: SetupReadinessService,
    private readonly stock: StockService,
    private readonly terminalTrust?: TerminalTrustService,
    private readonly operatingHours?: OperatingHoursEvidence,
    private readonly registrations?: PharmacistRegistrationService,
    private readonly coSign?: ApproverCoSignService,
    private readonly shifts?: TillShiftsService,
    /** C1 #397: points for member sales, taken back on voids and refunds. */
    private readonly loyaltyEarning?: LoyaltyEarningService,
    /** C1 #397: points spent at the counter with the member's SMS code, given back on refunds. */
    private readonly loyaltyRedemption?: LoyaltyRedemptionService,
  ) {}

  private branchEffectiveRoles(
    branchRoles: BranchRoleEntry[],
    branchId: string,
  ): RoleName[] {
    const ownerAnywhere = branchRoles.some((b) => b.role === RoleName.owner);
    const atBranch = branchRoles
      .filter((b) => b.branchId === branchId)
      .map((b) => b.role);
    if (ownerAnywhere) {
      return [...new Set([...atBranch, RoleName.owner])];
    }
    return atBranch;
  }

  /**
   * P2b #103: line discounts. Every line's discount is between zero and its subtotal. Up to the
   * tenant's `posMaxDiscountPercent` anyone selling may give one. Above it, someone with
   * `sales.discount_override` approves: the seller themselves when their role may approve its own
   * requests (owners and managers by default, as before), otherwise a manager co-signing with their
   * till PIN on the seller's session (`discountApproval`). The PIN is checked here, before the
   * transaction, so a wrong one counts towards the lockout; the approver's authority is read live
   * again inside it (`assertDiscountApprover`). Returns who approved, or null within the limit.
   */
  private async resolveDiscountAuthority(input: {
    tenantId: string;
    branchId: string;
    userId: string;
    items: CheckoutDto["items"];
    limitPercent: number;
    coSign: CheckoutDto["discountApproval"];
  }): Promise<DiscountAuthority | null> {
    let maxPercent = 0;
    for (const item of input.items) {
      const gross = d(item.unitPrice).mul(item.qty);
      const discount = d(item.discountAmount ?? "0");
      if (discount.lt(0) || discount.gt(gross)) {
        throw new BadRequestException("Line discount must be between zero and the line subtotal");
      }
      const percent = gross.isZero() ? 0 : discount.div(gross).mul(100).toNumber();
      maxPercent = Math.max(maxPercent, percent);
    }
    if (maxPercent <= input.limitPercent) {
      // Within the limit a co-sign approves nothing, so it is not checked (or recorded).
      return null;
    }
    if (!this.coSign) throw new Error("Discounts over the limit need the approver co-sign service");
    const evidence = { limitPercent: input.limitPercent, maxPercent: Math.round(maxPercent * 100) / 100 };
    if (input.coSign?.approverUserId && input.coSign.pin) {
      const verified = await this.coSign.verify({
        tenantId: input.tenantId,
        branchId: input.branchId,
        sessionUserId: input.userId,
        coSign: input.coSign,
        purpose: "discount",
      });
      return { kind: "co_sign", userId: verified.approverUserId, name: verified.approverName, ...evidence };
    }
    if (await this.coSign.sellerMayApprove(input.tenantId, input.branchId, input.userId, "discount")) {
      return { kind: "self", userId: input.userId, name: null, ...evidence };
    }
    throw new ForbiddenException({
      code: "DISCOUNT_APPROVAL_REQUIRED",
      message: `A discount over ${input.limitPercent}% needs a manager. Ask a manager to enter their till PIN.`,
      limitPercent: input.limitPercent,
      maxPercent: evidence.maxPercent,
    });
  }

  /**
   * Prescription-required lines need a linked Rx.
   * Controlled (schedule) lines also need dispense authority: a PIN co-sign, or the seller's own
   * `sales.approve_controlled`, the permission a co-signer needs too. Returns who dispenses; the
   * checkout's transaction then decides whether their SLMC registration is checked (P1 #47).
   */
  private async resolveDispenseAuthority(input: {
    tenantId: string;
    branchId: string;
    userId: string;
    branchRoles: BranchRoleEntry[];
    products: Array<{
      id: string;
      name: string;
      isControlled: boolean;
      requiresPrescription: boolean;
    }>;
    prescriptionId: string | undefined;
    pharmacistApproval: CheckoutDto["pharmacistApproval"];
  }): Promise<{ dispensedBy: string | null; clinical: ClinicalCheck | null }> {
    const needsRx = input.products.filter(
      (p) => p.requiresPrescription || p.isControlled,
    );
    const controlled = input.products.filter((p) => p.isControlled);

    if (needsRx.length > 0 && !input.prescriptionId) {
      const names = needsRx.map((p) => p.name).join(", ");
      throw new BadRequestException({
        code: "PRESCRIPTION_REQUIRED",
        message: `A prescription must be linked before dispensing: ${names}`,
      });
    }

    if (controlled.length === 0) {
      // Rx-required only — cashier may complete once Rx is linked.
      return {
        dispensedBy: input.prescriptionId ? input.userId : null,
        clinical: null,
      };
    }

    // A named co-signer dispenses, whoever is selling: their PIN is checked here, before the
    // transaction, so a wrong one still counts towards the lockout; their registration inside it.
    if (input.pharmacistApproval?.approverUserId && input.pharmacistApproval.pin) {
      const verified = await this.pharmacistApproval.verifyApproverPin(
        input.tenantId,
        input.branchId,
        input.pharmacistApproval.approverUserId,
        input.pharmacistApproval.pin,
        input.userId,
      );
      return {
        dispensedBy: verified.approverUserId,
        clinical: { kind: "co_sign", userId: verified.approverUserId, name: verified.approverName },
      };
    }

    // The tenant's grants decide, as they do for a co-signer, not a fixed list of roles.
    if (!(await this.pharmacistApproval.hasApproverRole(input.branchRoles, input.branchId))) {
      throw new ForbiddenException({
        code: "PHARMACIST_APPROVAL_REQUIRED",
        message:
          "Controlled medicines need pharmacist approval. Ask a pharmacist to enter their till PIN, or park this sale for handoff.",
      });
    }
    return { dispensedBy: input.userId, clinical: { kind: "self", userId: input.userId } };
  }

  /**
   * P1 #47: the dispenser's current SLMC registration, on the checkout's transaction. Every
   * controlled checkout is checked, a co-signer's or a seller's dispensing alone, at a counter or
   * on the web POS, whatever the branch's desktop POS state (decided 2026-11-04). It is
   * share-locked until the sale commits, so a revocation either commits first and refuses this
   * sale, or waits for it. The refusal names who isn't registered and what the seller can do.
   * Both codes are given only after the transaction has looked up an earlier attempt with the
   * same key, so a client may take them as final on a resend.
   */
  private async assertDispenserQualified(
    tx: Prisma.TransactionClient,
    tenantId: string,
    branchId: string,
    check: ClinicalCheck,
  ): Promise<ClinicalEvidence> {
    if (!this.registrations)
      throw new Error("Controlled dispensing needs the pharmacist registration service");
    try {
      return await this.registrations.assertQualified(tx, {
        tenantId,
        branchId,
        userId: check.userId,
      });
    } catch (error) {
      const code =
        error instanceof ForbiddenException
          ? (error.getResponse() as { code?: unknown }).code
          : undefined;
      if (code !== "PHARMACIST_REQUIRED") throw error;
      throw new ForbiddenException(
        check.kind === "co_sign"
          ? {
              code: "APPROVER_NOT_QUALIFIED",
              message: `${check.name} has no current SLMC registration at this branch, so they can't co-sign controlled medicines. Choose another pharmacist, or ask the owner to record or renew the registration.`,
            }
          : {
              code: "SELLER_NOT_QUALIFIED",
              message:
                "You have no current SLMC registration at this branch. Ask a registered pharmacist to co-sign these controlled medicines, or park this sale for them.",
            },
      );
    }
  }

  /** Tender validation: never post a sale that is short-paid. */
  private resolvePayments(
    dto: CheckoutDto,
    grandTotal: Prisma.Decimal,
  ): {
    payments: Array<{
      method: PaymentMethod;
      amount: Prisma.Decimal;
      reference: string | null;
    }>;
    amountPaid: Prisma.Decimal;
    changeDue: Prisma.Decimal;
  } {
    const provided = dto.payments ?? [];
    if (provided.length === 0) {
      return {
        payments: [{ method: "cash", amount: grandTotal, reference: null }],
        amountPaid: grandTotal,
        changeDue: new Prisma.Decimal(0),
      };
    }

    const payments = provided.map((p) => {
      const amount = d(p.amount);
      if (amount.lte(0)) {
        throw new BadRequestException(
          "Each payment amount must be greater than zero",
        );
      }
      return {
        method: p.method,
        amount,
        reference: p.reference?.trim() || null,
      };
    });

    const amountPaid = payments.reduce(
      (acc, p) => acc.add(p.amount),
      new Prisma.Decimal(0),
    );
    if (amountPaid.lt(grandTotal)) {
      throw new BadRequestException(
        `Tendered ${amountPaid.toFixed(2)} is short of the ${grandTotal.toFixed(2)} due`,
      );
    }

    const nonCash = payments
      .filter((p) => p.method !== "cash")
      .reduce((acc, p) => acc.add(p.amount), new Prisma.Decimal(0));
    if (nonCash.gt(grandTotal)) {
      throw new BadRequestException(
        "Card and wallet tenders cannot exceed the amount due",
      );
    }

    return { payments, amountPaid, changeDue: amountPaid.sub(grandTotal) };
  }

  async checkout(
    tenantId: string,
    branchId: string,
    userId: string,
    branchRoles: BranchRoleEntry[],
    dto: CheckoutDto,
    idempotencyKeyRaw: string | undefined,
    /** P2: the seller's own open staff session on an enrolled counter, for attribution only. */
    counter?: { user: RequestUser; workSessionId: string },
  ) {
    const sale = await this.postCheckout(tenantId, branchId, userId, branchRoles, dto, idempotencyKeyRaw, counter);
    // C1 #397 phase 6: a member's sale comes back with its rewards box for the receipt, when the
    // pharmacy prints points. Read after the sale committed; left off when there is nothing to show.
    if (!sale || !this.loyaltyEarning) return sale;
    const loyaltyReceipt = await this.loyaltyEarning.receiptFor(this.prisma, tenantId, sale.id);
    return loyaltyReceipt ? { ...sale, loyaltyReceipt } : sale;
  }

  private async postCheckout(
    tenantId: string,
    branchId: string,
    userId: string,
    branchRoles: BranchRoleEntry[],
    dto: CheckoutDto,
    idempotencyKeyRaw: string | undefined,
    counter?: { user: RequestUser; workSessionId: string },
  ) {
    await this.setupReadiness.assertCanSell(tenantId, branchId);
    const idempotencyKey = normalizeIdempotencyKey(idempotencyKeyRaw);
    if (idempotencyKey) {
      const existing = await this.prisma.idempotencyRecord.findUnique({
        where: {
          tenantId_userId_scope_idempotencyKey: {
            tenantId,
            userId,
            scope: IDEMPOTENCY_SCOPE.checkout,
            idempotencyKey,
          },
        },
      });
      if (existing) {
        const replay = await this.prisma.sale.findFirst({
          where: { id: existing.resourceId, tenantId, branchId },
          include: SALE_INCLUDE,
        });
        if (replay) return replay;
        throw new BadRequestException(
          "Idempotency-Key is already recorded but the sale could not be replayed",
        );
      }
    }

    // C1 #397: points pay as one tender line, with the code the customer read back at this counter.
    const pointsTenders = (dto.payments ?? []).filter((p) => p.method === PaymentMethod.loyalty_points);
    if (pointsTenders.length > 0 || dto.loyaltyRedemption) {
      if (pointsTenders.length !== 1 || !dto.loyaltyRedemption) {
        throw new BadRequestException({
          code: "LOYALTY_POINTS_TENDER",
          message: "Points pay as one payment line, with the customer's checked code.",
        });
      }
      if (!counter) {
        throw new ForbiddenException({ code: "LOYALTY_COUNTER_ONLY", message: "Points can only be spent at an online counter." });
      }
      if (!dto.customerId) throw new BadRequestException("Select the member before paying with points");
      if (!this.loyaltyRedemption) throw new Error("Paying with points needs the loyalty redemption service");
    }

    const checkoutPolicy = await this.prisma.tenantSettings.findUnique({
      where: { tenantId },
      select: { posRequireCustomer: true, posMaxDiscountPercent: true },
    });
    if (checkoutPolicy?.posRequireCustomer && !dto.customerId) {
      throw new BadRequestException(
        "Select a customer before completing this sale",
      );
    }
    const discountAuthority = await this.resolveDiscountAuthority({
      tenantId,
      branchId,
      userId,
      items: dto.items,
      // Read on every checkout, never taken from the client: a limit lowered a moment ago applies.
      limitPercent: Number(checkoutPolicy?.posMaxDiscountPercent ?? 10),
      coSign: dto.discountApproval,
    });

    const productIds = [...new Set(dto.items.map((i) => i.productId))];
    const products = await this.prisma.product.findMany({
      where: { tenantId, id: { in: productIds }, isActive: true },
      select: {
        id: true,
        name: true,
        isControlled: true,
        requiresPrescription: true,
        registrationNo: true,
        nmraReferenceId: true,
        schedule: true,
      },
    });
    if (products.length !== productIds.length) {
      throw new BadRequestException("One or more products are invalid");
    }

    // C1 #397: a member discount the counter put on a line. Only on retail items, only for the
    // customer on the sale; its amount is checked against their tier inside the transaction.
    const claimsMemberDiscount = dto.items.some((i) => i.memberDiscountAmount && d(i.memberDiscountAmount).gt(0));
    if (claimsMemberDiscount) {
      const refuse = (message: string) =>
        new BadRequestException({ code: "LOYALTY_MEMBER_DISCOUNT", message });
      if (!dto.customerId) throw refuse("Choose the member before giving the member discount.");
      if (!this.loyaltyEarning) throw new Error("The member discount needs the loyalty earning service");
      for (const item of dto.items) {
        if (!item.memberDiscountAmount || d(item.memberDiscountAmount).isZero()) continue;
        const product = products.find((p) => p.id === item.productId)!;
        if (classifyLoyaltyItem(product) !== "retail")
          throw refuse(`${product.name} isn't a retail item, so it gets no member discount.`);
      }
    }

    let customerName: string | null = null;
    if (dto.customerId) {
      const customer = await this.prisma.customer.findFirst({
        where: { id: dto.customerId, tenantId },
        select: { id: true, fullName: true },
      });
      if (!customer) throw new BadRequestException("Customer not found");
      customerName = customer.fullName;
    }

    let rxWarnings: ReturnType<typeof softRxMatchWarnings> = [];
    let prescriptionRevision = 0;
    if (dto.prescriptionId) {
      const prescription = await this.prisma.prescription.findFirst({
        where: { id: dto.prescriptionId, tenantId, branchId },
        select: {
          id: true,
          rxNumber: true,
          revision: true,
          cancelledAt: true,
          issuedOn: true,
          validUntilByRule: true,
          validUntil: true,
          patientName: true,
          customerId: true,
        },
      });
      if (!prescription)
        throw new BadRequestException("Prescription not found at this branch");
      if (prescription.cancelledAt) throw prescriptionCancelled(prescription.rxNumber);
      prescriptionRevision = prescription.revision;
      // Its last day is the pharmacy's own calendar day, and with no end date written the
      // pharmacy's rule gives it one.
      if (validityOf(prescription, await readValidityRule(this.prisma, tenantId)).expired) {
        throw new BadRequestException(
          "Prescription has expired and cannot be dispensed",
        );
      }
      // Hard block only when both sides are registered customers and disagree.
      if (
        dto.customerId &&
        prescription.customerId &&
        dto.customerId !== prescription.customerId
      ) {
        throw new BadRequestException(
          "Linked prescription belongs to a different registered customer. Unlink or pick the matching customer.",
        );
      }
      rxWarnings = softRxMatchWarnings({
        patientName: prescription.patientName,
        customerName,
        prescriptionCustomerId: prescription.customerId,
        saleCustomerId: dto.customerId,
      });
    }

    const dispense = await this.resolveDispenseAuthority({
      tenantId,
      branchId,
      userId,
      branchRoles,
      products,
      prescriptionId: dto.prescriptionId,
      pharmacistApproval: dto.pharmacistApproval,
    });
    const dispensedBy = dispense.dispensedBy;
    const productNames = new Map(products.map((p) => [p.id, p.name]));
    // Set inside the transaction; `as` keeps TypeScript from narrowing it to null out here.
    let registration = null as ClinicalEvidence | null;

    try {
      const sale = await this.prisma.$transaction(async (tx) => {
        if (idempotencyKey) {
          // Same key, same lock. A resend that overlaps its first attempt (a client timeout while
          // the original still runs) waits here, then finds the committed record and replays it,
          // instead of failing on stock the original just took and being taken as a refusal.
          // Hash collisions only over-serialize.
          await lockCheckoutKey(tx, tenantId, userId, idempotencyKey);
          const committed = await tx.idempotencyRecord.findUnique({
            where: {
              tenantId_userId_scope_idempotencyKey: {
                tenantId,
                userId,
                scope: IDEMPOTENCY_SCOPE.checkout,
                idempotencyKey,
              },
            },
          });
          if (committed) throw new CheckoutReplay(committed.resourceId);
          // Someone else at the counter was told this key never landed (CheckoutResolutionService).
          const sealed = await tx.idempotencyRecord.findUnique({
            where: {
              tenantId_userId_scope_idempotencyKey: {
                tenantId,
                userId,
                scope: CHECKOUT_SEALED_SCOPE,
                idempotencyKey,
              },
            },
          });
          if (sealed)
            throw new ConflictException({
              code: "CHECKOUT_SEALED",
              message: "This sale was already recorded at the counter as never having gone through. Ring it up again.",
            });
        }
        // Attribution, not authority: the session must be the seller's own, open, on an active
        // enrollment at this branch. It serializes sales per counter on the enrollment lock.
        let attribution: { terminalId: string; tillId: string; workSessionId: string; shiftId: string } | null = null;
        if (counter) {
          if (!this.terminalTrust) throw new Error("Counter attribution needs the terminal trust service");
          if (counter.user.userId !== userId) throw new ForbiddenException("The counter session belongs to someone else");
          const { session, identity } = await this.terminalTrust.requireOpenSession(
            tx,
            counter.user,
            branchId,
            counter.workSessionId,
          );
          // P2 / D-W6: a counter sale respects the branch's mandatory selling restrictions.
          // Routine closing time stays advisory online.
          if (!this.operatingHours) throw new Error("Counter checkout needs the operating-hours provider");
          await this.operatingHours.assertMandatoryForSale(tx, tenantId, branchId);
          // P2b #103: and belongs to the seller's own open shift on that till, share-locked so the
          // shift can't close under it.
          if (!this.shifts) throw new Error("Counter checkout needs the till shift service");
          const shiftId = await this.shifts.requireForSale(tx, { tenantId, branchId, tillId: session.tillId, userId });
          attribution = { terminalId: identity.terminalId, tillId: session.tillId, workSessionId: session.id, shiftId };
        } else {
          await assertWebPosOpen(tx, tenantId, branchId, "sell");
        }
        if (dto.prescriptionId) {
          // Shared with other sales, but not with a correction or a cancellation: one of those
          // either finished before this and is seen here, or waits for the sale and is refused.
          const [rx] = await tx.$queryRaw<{ rx_number: string; revision: number; cancelled_at: Date | null }[]>`
            SELECT rx_number, revision, cancelled_at FROM prescription
            WHERE id = ${dto.prescriptionId}::uuid AND tenant_id = ${tenantId}::uuid FOR SHARE`;
          if (!rx || rx.cancelled_at) throw prescriptionCancelled(rx?.rx_number ?? "The prescription");
          if (rx.revision !== prescriptionRevision)
            throw new BadRequestException({
              code: "PRESCRIPTION_CHANGED",
              message: `${rx.rx_number} was just corrected. Link it again and check its details.`,
            });
        }
        registration = dispense.clinical
          ? await this.assertDispenserQualified(tx, tenantId, branchId, dispense.clinical)
          : null;
        // The co-signer's authority, read again on this transaction just before the sale is
        // written: a manager whose role changed after their PIN was checked doesn't approve it.
        if (discountAuthority?.kind === "co_sign") {
          await this.coSign!.assertAuthority(tx, tenantId, branchId, discountAuthority.userId, "discount");
        }
        const lines: Array<{
          productId: string;
          batchId: string;
          qty: number;
          unitPrice: Prisma.Decimal;
          discountAmount: Prisma.Decimal;
          /** C1 #397: the member's tier discount within `discountAmount`. */
          memberDiscountAmount: Prisma.Decimal;
          taxAmount: Prisma.Decimal;
          lineTotal: Prisma.Decimal;
        }> = [];

        // The pharmacy's calendar day, not the server's: a batch expiring today in Colombo must
        // stop selling at Colombo midnight, not five and a half hours later.
        const tenant = await tx.tenant.findUnique({
          where: { id: tenantId },
          select: { timezone: true },
        });
        const todayUtc = businessToday(safeTimeZone(tenant?.timezone));

        // C1 #397: the member's discount as their tier gives it now, read in this transaction.
        const memberDiscount =
          claimsMemberDiscount && dto.customerId
            ? await this.loyaltyEarning!.memberDiscountFor(tx, tenantId, dto.customerId)
            : null;
        if (claimsMemberDiscount && !memberDiscount) {
          throw new BadRequestException({
            code: "LOYALTY_MEMBER_DISCOUNT",
            message: "This customer gets no member discount now. Refresh the customer and try again.",
          });
        }
        let memberDiscountTotal = new Prisma.Decimal(0);

        // Resolved once per checkout, not per line — TenantSettings.vatRatePercent overrides
        // the env-configured PRICING_VAT_RATE_PERCENT default when a tenant has set one.
        const tenantVatSettings = await tx.tenantSettings.findUnique({
          where: { tenantId },
          select: { vatRatePercent: true },
        });
        const effectiveVatRatePercent =
          tenantVatSettings?.vatRatePercent != null
            ? Number(tenantVatSettings.vatRatePercent)
            : this.tax.getVatRatePercent();

        type BatchRow = NonNullable<Awaited<ReturnType<typeof tx.batch.findFirst>>>;
        const picks: Array<{
          item: (typeof dto.items)[number];
          batch: BatchRow | null;
          candidates: BatchRow[];
        }> = [];

        for (const item of dto.items) {
          const explicit = item.batchId != null && String(item.batchId).trim() !== "";
          if (!explicit) {
            // FEFO: non-expired, confirmed-expiry batches, earliest first. Quantities are
            // checked below, under the batch locks.
            const candidates = await tx.batch.findMany({
              where: {
                tenantId,
                branchId,
                productId: item.productId,
                isQuarantined: false,
                needsExpiryReview: false,
                expiryDate: { gte: todayUtc },
              },
              orderBy: { expiryDate: "asc" },
            });
            picks.push({ item, batch: null, candidates });
            continue;
          }

          const batch = await tx.batch.findFirst({
            where: {
              id: item.batchId!,
              tenantId,
              branchId,
              productId: item.productId,
            },
          });
          if (!batch) {
            throw new BadRequestException("Invalid batch for checkout line");
          }
          if (batch.needsExpiryReview) {
            throw new BadRequestException(
              "Confirm the actual expiry date in Inventory before selling this batch",
            );
          }
          if (batch.isQuarantined) {
            throw new BadRequestException("Batch is quarantined and cannot be sold");
          }
          if (isBatchExpired(batch.expiryDate, todayUtc)) {
            throw new BadRequestException(`Cannot sell expired batch ${batch.batchNo}`);
          }
          picks.push({ item, batch, candidates: [] });
        }

        // Lock every batch this sale could take from before reading a single quantity: two
        // tills selling the last unit now queue here instead of both succeeding.
        const lockIds = picks.flatMap((pick) =>
          pick.batch ? [pick.batch.id] : pick.candidates.map((c) => c.id),
        );
        await this.stock.lockBatches(tx, tenantId, lockIds);
        const balances = await this.stock.balances(tx, tenantId, lockIds);
        // P5 #51 (approved D1): a batch an offline discrepancy case holds is not sold from until
        // the case is accounted for. Read under the batch locks the sync also takes.
        const blocked = await blockedBatchIds(tx, tenantId, branchId, lockIds);
        const allocated = new Map<string, number>();
        const availableFor = (batchId: string) =>
          (balances.get(batchId)?.available ?? 0) - (allocated.get(batchId) ?? 0);

        for (const pick of picks) {
          const item = pick.item;
          if (pick.batch && blocked.has(pick.batch.id)) {
            throw new ConflictException({
              code: "BATCH_STOCK_REVIEW",
              message: `Batch ${pick.batch.batchNo} is paused while an offline sale's stock is reviewed. Sell another batch.`,
            });
          }
          const batch =
            pick.batch ??
            pick.candidates.find((c) => !blocked.has(c.id) && availableFor(c.id) >= item.qty) ??
            null;
          if (!batch) {
            throw new BadRequestException(
              "No sellable batch with sufficient quantity (FEFO auto-pick)",
            );
          }

          const available = availableFor(batch.id);
          if (available < item.qty) {
            const name = productNames.get(item.productId) ?? "product";
            throw new BadRequestException(
              `Insufficient stock for ${name} batch ${batch.batchNo}: ${Math.max(0, available)} available, ${item.qty} requested`,
            );
          }
          allocated.set(batch.id, (allocated.get(batch.id) ?? 0) + item.qty);

          const unitPrice = d(item.unitPrice);
          // The cashier's discount and, on a member's retail line, the member discount together.
          let discountAmount = d(item.discountAmount ?? "0");
          let memberLine = new Prisma.Decimal(0);
          if (memberDiscount && item.memberDiscountAmount && d(item.memberDiscountAmount).gt(0)) {
            const expected = memberDiscountCents(
              toCents(unitPrice.mul(item.qty)),
              memberDiscount.percent,
              toCents(discountAmount),
            );
            if (toCents(item.memberDiscountAmount) !== expected) {
              throw new BadRequestException({
                code: "LOYALTY_MEMBER_DISCOUNT",
                message: "The member discount changed. Refresh the customer and try again.",
              });
            }
            const given = d(item.memberDiscountAmount);
            memberDiscountTotal = memberDiscountTotal.add(given);
            discountAmount = discountAmount.add(given);
            memberLine = given;
          }
          const taxAmount =
            item.taxAmount !== undefined &&
            item.taxAmount !== null &&
            String(item.taxAmount).trim() !== ""
              ? d(item.taxAmount as string)
              : this.tax.computeLineVatExclusiveAtRate(
                  effectiveVatRatePercent,
                  unitPrice,
                  item.qty,
                  discountAmount,
                );
          const base = unitPrice.mul(item.qty);
          const lineTotal = base.sub(discountAmount).add(taxAmount);

          lines.push({
            productId: item.productId,
            batchId: batch.id,
            qty: item.qty,
            unitPrice,
            discountAmount,
            memberDiscountAmount: memberLine,
            taxAmount,
            lineTotal,
          });
        }

        const subtotal = lines.reduce(
          (acc, l) => acc.add(l.unitPrice.mul(l.qty)),
          new Prisma.Decimal(0),
        );
        const discountTotal = lines.reduce(
          (acc, l) => acc.add(l.discountAmount),
          new Prisma.Decimal(0),
        );
        const taxTotal = lines.reduce(
          (acc, l) => acc.add(l.taxAmount),
          new Prisma.Decimal(0),
        );
        const grandTotal = lines.reduce(
          (acc, l) => acc.add(l.lineTotal),
          new Prisma.Decimal(0),
        );
        const tender = this.resolvePayments(dto, grandTotal);
        // Customer payments: credit needs a named customer allowed credit, within their limit.
        await assertCreditSaleAllowed(
          tx,
          tenantId,
          dto.customerId,
          tender.payments
            .filter((p) => p.method === PaymentMethod.credit)
            .reduce((sum, p) => sum.add(p.amount), new Prisma.Decimal(0)),
        );

        let invoiceNo = await nextInvoiceNo(tx, tenantId, branchId);
        for (let attempt = 0; attempt < 5; attempt++) {
          try {
            const sale = await tx.sale.create({
              data: {
                tenantId,
                branchId,
                invoiceNo,
                status: SaleStatus.posted,
                subtotal,
                discountTotal,
                taxTotal,
                grandTotal,
                amountPaid: tender.amountPaid,
                changeDue: tender.changeDue,
                customerId: dto.customerId ?? null,
                prescriptionId: dto.prescriptionId ?? null,
                notes: dto.notes?.trim() || null,
                soldBy: userId,
                dispensedBy: dispensedBy,
                dispenserRegistrationId: registration?.registrationId ?? null,
                discountApprovedBy: discountAuthority?.userId ?? null,
                terminalId: attribution?.terminalId ?? null,
                tillId: attribution?.tillId ?? null,
                workSessionId: attribution?.workSessionId ?? null,
                shiftId: attribution?.shiftId ?? null,
                items: {
                  create: lines.map((l) => ({
                    tenantId,
                    productId: l.productId,
                    batchId: l.batchId,
                    qty: l.qty,
                    unitPrice: l.unitPrice,
                    discountAmount: l.discountAmount,
                    memberDiscountAmount: l.memberDiscountAmount,
                    taxAmount: l.taxAmount,
                    lineTotal: l.lineTotal,
                  })),
                },
                payments: {
                  create: tender.payments.map((p) => ({
                    tenantId,
                    method: p.method,
                    amount: p.amount,
                    reference: p.reference,
                    shiftId: attribution?.shiftId ?? null,
                  })),
                },
              },
              include: SALE_INCLUDE,
            });

            await this.stock.issue(
              tx,
              {
                tenantId,
                branchId,
                userId,
                referenceType: "sale",
                referenceId: sale.id,
              },
              lines.map((l) => ({
                productId: l.productId,
                batchId: l.batchId,
                qty: l.qty,
                movementType: StockMovementType.sale_out,
                from: "sellable" as const,
              })),
            );

            // C1 #397: points spent on the bill leave the ledger with the sale, before it earns.
            if (dto.loyaltyRedemption && attribution) {
              const pointsPaid = tender.payments.find((p) => p.method === PaymentMethod.loyalty_points)!;
              await this.loyaltyRedemption!.redeemAtCheckout(tx, {
                tenantId,
                branchId,
                saleId: sale.id,
                customerId: sale.customerId,
                workSessionId: attribution.workSessionId,
                codeId: dto.loyaltyRedemption.codeId,
                amount: pointsPaid.amount,
                grandTotal,
                soldAt: sale.soldAt,
                actorUserId: userId,
              });
            }
            // C1 #397: a member earns on the sale in the same transaction, so both stand or fall.
            await this.loyaltyEarning?.earnForSale(tx, { tenantId, saleId: sale.id, actorUserId: userId });
            if (memberDiscount && memberDiscountTotal.gt(0)) {
              await this.audit.log(
                {
                  tenantId,
                  branchId,
                  actorUserId: userId,
                  eventName: "sale.member_discount",
                  entityName: "sale",
                  entityId: sale.id,
                  payload: {
                    invoiceNo: sale.invoiceNo,
                    customerId: sale.customerId,
                    tierName: memberDiscount.tierName,
                    percent: memberDiscount.percent.toFixed(2),
                    memberDiscountTotal: memberDiscountTotal.toFixed(2),
                  },
                },
                tx,
              );
            }

            if (discountAuthority) {
              // Seller and approver, recorded separately (revised D10), with the sale.
              await this.audit.log(
                {
                  tenantId,
                  branchId,
                  actorUserId: discountAuthority.userId,
                  eventName: "sale.discount_approved",
                  entityName: "sale",
                  entityId: sale.id,
                  payload: {
                    invoiceNo: sale.invoiceNo,
                    soldByUserId: userId,
                    approvedByUserId: discountAuthority.userId,
                    coSigned: discountAuthority.kind === "co_sign",
                    limitPercent: discountAuthority.limitPercent,
                    maxLinePercent: discountAuthority.maxPercent,
                    discountTotal: discountTotal.toFixed(2),
                    workSessionId: attribution?.workSessionId ?? null,
                  },
                },
                tx,
              );
            }

            if (dto.heldSaleId) {
              await tx.heldSale.deleteMany({
                where: { id: dto.heldSaleId, tenantId, branchId },
              });
            }

            if (idempotencyKey) {
              await tx.idempotencyRecord.create({
                data: {
                  tenantId,
                  userId,
                  scope: IDEMPOTENCY_SCOPE.checkout,
                  idempotencyKey,
                  resourceId: sale.id,
                },
              });
            }

            return sale;
          } catch (e) {
            if (isPrismaUniqueFieldError(e, "invoice")) {
              invoiceNo = await nextInvoiceNo(tx, tenantId, branchId);
              continue;
            }
            throw e;
          }
        }
        throw new BadRequestException(
          "Could not allocate a unique invoice number",
        );
      });

      await this.audit.log({
        tenantId,
        branchId,
        actorUserId: userId,
        eventName: "sale.posted",
        entityName: "sale",
        entityId: sale.id,
        payload: {
          invoiceNo: sale.invoiceNo,
          grandTotal: sale.grandTotal.toFixed(2),
          customerId: sale.customerId,
          prescriptionId: sale.prescriptionId,
          dispensedBy,
          rxWarnings: rxWarnings.map((w) => w.code),
          pharmacistCosign: Boolean(
            dispensedBy && dispensedBy !== userId && dto.pharmacistApproval,
          ),
          pharmacistRegistrationId: registration?.registrationId ?? null,
          slmcNumber: registration?.slmcNumber ?? null,
        },
      });

      if (dispensedBy && dispensedBy !== userId) {
        await this.audit.log({
          tenantId,
          branchId,
          actorUserId: dispensedBy,
          eventName: "sale.pharmacist_approved",
          entityName: "sale",
          entityId: sale.id,
          payload: {
            invoiceNo: sale.invoiceNo,
            soldBy: userId,
            prescriptionId: sale.prescriptionId,
            pharmacistRegistrationId: registration?.registrationId ?? null,
            slmcNumber: registration?.slmcNumber ?? null,
          },
        });
      }

      return this.prisma.sale.findFirst({
        where: { id: sale.id },
        include: SALE_INCLUDE,
      });
    } catch (e) {
      if (e instanceof CheckoutReplay) {
        const replay = await this.prisma.sale.findFirst({
          where: { id: e.saleId, tenantId, branchId },
          include: SALE_INCLUDE,
        });
        // Same answer as the pre-transaction replay: the key belongs to a sale elsewhere.
        if (!replay)
          throw new BadRequestException(
            "Idempotency-Key is already recorded but the sale could not be replayed",
          );
        return replay;
      }
      if (idempotencyKey && isPrismaUniqueFieldError(e, "idempotency")) {
        const row = await this.prisma.idempotencyRecord.findUnique({
          where: {
            tenantId_userId_scope_idempotencyKey: {
              tenantId,
              userId,
              scope: IDEMPOTENCY_SCOPE.checkout,
              idempotencyKey,
            },
          },
        });
        if (row) {
          return this.prisma.sale.findFirst({
            where: { id: row.resourceId, tenantId, branchId },
            include: SALE_INCLUDE,
          });
        }
      }
      throw e;
    }
  }

  async voidSale(
    tenantId: string,
    branchId: string,
    userId: string,
    branchRoles: BranchRoleEntry[],
    saleId: string,
    reason?: string,
  ) {
    const roles = this.branchEffectiveRoles(branchRoles, branchId);
    const can = roles.some((r) => SalesService.VOID_ROLES.includes(r));
    if (!can) {
      throw new ForbiddenException(
        "Only owner, manager, or pharmacist may void a sale",
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await assertWebPosOpen(tx, tenantId, branchId, "void a sale");
      await this.voidInTransaction(tx, { tenantId, branchId, userId, saleId });
    });

    await this.audit.log({
      tenantId,
      branchId,
      actorUserId: userId,
      eventName: "sale.voided",
      entityName: "sale",
      entityId: saleId,
      payload: { reason: reason ?? null },
    });

    return this.getSale(tenantId, branchId, saleId);
  }

  /**
   * The void itself, in the caller's transaction, shared by the web POS and the counter's signed
   * void (`SaleVoidService`): the whole sale's stock goes back on the shelf, its points are undone
   * and it is marked voided. Its payments stay as they were; drawer totals leave voided sales out.
   */
  async voidInTransaction(
    tx: Prisma.TransactionClient,
    input: { tenantId: string; branchId: string; userId: string; saleId: string },
  ) {
    const { tenantId, branchId, userId, saleId } = input;
    // Same row lock as refunds, so a void and a refund can't both use the same units.
    await tx.$queryRaw`SELECT id FROM sale WHERE tenant_id = ${tenantId}::uuid AND branch_id = ${branchId}::uuid AND id = ${saleId}::uuid FOR UPDATE`;
    const sale = await tx.sale.findFirst({
      where: { id: saleId, tenantId, branchId },
      include: { items: true, payments: { select: { method: true, amount: true } } },
    });
    if (!sale) throw new NotFoundException("Sale not found");
    if (sale.status !== SaleStatus.posted) {
      throw new BadRequestException(
        "Only posted sales with no prior returns can be voided",
      );
    }
    assertStockPosted(sale);
    // Customer payments: money the customer paid against this sale's credit stays recorded, so
    // the payment is reversed first and the sale voided after.
    const paidAgainst = await tx.customerPaymentAllocation.count({
      where: { tenantId, saleId, payment: { voidedAt: null } },
    });
    if (paidAgainst > 0) {
      throw new BadRequestException({
        code: "SALE_HAS_CUSTOMER_PAYMENTS",
        message: "The customer has paid towards this sale's credit. Reverse that payment before voiding the sale.",
      });
    }

    const { lines } = await getSaleReturnableByLine(
      tx,
      tenantId,
      branchId,
      saleId,
    );
    for (const line of sale.items) {
      const key = saleLineKey(line.productId, line.batchId);
      const rem = lines.get(key);
      if (!rem || rem.remainingQty < line.qty) {
        throw new BadRequestException(
          "Cannot void a sale that already has returns or refunds — use the Returns workflow instead",
        );
      }
    }

    await this.stock.receive(
      tx,
      { tenantId, branchId, userId, referenceType: "sale_void", referenceId: sale.id },
      sale.items.map((line) => ({
        productId: line.productId,
        batchId: line.batchId,
        qty: line.qty,
        movementType: StockMovementType.sale_void_in,
      })),
    );

    await tx.sale.update({
      where: { id: saleId, tenantId, branchId },
      data: { status: SaleStatus.voided },
    });
    // C1 #397: a void takes back every point the sale earned and gives back every point it spent.
    await this.loyaltyEarning?.takeBackForVoid(tx, { tenantId, saleId, actorUserId: userId });
    await this.loyaltyRedemption?.giveBackForVoid(tx, { tenantId, saleId, actorUserId: userId });
    return sale;
  }

  /**
   * A customer return is a refund at the till. Each line goes back on the shelf or into
   * quarantine for a pharmacist to inspect; a refund over the tenant's threshold needs someone
   * who approves returns — the cashier themselves only if their role may approve its own
   * requests, otherwise an approver's till PIN. Prepared remote refunds execute through the
   * same lock/plan/apply steps (`RefundRequestsService`).
   */
  async refundSale(
    tenantId: string,
    branchId: string,
    userId: string,
    access: ActorAccess,
    saleId: string,
    dto: RefundSaleDto,
  ) {
    if (!access.has("sales.refund")) {
      throw new ForbiddenException("Your role can't refund sales");
    }
    const reason = refundReason(dto);

    await this.prisma.$transaction(async (tx) => {
      await assertWebPosOpen(tx, tenantId, branchId, "refund a sale");
      const sale = await this.lockSaleForRefund(tx, tenantId, branchId, saleId);
      if (this.needsControlledRefundGate(sale) && !access.has("sales.approve_controlled")) {
        throw new ForbiddenException(
          "A sale with controlled or prescription items is refunded by someone who can approve controlled sales",
        );
      }
      const plan = await this.planRefund(tx, tenantId, branchId, sale, dto.items);

      if (dto.refundAmount != null && dto.refundAmount.trim() !== "") {
        const expected = d(dto.refundAmount);
        if (!expected.eq(plan.refundTotal)) {
          throw new BadRequestException(
            `Refund amount must equal ${plan.refundTotal.toFixed(2)} for the selected lines`,
          );
        }
      }

      // Over the tenant's ceiling, someone who approves returns signs it off. The cashier counts
      // only if their role may approve its own requests — the threshold exists to interrupt
      // exactly the person who would otherwise wave it through.
      const threshold = await this.refundApprovalThreshold(tx, tenantId);
      let approvedBy = userId;
      if (meetsApprovalThreshold(plan.refundTotal, threshold)) {
        const selfApproves = access.has("returns.approve") && access.canSelfApprove;
        if (!selfApproves) {
          if (!dto.approval?.approverUserId || !dto.approval.pin) {
            throw new ForbiddenException({
              code: "REFUND_APPROVAL_REQUIRED",
              message: `Refunds of LKR ${Number(threshold ?? 0).toLocaleString("en-LK", { minimumFractionDigits: 2 })} or more need an approver. Ask someone who approves returns to enter their till PIN.`,
              amount: plan.refundTotal.toFixed(2),
              threshold: threshold?.toFixed(2) ?? null,
            });
          }
          if (dto.approval.approverUserId === userId) {
            throw new ForbiddenException(
              "Your role can't approve its own refunds over the threshold. Ask another approver.",
            );
          }
          const verified = await this.pharmacistApproval.verifyApproverPin(
            tenantId,
            branchId,
            dto.approval.approverUserId,
            dto.approval.pin,
            userId,
            "returns.approve",
          );
          approvedBy = verified.approverUserId;
        }
      }

      await this.applyRefund(tx, {
        tenantId,
        branchId,
        executorUserId: userId,
        requestedBy: userId,
        approvedBy,
        sale,
        plan,
        reason,
        reasonCode: dto.reasonCode ?? null,
        refundMethod: dto.refundMethod ?? null,
      });
    });

    return this.getSale(tenantId, branchId, saleId);
  }

  /** The tenant's refund approval ceiling (Settings → Approval Rules), or null for none. */
  async refundApprovalThreshold(tx: Prisma.TransactionClient | PrismaService, tenantId: string) {
    const settings = await tx.tenantSettings.findUnique({
      where: { tenantId },
      select: { approvalRequiredReturnThreshold: true },
    });
    return settings?.approvalRequiredReturnThreshold ?? null;
  }

  /**
   * Lock one sale for refund or void. Every refund of a sale serializes on this row, so two
   * counters (or a retry) cannot both refund the same remaining units.
   */
  async lockSaleForRefund(tx: Prisma.TransactionClient, tenantId: string, branchId: string, saleId: string) {
    await tx.$queryRaw`SELECT id FROM sale WHERE tenant_id = ${tenantId}::uuid AND branch_id = ${branchId}::uuid AND id = ${saleId}::uuid FOR UPDATE`;
    const sale = await tx.sale.findFirst({
      where: { id: saleId, tenantId, branchId },
      include: REFUND_SALE_INCLUDE,
    });
    if (!sale) throw new NotFoundException("Sale not found");
    return sale;
  }

  needsControlledRefundGate(sale: RefundSale): boolean {
    return Boolean(sale.prescriptionId) || sale.items.some((i) => i.product.isControlled);
  }

  /**
   * Price the requested lines against what the sale still has returnable (the original-sale
   * limit), at what the customer paid. Omitted `items` refunds everything remaining.
   */
  async planRefund(
    tx: Prisma.TransactionClient,
    tenantId: string,
    branchId: string,
    sale: RefundSale,
    items: ReadonlyArray<{ productId: string; batchId: string; qty: number; disposition?: RefundDisposition }> | undefined,
  ): Promise<RefundPlan> {
    assertStockPosted(sale);
    if (sale.status !== SaleStatus.posted && sale.status !== SaleStatus.partially_refunded) {
      throw new BadRequestException("Only posted or partially refunded sales can be refunded");
    }

    // Medicines that came back from a patient default to being held for a pharmacist to look
    // at; everything else goes back on the shelf unless the cashier says otherwise.
    const productById = new Map(sale.items.map((item) => [item.productId, item.product]));
    const defaultDisposition = (productId: string): RefundDisposition => {
      const product = productById.get(productId);
      return product && (product.isControlled || product.requiresPrescription)
        ? "quarantine"
        : "restock";
    };

    const { lines } = await getSaleReturnableByLine(tx, tenantId, branchId, sale.id);
    const requested: PlannedRefundLine[] = [];
    if (items?.length) {
      const asked = new Map<string, number>();
      for (const item of items) {
        const key = saleLineKey(item.productId, item.batchId);
        const rem = lines.get(key);
        if (!rem) {
          throw new BadRequestException(
            "Refund line product/batch must match a line on the referenced sale",
          );
        }
        const total = (asked.get(key) ?? 0) + item.qty;
        asked.set(key, total);
        if (total > rem.remainingQty) {
          throw new BadRequestException(
            rem.remainingQty <= 0
              ? "This sale line has already been fully returned"
              : `Only ${rem.remainingQty} unit(s) remain returnable on this sale line`,
          );
        }
        requested.push({
          productId: item.productId,
          batchId: item.batchId,
          qty: item.qty,
          unitPrice: refundUnitPrice(rem),
          disposition: item.disposition ?? defaultDisposition(item.productId),
        });
      }
    } else {
      for (const rem of lines.values()) {
        if (rem.remainingQty <= 0) continue;
        requested.push({
          productId: rem.productId,
          batchId: rem.batchId,
          qty: rem.remainingQty,
          unitPrice: refundUnitPrice(rem),
          disposition: defaultDisposition(rem.productId),
        });
      }
    }
    if (requested.length === 0) {
      throw new BadRequestException("Nothing remains returnable on this sale");
    }
    return {
      requested,
      remainingBefore: totalRemainingQty(lines),
      refundTotal: requested.reduce(
        (sum, line) => sum.add(line.unitPrice.mul(line.qty)),
        new Prisma.Decimal(0),
      ),
    };
  }

  /** How the money goes back: one chosen method, or the way the sale was paid. */
  refundSplit(
    sale: Pick<RefundSale, "payments" | "changeDue"> & Partial<Pick<RefundSale, "customerPaymentAllocations">>,
    total: Prisma.Decimal,
    method: PaymentMethod | null,
  ) {
    // Customer payments: only the unpaid part of the sale's credit can go back on credit. What
    // the customer already paid comes back as money, so it is left to the other methods (and to
    // cash last) by taking it off what credit can give back.
    const creditPaid = (sale.customerPaymentAllocations ?? []).reduce(
      (sum, a) => sum.add(a.amount),
      new Prisma.Decimal(0),
    );
    const payments = creditPaid.gt(0)
      ? [...sale.payments, { method: PaymentMethod.credit, amount: creditPaid.neg() }]
      : sale.payments;
    if (method === PaymentMethod.credit) {
      const creditLeft = payments
        .filter((payment) => payment.method === PaymentMethod.credit)
        .reduce((sum, payment) => sum.add(payment.amount), new Prisma.Decimal(0));
      if (total.gt(Prisma.Decimal.max(0, creditLeft))) {
        throw new BadRequestException({
          code: "REFUND_CREDIT_PAID",
          message: `Only ${Prisma.Decimal.max(0, creditLeft).toFixed(2)} of this sale's credit is still unpaid, so refund the rest by cash, card or mobile wallet.`,
        });
      }
    }
    // Card and wallet first, cash last. Every refund used to be booked as cash, which put card
    // refunds in the drawer count.
    if (!method) return allocateRefund(payments, sale.changeDue, total);
    // C1 #397: points are never chosen as a refund method, and what points paid goes back as
    // points before the chosen method, so a refund can't turn points into cash.
    if (method === PaymentMethod.loyalty_points) {
      throw new BadRequestException({
        code: "LOYALTY_REFUND_METHOD",
        message: "Points go back as points by themselves. Choose how the rest is refunded.",
      });
    }
    const pointsLeft = sale.payments
      .filter((payment) => payment.method === PaymentMethod.loyalty_points)
      .reduce((sum, payment) => sum.add(payment.amount), new Prisma.Decimal(0));
    const toPoints = Prisma.Decimal.max(0, Prisma.Decimal.min(pointsLeft, total));
    return [
      { method: PaymentMethod.loyalty_points, amount: toPoints },
      { method, amount: total.sub(toPoints) },
    ].filter((part) => part.amount.gt(0));
  }

  /**
   * The refund's effects, in the caller's transaction after `lockSaleForRefund` and
   * `planRefund`: a completed customer goods return, stock back (held lines into quarantine),
   * money out as negative payments, the sale's status and the `sale.refunded` audit.
   */
  async applyRefund(
    tx: Prisma.TransactionClient,
    input: {
      tenantId: string;
      branchId: string;
      executorUserId: string;
      requestedBy: string;
      /** Null when no approval applied (a prepared refund under the threshold): nobody approved it. */
      approvedBy: string | null;
      sale: RefundSale;
      plan: RefundPlan;
      reason: string;
      reasonCode: string | null;
      refundMethod: PaymentMethod | null;
      refundRequest?: { id: string; approvalId: string | null; command?: CommandProvenance };
    },
  ) {
    const { tenantId, branchId, sale, plan } = input;
    const userId = input.executorUserId;
    const refundSplit = this.refundSplit(sale, plan.refundTotal, input.refundMethod);
    // P2b #103: a refund executed at a counter belongs to the executor's shift on that till; one
    // paying cash out of the drawer is refused without an open shift.
    const command = input.refundRequest?.command;
    let shiftId: string | null = null;
    if (command) {
      if (!this.shifts) throw new Error("Counter refunds need the till shift service");
      shiftId = await this.shifts.forCounterRefund(tx, {
        tenantId,
        branchId,
        tillId: command.tillId,
        userId,
        paysCash: refundSplit.some((part) => part.method === PaymentMethod.cash && part.amount.gt(0)),
      });
    }
    const returnNumber = await this.nextPosReturnNumber(tx, tenantId, branchId);
    const created = await tx.goodsReturn.create({
      data: {
        tenantId,
        branchId,
        returnNumber,
        type: GoodsReturnType.customer,
        status: GoodsReturnStatus.completed,
        customerName: sale.customer?.fullName ?? "Walk-in",
        saleId: sale.id,
        reason: input.reason,
        reasonCode: input.reasonCode,
        notes: `POS refund · ${sale.invoiceNo}`,
        amount: plan.refundTotal,
        requestedBy: input.requestedBy,
        approvedBy: input.approvedBy,
        processedBy: userId,
        shiftId,
        items: {
          create: plan.requested.map((line) => ({
            tenantId,
            productId: line.productId,
            batchId: line.batchId,
            qty: line.qty,
            unitPrice: line.unitPrice,
            disposition: line.disposition,
          })),
        },
      },
    });

    await this.stock.receive(
      tx,
      { tenantId, branchId, userId, referenceType: "goods_return", referenceId: created.id },
      plan.requested.map((line) => ({
        productId: line.productId,
        batchId: line.batchId,
        qty: line.qty,
        movementType: StockMovementType.customer_return_in,
      })),
    );
    // Held lines come back onto the books and straight into quarantine, so they are counted
    // but can't be sold until a pharmacist releases them.
    const held = plan.requested.filter((line) => line.disposition === "quarantine");
    if (held.length > 0) {
      await this.stock.quarantine(
        tx,
        { tenantId, branchId, userId, referenceType: "goods_return", referenceId: created.id },
        held.map((line) => ({
          productId: line.productId,
          batchId: line.batchId,
          qty: line.qty,
          reasonCode: "inspection" as const,
          reason: `Customer return ${created.returnNumber} — held for inspection`,
        })),
      );
    }

    for (const part of refundSplit) {
      await tx.salePayment.create({
        data: {
          tenantId,
          saleId: sale.id,
          method: part.method,
          amount: part.amount.neg(),
          reference: `POS refund ${created.returnNumber}`,
          shiftId,
        },
      });
    }

    const refundedQty = plan.requested.reduce((n, line) => n + line.qty, 0);
    const nextStatus =
      plan.remainingBefore - refundedQty <= 0 ? SaleStatus.refunded : SaleStatus.partially_refunded;
    await tx.sale.update({
      where: { id: sale.id, tenantId, branchId },
      data: { status: nextStatus },
    });
    // C1 #397: money refunded onto points comes back to the member as points.
    if (refundSplit.some((part) => part.method === PaymentMethod.loyalty_points)) {
      await this.loyaltyRedemption?.giveBackForRefund(tx, {
        tenantId,
        saleId: sale.id,
        goodsReturnId: created.id,
        actorUserId: userId,
      });
    }
    // C1 #397: points go back in proportion to the eligible value refunded, as the money does.
    await this.loyaltyEarning?.takeBackForRefund(tx, {
      tenantId,
      saleId: sale.id,
      goodsReturnId: created.id,
      lines: plan.requested,
      wholeSaleReturned: nextStatus === SaleStatus.refunded,
      actorUserId: userId,
    });

    await this.audit.log(
      {
        tenantId,
        branchId,
        actorUserId: userId,
        eventName: "sale.refunded",
        entityName: "sale",
        entityId: sale.id,
        payload: {
          reason: input.reason,
          goodsReturnId: created.id,
          refundedTo: refundSplit.map((part) => ({ method: part.method, amount: part.amount.toFixed(2) })),
          reasonCode: input.reasonCode,
          refundTotal: plan.refundTotal.toFixed(2),
          status: nextStatus,
          approvedBy: input.approvedBy,
          requestedByUserId: input.requestedBy,
          approvedByUserId: input.approvedBy,
          ...(input.approvedBy === null ? { approvalWaived: true } : {}),
          executedByUserId: userId,
          ...(input.refundRequest
            ? {
                refundRequestId: input.refundRequest.id,
                approvalId: input.refundRequest.approvalId,
                ...(input.refundRequest.command ? { command: input.refundRequest.command } : {}),
              }
            : {}),
        },
      },
      tx,
    );

    return { goodsReturnId: created.id, returnNumber: created.returnNumber, refundSplit, nextStatus };
  }

  private async nextPosReturnNumber(
    tx: Prisma.TransactionClient,
    tenantId: string,
    branchId: string,
  ): Promise<string> {
    const year = new Date().getFullYear();
    const yearStart = new Date(Date.UTC(year, 0, 1));
    const yearEnd = new Date(Date.UTC(year + 1, 0, 1));
    try {
      const n = await tx.goodsReturn.count({
        where: {
          tenantId,
          branchId,
          createdAt: { gte: yearStart, lt: yearEnd },
        },
      });
      return `RET-${year}-${String(n + 1).padStart(5, "0")}`;
    } catch {
      return `RET-${randomUUID().replace(/-/g, "").slice(0, 5).toUpperCase()}`;
    }
  }

  async getSaleReturnable(tenantId: string, branchId: string, saleId: string) {
    const sale = await this.prisma.sale.findFirst({
      where: { id: saleId, tenantId, branchId },
      include: {
        items: {
          include: {
            product: {
              select: {
                id: true,
                name: true,
                sku: true,
                isControlled: true,
                requiresPrescription: true,
                unit: true,
              },
            },
            batch: { select: { id: true, batchNo: true, expiryDate: true } },
          },
        },
        goodsReturns: {
          where: { type: GoodsReturnType.customer, status: GoodsReturnStatus.completed },
          select: { returnNumber: true, amount: true, createdAt: true },
          orderBy: { createdAt: "asc" },
        },
      },
    });
    if (!sale) throw new NotFoundException("Sale not found");

    const { lines } = await getSaleReturnableByLine(
      this.prisma,
      tenantId,
      branchId,
      saleId,
    );
    const requiresPharmacist =
      Boolean(sale.prescriptionId) ||
      sale.items.some((i) => i.product.isControlled);
    // The counter shows the limit before anyone presses Refund, so the manager's PIN or the
    // web approval is asked for up front rather than as a refusal.
    const threshold = await this.refundApprovalThreshold(this.prisma, tenantId);

    return {
      saleId: sale.id,
      invoiceNo: sale.invoiceNo,
      status: sale.status,
      requiresPharmacist,
      refundApprovalThreshold: threshold?.toFixed(2) ?? null,
      lines: [...lines.values()].map((rem) => {
        const item = sale.items.find(
          (i) => i.productId === rem.productId && i.batchId === rem.batchId,
        );
        const refundUnit = refundUnitPrice(rem);
        return {
          saleItemId: item?.id ?? `${rem.productId}:${rem.batchId}`,
          productId: rem.productId,
          batchId: rem.batchId,
          productName: item?.product.name ?? "Product",
          sku: item?.product.sku ?? "",
          isControlled: item?.product.isControlled ?? false,
          requiresPrescription: item?.product.requiresPrescription ?? false,
          batchNo: item?.batch.batchNo ?? "",
          expiryDate: item?.batch.expiryDate.toISOString().slice(0, 10) ?? null,
          unit: item?.product.unit ?? null,
          soldQty: rem.soldQty,
          remainingQty: rem.remainingQty,
          unitPrice: rem.unitPrice,
          refundUnitPrice: refundUnit.toFixed(2),
          lineTotal: rem.paidTotal,
        };
      }),
      totalRemainingQty: totalRemainingQty(lines),
      // Earlier refunds of this sale, so the counter can say "1 earlier, on 30 Oct".
      refunds: sale.goodsReturns.map((row) => ({
        returnNumber: row.returnNumber,
        amount: row.amount.toFixed(2),
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  /** Refunds made at this branch, newest first. */
  async listRefunds(tenantId: string, branchId: string, take = 50) {
    const rows = await this.prisma.goodsReturn.findMany({
      where: {
        tenantId,
        branchId,
        type: GoodsReturnType.customer,
        status: GoodsReturnStatus.completed,
      },
      orderBy: { createdAt: "desc" },
      take,
      include: {
        sale: {
          select: {
            id: true,
            invoiceNo: true,
            payments: { select: { method: true, amount: true, reference: true } },
          },
        },
        requester: { select: { id: true, fullName: true } },
        approver: { select: { id: true, fullName: true } },
        items: {
          include: {
            product: { select: { id: true, sku: true, name: true } },
            batch: { select: { id: true, batchNo: true } },
          },
        },
      },
    });
    return rows.map((row) => ({
      id: row.id,
      returnNumber: row.returnNumber,
      status: row.status,
      reason: row.reason,
      reasonCode: row.reasonCode,
      amount: row.amount.toFixed(2),
      createdAt: row.createdAt.toISOString(),
      sale: row.sale ? { id: row.sale.id, invoiceNo: row.sale.invoiceNo } : null,
      refundedTo: (row.sale?.payments ?? [])
        .filter((payment) => payment.reference === `POS refund ${row.returnNumber}`)
        .map((payment) => ({ method: payment.method, amount: payment.amount.neg().toFixed(2) })),
      customerName: row.customerName,
      refundedBy: row.requester,
      // Only worth showing when someone else signed it off.
      approvedBy: row.approver && row.approver.id !== row.requester.id ? row.approver : null,
      items: row.items.map((item) => ({
        id: item.id,
        product: item.product,
        batchNo: item.batch?.batchNo ?? null,
        qty: item.qty,
        unitPrice: item.unitPrice.toFixed(2),
        disposition: item.disposition,
      })),
    }));
  }

  async listSales(tenantId: string, branchId: string, take = 50, soldBy?: string) {
    return this.prisma.sale.findMany({
      where: {
        tenantId,
        branchId,
        ...(soldBy ? { soldBy } : {}),
        status: { in: [SaleStatus.posted, SaleStatus.partially_refunded] },
      },
      orderBy: { soldAt: "desc" },
      take,
      include: SALE_INCLUDE,
    });
  }

  async getSale(tenantId: string, branchId: string, id: string) {
    const sale = await this.prisma.sale.findFirst({
      where: { id, tenantId, branchId },
      include: SALE_INCLUDE,
    });
    if (!sale) throw new NotFoundException("Sale not found");
    return sale;
  }
}
