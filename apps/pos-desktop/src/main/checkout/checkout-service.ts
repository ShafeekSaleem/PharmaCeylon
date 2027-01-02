import { randomUUID } from "node:crypto";
import type {
  CatalogView,
  QuickKey,
  CatalogProduct,
  CheckoutDraftView,
  CoSign,
  CompletedSale,
  Dispensing,
  ApproverView,
  HeldCart,
  SaleLine,
  Tender,
} from "../../shared/ipc-contract";
import { ApiError, type ApiSession } from "../api/api-client";
import { isDefiniteRefusal } from "../api/definite-refusal";
import type { PosDatabase } from "../db/database";
import type { Logger } from "../logging/logger";
import {
  ActionFailure,
  type TerminalService,
} from "../terminal/terminal-service";
import type { OfflineJournalWriter } from "../terminal/offline-journal-writer";
import { checkoutSyncPause } from "../terminal/reconnect-drain";
import { saleTotalMinor } from "../../shared/sale-total";
import { fromMinor, toMinor } from "./money";

type RawCatalogProduct = {
  id: string;
  sku: string | null;
  name: string;
  barcode: string | null;
  /** PD1 #559: absent from an older server. */
  barcodes?: { code: string; quantity: number }[];
  strength: string | null;
  unit: string | null;
  isControlled: boolean;
  requiresPrescription: boolean;
  /** C1 #397: absent from an older server. */
  loyaltyClass?: string;
  qtyOnHand: number;
  batches: { sellingPrice: string; qtyOnHand: number }[];
};

const LOYALTY_CLASSES = ["retail", "otc", "prescription_only", "controlled"] as const;
function isLoyaltyClass(value: unknown): value is (typeof LOYALTY_CLASSES)[number] {
  return (LOYALTY_CLASSES as readonly unknown[]).includes(value);
}

export type RawSale = {
  id: string;
  invoiceNo: string;
  soldAt: string;
  subtotal: string;
  taxTotal: string;
  discountTotal: string;
  grandTotal: string;
  amountPaid: string;
  changeDue: string;
  items: {
    qty: number;
    unitPrice: string;
    discountAmount?: string;
    /** C1 #397: the member's tier discount within `discountAmount`. */
    memberDiscountAmount?: string;
    lineTotal: string;
    product: { name: string; id?: string };
    batch?: { id: string };
  }[];
  payments: { method: string; amount: string; reference: string | null }[];
  seller: { fullName: string } | null;
  discountApprover?: { fullName: string } | null;
  /** C1 #397: the rewards box, only when the pharmacy prints points and the customer is a member. */
  loyaltyReceipt?: {
    tierName: string | null;
    discountTierName?: string | null;
    pointsUsed: number;
    pointsEarned: number;
    balance: number;
    mobile: string | null;
  };
};

type CheckoutRequest = {
  items: {
    productId: string;
    qty: number;
    unitPrice: string;
    discountAmount?: string;
    /** C1 #397: the member's tier discount, apart from the cashier's own. */
    memberDiscountAmount?: string;
  }[];
  payments: { method: "cash" | "card" | "loyalty_points" | "credit"; amount: string; reference?: string }[];
  customerId?: string;
  prescriptionId?: string;
  /** C1 #397: the code the member read back, with one `loyalty_points` payment. */
  loyaltyRedemption?: { codeId: string };
};

/** What a recalled hold brings back: the lines plus the customer and prescription it was held with. */
export type RecalledHold = {
  lines: { productId: string; qty: number; discountMinor: number }[];
  customerId: string | null;
  prescriptionId: string | null;
};

type DraftRow = {
  id: string;
  work_session_id: string;
  staff_user_id: string;
  request_json: string;
  total_minor: number;
  status: "submitted" | "completed" | "uncertain" | "refused";
  sale_id: string | null;
  invoice_no: string | null;
  error_code: string | null;
  co_signer_id: string | null;
  discount_co_signer_id: string | null;
  branch_id: string | null;
  enrollment_id: string | null;
  created_at: string;
};

export const toSale = (sale: RawSale): CompletedSale => ({
  saleId: sale.id,
  invoiceNo: sale.invoiceNo,
  soldAt: sale.soldAt,
  subtotal: sale.subtotal,
  taxTotal: sale.taxTotal,
  discountTotal: sale.discountTotal,
  grandTotal: sale.grandTotal,
  amountPaid: sale.amountPaid,
  changeDue: sale.changeDue,
  sellerName: sale.seller?.fullName ?? "",
  discountApproverName: sale.discountApprover?.fullName ?? null,
  lines: sale.items.map((i) => ({
    name: i.product.name,
    qty: i.qty,
    unitPrice: i.unitPrice,
    discountAmount: i.discountAmount ?? "0.00",
    ...(i.memberDiscountAmount && Number(i.memberDiscountAmount) > 0
      ? { memberDiscountAmount: i.memberDiscountAmount }
      : {}),
    lineTotal: i.lineTotal,
    ...(i.product.id && i.batch?.id ? { productId: i.product.id, batchId: i.batch.id } : {}),
  })),
  payments: sale.payments.map((p) => ({
    method: p.method,
    amount: p.amount,
    reference: p.reference,
  })),
  ...(sale.loyaltyReceipt
    ? {
        loyalty: {
          tierName: sale.loyaltyReceipt.tierName,
          discountTierName: sale.loyaltyReceipt.discountTierName ?? null,
          pointsUsed: sale.loyaltyReceipt.pointsUsed,
          pointsEarned: sale.loyaltyReceipt.pointsEarned,
          balance: sale.loyaltyReceipt.balance,
          mobile: sale.loyaltyReceipt.mobile,
        },
      }
    : {}),
});

/**
 * The manager's discount co-sign and the pharmacist's both refuse a wrong PIN with the same codes;
 * the server says which it was (`coSign: "discount"`), and the counter reopens the right sheet.
 */
function discountCoSignRefusal(error: unknown): unknown {
  if (error instanceof ApiError && error.body.coSign === "discount")
    return new ActionFailure("DISCOUNT_COSIGN_REFUSED", error.message);
  return error;
}

/**
 * Normal online checkout from the counter through the central sales API. Prices come from the
 * server's own catalog, never from the renderer, and the server reprices, taxes, picks FEFO
 * batches and deducts shared available stock exactly as for the web POS. Every reviewed checkout
 * is written down before it is sent; an uncertain outcome is resolved by resending the same
 * request under the same idempotency key, which returns the original sale.
 */
export class CheckoutService {
  private catalogCache: Map<string, CatalogProduct> = new Map();
  private vatRatePercent = 0;

  constructor(
    private readonly deps: {
      db: PosDatabase;
      api: ApiSession;
      terminal: TerminalService;
      logger: Logger;
      offlineJournal?: OfflineJournalWriter;
      now?: () => Date;
    },
  ) {}

  private now() {
    return (this.deps.now ?? (() => new Date()))();
  }

  private counter() {
    const current = this.deps.terminal.current();
    if (!current)
      throw new ActionFailure(
        "NOT_SIGNED_IN",
        "Sign in at this counter first.",
      );
    return current;
  }

  async catalog(): Promise<CatalogView> {
    const { identity } = this.counter();
    const raw = await this.deps.api.request<{
      products: RawCatalogProduct[];
      vatRatePercent?: number;
      maxDiscountPercent?: number;
      quickKeys?: unknown;
    }>("GET", "/sales/pos/catalog", { branchId: identity.branchId });
    const list = raw.products;
    const products: CatalogProduct[] = list
      .filter((p) => p.batches.length > 0)
      .map((p) => ({
        productId: p.id,
        name: p.name,
        sku: p.sku,
        barcode: p.barcode,
        ...(Array.isArray(p.barcodes) ? { barcodes: p.barcodes } : {}),
        strength: p.strength,
        unit: p.unit,
        // FEFO: the batch the server will sell first sets the price, as on the web POS.
        unitPrice: p.batches[0]!.sellingPrice,
        available: p.qtyOnHand,
        needsPharmacist: p.isControlled || p.requiresPrescription,
        requiresPrescription: p.requiresPrescription,
        isControlled: p.isControlled,
        ...(isLoyaltyClass(p.loyaltyClass) ? { loyaltyClass: p.loyaltyClass } : {}),
      }));
    this.catalogCache = new Map(products.map((p) => [p.productId, p]));
    this.vatRatePercent =
      typeof raw.vatRatePercent === "number" && raw.vatRatePercent > 0
        ? raw.vatRatePercent
        : 0;
    // An older server doesn't send the limit: show its default, which it enforces anyway.
    const maxDiscountPercent =
      typeof raw.maxDiscountPercent === "number" && raw.maxDiscountPercent >= 0 && raw.maxDiscountPercent <= 100
        ? raw.maxDiscountPercent
        : 10;
    return {
      products,
      vatRatePercent: this.vatRatePercent,
      maxDiscountPercent,
      quickKeys: quickKeysOf(raw.quickKeys),
    };
  }

  /** Builds the request from the cached server catalog; the renderer supplies only ids and quantities. */
  private buildRequest(
    lines: SaleLine[],
    tender: Tender,
    dispensing: Dispensing,
  ): { request: CheckoutRequest; totalMinor: number } {
    if (!lines.length)
      throw new ActionFailure("CART_EMPTY", "Add something to the sale first.");
    const items = lines.map((line) => {
      const product = this.catalogCache.get(line.productId);
      if (!product)
        throw new ActionFailure(
          "CATALOG_STALE",
          "The product list changed. Refresh it and try again.",
        );
      // The server enforces this too; asking here saves a refused sale at the till.
      if (product.needsPharmacist && !dispensing.prescriptionId)
        throw new ActionFailure(
          "PRESCRIPTION_REQUIRED",
          `${product.name} can only be sold against a prescription. Link one first.`,
        );
      if (line.qty > product.available)
        throw new ActionFailure(
          "NOT_ENOUGH_STOCK",
          `Only ${product.available} of ${product.name} available.`,
        );
      // A line discount is an amount off the line, never more than the line (the server refuses
      // that too). Whether it needs a manager is the server's call, against the limit it reads.
      const discountMinor = line.discountMinor ?? 0;
      // C1 #397: a member's tier discount, on a retail item of a sale with a customer. The server
      // checks the amount against the member's tier.
      const memberDiscountMinor = line.memberDiscountMinor ?? 0;
      if (
        memberDiscountMinor > 0 &&
        (product.loyaltyClass !== "retail" || !dispensing.customerId)
      )
        throw new ActionFailure(
          "MEMBER_DISCOUNT",
          `${product.name} doesn't take the member discount.`,
        );
      if (discountMinor + memberDiscountMinor > toMinor(product.unitPrice) * line.qty)
        throw new ActionFailure(
          "DISCOUNT_TOO_LARGE",
          `The discount on ${product.name} is more than the line.`,
        );
      return {
        productId: product.productId,
        qty: line.qty,
        unitPrice: product.unitPrice,
        ...(discountMinor > 0 ? { discountAmount: fromMinor(discountMinor) } : {}),
        ...(memberDiscountMinor > 0
          ? { memberDiscountAmount: fromMinor(memberDiscountMinor) }
          : {}),
      };
    });
    // The total the cashier reviewed, VAT included, as the server will compute it.
    const { totalMinor } = saleTotalMinor(
      items.map((i) => ({
        unitPriceMinor: toMinor(i.unitPrice),
        qty: i.qty,
        discountMinor:
          (i.discountAmount ? toMinor(i.discountAmount) : 0) +
          (i.memberDiscountAmount ? toMinor(i.memberDiscountAmount) : 0),
      })),
      this.vatRatePercent,
    );
    const payments: CheckoutRequest["payments"] = [];
    const cash = tender.cashAmount ? toMinor(tender.cashAmount) : 0;
    const card = tender.cardAmount ? toMinor(tender.cardAmount) : 0;
    const points = tender.loyalty ? toMinor(tender.loyalty.amount) : 0;
    const credit = tender.creditAmount ? toMinor(tender.creditAmount) : 0;
    if (credit > 0) {
      // Customer payments: credit goes on a named customer's account, and never more than is left
      // to pay (only cash can be over, for change). The server checks their credit and limit.
      if (!dispensing.customerId)
        throw new ActionFailure(
          "CREDIT_NEEDS_CUSTOMER",
          "Choose the customer before putting a sale on credit.",
        );
      if (credit + card + points > totalMinor)
        throw new ActionFailure(
          "CREDIT_TOO_MUCH",
          `Only ${fromMinor(Math.max(0, totalMinor - card - points))} is left to put on credit.`,
        );
    }
    if (tender.loyalty) {
      // Points pay part of a member's bill; the server checks the code and the programme's limits.
      if (!dispensing.customerId)
        throw new ActionFailure(
          "LOYALTY_CUSTOMER_REQUIRED",
          "Choose the member before paying with points.",
        );
      if (points <= 0 || points > totalMinor)
        throw new ActionFailure(
          "LOYALTY_POINTS_AMOUNT",
          `Points can pay at most the bill, ${fromMinor(totalMinor)}.`,
        );
    }
    // An empty tender would be booked by the server as exact cash nobody counted.
    if (cash + card + points + credit <= 0)
      throw new ActionFailure(
        "TENDER_REQUIRED",
        `Enter what the customer paid. The total is ${fromMinor(totalMinor)}.`,
      );
    if (cash + card + points + credit < totalMinor)
      throw new ActionFailure(
        "TENDER_SHORT",
        `The customer has paid ${fromMinor(cash + card + points + credit)} of ${fromMinor(totalMinor)}.`,
      );
    if (card > 0) {
      if (!tender.cardReference?.trim())
        throw new ActionFailure(
          "CARD_REFERENCE_REQUIRED",
          "Enter the card terminal's approval reference.",
        );
      payments.push({
        method: "card",
        amount: fromMinor(card),
        reference: tender.cardReference.trim(),
      });
    }
    if (cash > 0) payments.push({ method: "cash", amount: fromMinor(cash) });
    if (tender.loyalty)
      payments.push({ method: "loyalty_points", amount: fromMinor(points) });
    if (credit > 0) payments.push({ method: "credit", amount: fromMinor(credit) });
    return {
      request: {
        items,
        payments,
        ...(tender.loyalty
          ? { loyaltyRedemption: { codeId: tender.loyalty.codeId } }
          : {}),
        ...(dispensing.customerId ? { customerId: dispensing.customerId } : {}),
        ...(dispensing.prescriptionId
          ? { prescriptionId: dispensing.prescriptionId }
          : {}),
      },
      totalMinor,
    };
  }

  /**
   * The co-signers' PINs go to the server with this one request and are never written to the
   * draft: only who co-signed is kept, so an unconfirmed sale can ask the same people again.
   * `coSign` is a pharmacist's for controlled items; `discountCoSign` a manager's for a discount
   * over the limit (P2b #103). Both need the server, so neither works offline.
   */
  async submit(
    lines: SaleLine[],
    tender: Tender,
    dispensing: Dispensing = {},
    coSign?: CoSign,
    discountCoSign?: CoSign,
  ): Promise<CompletedSale> {
    const { staff, identity } = this.counter();
    // P5 #51 (approved D12): after an outage, new sales wait on this counter until its offline
    // journal is accepted and fresh stock with the server's review blocks is installed. Confirming
    // an unconfirmed sale (`retry`) is part of that, so it is not paused.
    if (checkoutSyncPause(this.deps.db, identity.enrollmentId))
      throw new ActionFailure(
        "SYNC_PAUSED",
        "This counter is synchronising its offline sales. New sales start again as soon as it finishes.",
      );
    const { request, totalMinor } = this.buildRequest(
      lines,
      tender,
      dispensing,
    );
    const id = randomUUID();
    const at = this.now().toISOString();
    this.deps.db
      .prepare(
        `INSERT INTO checkout_draft (id, work_session_id, staff_user_id, request_json, total_minor, status, co_signer_id, discount_co_signer_id, branch_id, enrollment_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'submitted', ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        staff.workSessionId,
        staff.staffUserId,
        JSON.stringify(request),
        totalMinor,
        coSign?.approverUserId ?? null,
        discountCoSign?.approverUserId ?? null,
        identity.branchId,
        identity.enrollmentId,
        at,
        at,
      );
    return this.send(
      id,
      request,
      staff.workSessionId,
      identity.branchId,
      { coSign, discountCoSign },
      false,
    );
  }

  /**
   * Who can co-sign a discount over the limit here (`sales.discount_override`), leaving out the
   * person signed in: approving their own discount is their own authority, not a co-sign.
   */
  async discountApprovers(): Promise<ApproverView[]> {
    const { identity, staff } = this.counter();
    const rows = await this.deps.api.request<{ id: string; fullName: string; hasPosPin: boolean }[]>(
      "GET",
      "/sales/pos/discount-approvers",
      { branchId: identity.branchId },
    );
    return rows
      .filter((r) => r.id !== staff.staffUserId)
      .map((r) => ({ userId: r.id, fullName: r.fullName, hasPin: r.hasPosPin }));
  }

  /** Parks the cart on the server so any counter at the branch can recall it. */
  async hold(
    lines: SaleLine[],
    label: string | undefined,
    dispensing: Dispensing = {},
  ): Promise<{ holdRef: string }> {
    const { identity } = this.counter();
    if (!lines.length)
      throw new ActionFailure("CART_EMPTY", "There is nothing to hold.");
    const totalMinor = lines.reduce((sum, line) => {
      const product = this.catalogCache.get(line.productId);
      if (!product)
        throw new ActionFailure(
          "CATALOG_STALE",
          "The product list changed. Refresh it and try again.",
        );
      return sum + toMinor(product.unitPrice) * line.qty - (line.discountMinor ?? 0);
    }, 0);
    const held = await this.deps.api.request<{ id: string; holdRef: string }>(
      "POST",
      "/sales/holds",
      {
        branchId: identity.branchId,
        body: {
          label: label?.trim() || undefined,
          itemCount: lines.reduce((sum, l) => sum + l.qty, 0),
          total: fromMinor(totalMinor),
          // A discount travels with its line; a manager's co-sign never does, so a held discount
          // over the limit is approved again when the sale is completed.
          lines: lines.map((l) => ({
            productId: l.productId,
            qty: l.qty,
            ...(l.discountMinor ? { discountAmount: fromMinor(l.discountMinor) } : {}),
          })),
          // Same meta keys as the web POS, so a hold recalls with its customer and prescription anywhere.
          meta: {
            source: "desktop_counter",
            ...(dispensing.customerId
              ? { customerId: dispensing.customerId }
              : {}),
            ...(dispensing.prescriptionId
              ? { prescriptionId: dispensing.prescriptionId }
              : {}),
          },
        },
      },
    );
    return { holdRef: held.holdRef };
  }

  /** PD1 #559: tells the catalog about a scanned code no product here has. Moves nothing. */
  async reportUnknownBarcode(code: string) {
    const { identity } = this.counter();
    return this.deps.api.request<{
      recorded: boolean;
      product: { name: string; isActive: boolean } | null;
    }>("POST", "/products/barcodes/unknown", {
      branchId: identity.branchId,
      body: { code },
    });
  }

  async holds(): Promise<HeldCart[]> {
    const { identity } = this.counter();
    const rows = await this.deps.api.request<
      {
        id: string;
        holdRef: string;
        label: string | null;
        itemCount: number;
        total: string;
        createdAt: string;
        heldByName: string;
      }[]
    >("GET", "/sales/holds", { branchId: identity.branchId });
    return rows.map((r) => ({
      holdId: r.id,
      holdRef: r.holdRef,
      label: r.label,
      itemCount: r.itemCount,
      total: r.total,
      createdAt: r.createdAt,
      heldBy: r.heldByName,
    }));
  }

  /** Recall claims the hold atomically on the server: two counters cannot both get it. */
  async recall(holdId: string): Promise<RecalledHold> {
    const { identity } = this.counter();
    const held = await this.deps.api.request<{
      payload: { lines?: unknown[]; meta?: Record<string, unknown> } | null;
    }>("POST", `/sales/holds/${holdId}/recall`, {
      branchId: identity.branchId,
    });
    const raw = Array.isArray(held.payload?.lines) ? held.payload!.lines : [];
    const meta = held.payload?.meta ?? {};
    const id = (value: unknown) =>
      typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value)
        ? value
        : null;
    return {
      lines: this.heldLines(raw),
      customerId: id(meta.customerId),
      prescriptionId: id(meta.prescriptionId),
    };
  }

  /** Accept only what this counter can sell from: product ids and whole quantities. */
  private heldLines(lines: unknown[]): RecalledHold["lines"] {
    return lines.flatMap((raw) => {
      const line = raw as { productId?: unknown; qty?: unknown; discountAmount?: unknown };
      const discount =
        typeof line.discountAmount === "string" && /^\d{1,9}(\.\d{1,2})?$/.test(line.discountAmount)
          ? toMinor(line.discountAmount)
          : 0;
      return typeof line.productId === "string" &&
        Number.isSafeInteger(line.qty) &&
        (line.qty as number) > 0
        ? [{ productId: line.productId, qty: line.qty as number, discountMinor: discount }]
        : [];
    });
  }

  /**
   * Resolves a sale sent without a definite answer. The person who rang it up resends it exactly
   * as it was first sent: a sale the server already took replays without the co-sign, and one that
   * never arrived needs the co-signer's PIN again. Anyone else signed in here only asks the server
   * whether it landed (`resolveForSeller`); their sign-in never sends it again.
   */
  async retry(draftId: string, coSign?: CoSign, discountCoSign?: CoSign): Promise<CompletedSale> {
    const { staff, identity } = this.counter();
    const row = this.row(draftId);
    if (!row || (row.status !== "uncertain" && row.status !== "submitted"))
      throw new ActionFailure(
        "DRAFT_NOT_PENDING",
        "That sale is not waiting to be confirmed.",
      );
    // The sale belongs to the branch and enrollment it was rung up on. Resending it from a counter
    // re-enrolled elsewhere would post it, and take the stock, at the wrong branch.
    if (
      (row.branch_id && row.branch_id !== identity.branchId) ||
      (row.enrollment_id && row.enrollment_id !== identity.enrollmentId)
    )
      throw new ActionFailure(
        "DRAFT_OTHER_COUNTER",
        "This sale was rung up before the counter was re-enrolled. Check it in Sales history on the web.",
      );
    if (row.staff_user_id !== staff.staffUserId)
      return this.resolveForSeller(row, staff.workSessionId, identity.branchId);
    if (coSign && coSign.approverUserId !== row.co_signer_id)
      throw new ActionFailure(
        "CO_SIGNER_CHANGED",
        "Only the pharmacist who co-signed this sale can confirm it.",
      );
    if (discountCoSign && discountCoSign.approverUserId !== row.discount_co_signer_id)
      throw new ActionFailure(
        "CO_SIGNER_CHANGED",
        "Only the manager who approved this sale's discount can confirm it.",
      );
    return this.send(
      row.id,
      JSON.parse(row.request_json) as CheckoutRequest,
      staff.workSessionId,
      identity.branchId,
      { coSign, discountCoSign },
      true,
    );
  }

  /**
   * Someone other than the seller confirms the seller's sale. The server finds it by its key on
   * this counter and returns it as committed, still the seller's; or, once it can no longer land,
   * says it never did, and the counter rings it up again. Nothing is resent under this sign-in.
   */
  private async resolveForSeller(
    row: DraftRow,
    workSessionId: string,
    branchId: string,
  ): Promise<CompletedSale> {
    let answer:
      | { outcome: "landed"; sale: RawSale }
      | { outcome: "never_landed" };
    try {
      answer = await this.deps.api.request("POST", "/sales/checkout/resolve", {
        branchId,
        body: { idempotencyKey: row.id, workSessionId: row.work_session_id },
        headers: { "x-terminal-session": workSessionId },
      });
    } catch (error) {
      // No answer, or refused before the lookup (sign-in, permission, another counter): the sale
      // stays pending exactly as it was, for the seller or someone else to confirm later.
      if (error instanceof ApiError && error.uncertain)
        throw new ActionFailure(
          "CHECKOUT_UNCERTAIN",
          "The server did not answer. The sale is still waiting to be confirmed.",
        );
      throw error;
    }
    if (answer.outcome === "landed") {
      this.completeSuccessfulSale(row.id, answer.sale);
      this.deps.logger.info("checkout.resolved", {
        draftId: row.id,
        saleId: answer.sale.id,
      });
      return toSale(answer.sale);
    }
    this.mark(row.id, "refused", { errorCode: "CHECKOUT_NEVER_LANDED" });
    this.deps.logger.info("checkout.never_landed", { draftId: row.id });
    throw new ActionFailure(
      "CHECKOUT_NEVER_LANDED",
      "That sale never went through, and now it can't. Ring it up again if the customer still wants it.",
    );
  }

  /**
   * Sales sent without a definite answer, with who rang each up. Anyone signed in here can confirm
   * one; the seller's name is shown because the sale stays theirs either way.
   */
  pending(): CheckoutDraftView[] {
    const rows = this.deps.db
      .prepare(
        `SELECT d.*, (SELECT staff_name FROM staff_session_log l WHERE l.work_session_id = d.work_session_id) AS staff_name
         FROM checkout_draft d WHERE d.status IN ('submitted', 'uncertain') ORDER BY d.created_at`,
      )
      .all() as (DraftRow & { staff_name: string | null })[];
    const signedIn = this.deps.terminal.current()?.staff.staffUserId ?? null;
    return rows.map((row) => ({
      draftId: row.id,
      staffUserId: row.staff_user_id,
      estimatedTotal: fromMinor(row.total_minor),
      createdAt: row.created_at,
      lineCount: (JSON.parse(row.request_json) as CheckoutRequest).items.length,
      coSignerId: row.co_signer_id,
      discountCoSignerId: row.discount_co_signer_id,
      staffName: row.staff_name,
      ownSale: row.staff_user_id === signedIn,
    }));
  }

  /** Marks the draft completed and records journal batch usage in one transaction (idempotent per sale id). */
  private completeSuccessfulSale(draftId: string, sale: RawSale): void {
    const device = this.deps.terminal.current();
    const at = this.now().toISOString();
    const lines = sale.items.flatMap((i) => (i.batch?.id ? [{ batchId: i.batch.id, qty: i.qty }] : []));
    this.deps.db.transaction(() => {
      this.mark(draftId, "completed", { saleId: sale.id, invoiceNo: sale.invoiceNo }, at);
      if (device?.identity.enrollmentId && this.deps.offlineJournal) {
        this.deps.offlineJournal.recordOnlineSaleLinesIfNew(
          sale.id,
          device.identity.enrollmentId,
          lines,
          at,
        );
      }
    }).immediate();
  }

  private row(id: string): DraftRow | undefined {
    return this.deps.db
      .prepare("SELECT * FROM checkout_draft WHERE id = ?")
      .get(id) as DraftRow | undefined;
  }

  private mark(
    id: string,
    status: DraftRow["status"],
    fields: { saleId?: string; invoiceNo?: string; errorCode?: string },
    updatedAt?: string,
  ) {
    this.deps.db
      .prepare(
        "UPDATE checkout_draft SET status = ?, sale_id = COALESCE(?, sale_id), invoice_no = COALESCE(?, invoice_no), error_code = ?, updated_at = ? WHERE id = ?",
      )
      .run(
        status,
        fields.saleId ?? null,
        fields.invoiceNo ?? null,
        fields.errorCode ?? null,
        updatedAt ?? this.now().toISOString(),
        id,
      );
  }

  private async send(
    id: string,
    request: CheckoutRequest,
    workSessionId: string,
    branchId: string,
    { coSign, discountCoSign }: { coSign?: CoSign; discountCoSign?: CoSign },
    resend: boolean,
  ): Promise<CompletedSale> {
    try {
      const sale = await this.deps.api.request<RawSale>(
        "POST",
        "/sales/checkout",
        {
          branchId,
          body: {
            ...request,
            ...(coSign ? { pharmacistApproval: coSign } : {}),
            ...(discountCoSign ? { discountApproval: discountCoSign } : {}),
          },
          headers: {
            "Idempotency-Key": id,
            "x-terminal-session": workSessionId,
          },
        },
      );
      this.completeSuccessfulSale(id, sale);
      this.deps.logger.info("checkout.completed", {
        draftId: id,
        saleId: sale.id,
      });
      return toSale(sale);
    } catch (error) {
      if (error instanceof ApiError && error.uncertain) {
        this.mark(id, "uncertain", { errorCode: error.code });
        throw new ActionFailure(
          "CHECKOUT_UNCERTAIN",
          "The server did not answer. The sale may have gone through: confirm it before taking payment again.",
        );
      }
      const errorCode = error instanceof ApiError ? error.code : "UNEXPECTED";
      if (!isDefiniteRefusal(error, resend)) {
        // Refused before the server could find the first attempt (sign-in, permission, the
        // co-sign PIN): the original may still have landed, so it stays pending.
        this.mark(id, "uncertain", { errorCode });
        throw discountCoSignRefusal(error);
      }
      this.mark(id, "refused", { errorCode });
      throw discountCoSignRefusal(error);
    } finally {
      // Nothing to clean: the PINs live only in this call's arguments.
    }
  }
}

const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** UI1 #205: the server's quick keys, keeping only well-formed ones (keys 1–6, once each). */
export function quickKeysOf(raw: unknown): QuickKey[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<number>();
  const keys: QuickKey[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const { key, productId, name } = entry as Record<string, unknown>;
    if (
      typeof key !== "number" ||
      !Number.isInteger(key) ||
      key < 1 ||
      key > 6 ||
      seen.has(key) ||
      typeof productId !== "string" ||
      !UUID_SHAPE.test(productId) ||
      typeof name !== "string"
    )
      continue;
    seen.add(key);
    keys.push({ key, productId, name });
  }
  return keys.sort((a, b) => a.key - b.key);
}
