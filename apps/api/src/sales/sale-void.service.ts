import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PaymentMethod, Prisma, SaleRefundRequestStatus, SaleStatus } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { AuditService } from "../audit/audit.service";
import { PrismaService } from "../prisma/prisma.service";
import { AccessService } from "../security/access.service";
import { approvalDocument } from "../security/approval-documents";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { ManagementApprovalsService } from "../security/management-approvals.service";
import type { CommandProvenance } from "../terminals/command-provenance";
import { TillShiftsService } from "../terminals/shifts/till-shifts.service";
import { denied } from "../terminals/terminal-wire";
import { ApproverCoSignService } from "./approver-cosign.service";
import type { SaleVoidApprovalDto } from "./dto/sale-void-approval.dto";
import { SalesService } from "./sales.service";

type Tx = Prisma.TransactionClient;
type Paid = { method: PaymentMethod; amount: Prisma.Decimal };

/** Long enough to prepare, sign and run one void; short enough that an unused approval is gone. */
export const VOID_APPROVAL_LIFETIME_MS = 5 * 60_000;
/** Money taken outside the drawer: someone reverses it on the card machine or in the wallet. */
const REVERSED_ELSEWHERE: readonly PaymentMethod[] = [PaymentMethod.card, PaymentMethod.mobile_wallet];

const notThisShift = () =>
  new ConflictException({
    code: "VOID_NOT_THIS_SHIFT",
    message: "Only a sale from your own open shift on this till can be voided. Use Return items instead.",
  });

/** How the sale's money goes back: every method as it was paid, cash less the change given. */
export function voidPaidBack(payments: ReadonlyArray<Paid>, changeDue: Prisma.Decimal): Paid[] {
  const totals = new Map<PaymentMethod, Prisma.Decimal>();
  for (const payment of payments)
    totals.set(payment.method, (totals.get(payment.method) ?? new Prisma.Decimal(0)).add(payment.amount));
  const cash = totals.get(PaymentMethod.cash);
  if (cash) totals.set(PaymentMethod.cash, cash.sub(changeDue));
  return [...totals].map(([method, amount]) => ({ method, amount })).filter((part) => part.amount.gt(0));
}

/**
 * Voiding a sale at the counter (SH1 #530, D2): a sale rung up by mistake, only while the shift it
 * was sold in is still open on that till, and always with a manager's PIN.
 *
 * 1. `approve` checks the PIN (`sales.void`) and records the approval of this exact sale and
 *    reason. It moves nothing and lasts five minutes.
 * 2. `voidInTransaction` is the signed command's core: it spends that approval on the seller's own
 *    session, puts the stock back and marks the sale voided. The shift row is share-locked, so a
 *    drawer count and a void can't cross.
 */
@Injectable()
export class SaleVoidService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: AccessService,
    private readonly approvals: ManagementApprovalsService,
    private readonly sales: SalesService,
    private readonly shifts: TillShiftsService,
    private readonly coSign: ApproverCoSignService,
  ) {}

  async approve(user: RequestUser, branchId: string, saleId: string, dto: SaleVoidApprovalDto) {
    const { tenantId } = user;
    // Said before a PIN is asked of anyone, and checked again under the locks below.
    await this.assertVoidable(this.prisma, user, branchId, saleId);
    // Outside the transaction, so a wrong PIN counts towards the approver's lockout.
    const approver = await this.coSign.verify({
      tenantId, branchId, sessionUserId: user.userId, coSign: dto.coSign, purpose: "void",
    });
    return this.prisma.$transaction(async (tx) => {
      const { identity } = await approvalDocument(tx, tenantId, branchId, "sale_void.execute", saleId, "approval");
      const actor = await this.access.resolveLive(user, branchId, tx);
      if (!actor.has("sales.pos_use")) denied("PERMISSION_DENIED");
      await this.assertVoidable(tx, user, branchId, saleId);
      await this.coSign.assertAuthority(tx, tenantId, branchId, approver.approverUserId, "void");
      await this.assertControlledAuthority(tx, tenantId, branchId, saleId, approver.approverUserId);
      const evidence = await this.approvals.issue(tx, user, branchId, "sale_void.execute", saleId, {
        approvalId: randomUUID(),
        expectedVersion: identity.documentVersion,
        expectedDigest: identity.documentDigest,
        reason: dto.reason,
        expiresAt: Date.now() + VOID_APPROVAL_LIFETIME_MS,
      }, { userId: approver.approverUserId });
      return {
        approvalId: evidence.approvalId,
        approverName: approver.approverName,
        expiresAt: evidence.expiresAt,
      };
    });
  }

  /** Whether voiding hands cash back out of the drawer (for classification). */
  async cashMovement(tx: Tx, tenantId: string, branchId: string, saleId: string): Promise<boolean> {
    const sale = await tx.sale.findFirst({
      where: { tenantId, branchId, id: saleId },
      select: { changeDue: true, payments: { select: { method: true, amount: true } } },
    });
    if (!sale) throw new NotFoundException("Sale not found");
    return voidPaidBack(sale.payments, sale.changeDue).some((part) => part.method === PaymentMethod.cash);
  }

  /**
   * Execution core, in the signed command's transaction. Lock order: sale, approval, shift, stock.
   * Once voided the sale is no longer an approvable document, so a second void is refused; a
   * resend of the same command replays its receipt.
   */
  async voidInTransaction(
    tx: Tx,
    user: RequestUser,
    branchId: string,
    input: { saleId: string; reason: string; reversalConfirmed: boolean; approvalId: string },
    command: CommandProvenance,
  ) {
    const { tenantId } = user;
    const { saleId } = input;
    const evidence = await this.approvals.requireForExecution(
      tx, user, branchId, "sale_void.execute", saleId, input.approvalId,
    );
    // The manager approved a reason too: another one is another approval.
    if (evidence.reason !== input.reason) denied("APPROVAL_INVALID");
    const shiftId = await this.shifts.forCounterRefund(tx, {
      tenantId, branchId, tillId: command.tillId, userId: user.userId, paysCash: false,
    });
    const sale = await this.assertVoidable(tx, user, branchId, saleId);
    if (!shiftId || sale.shiftId !== shiftId) throw notThisShift();
    const paidBack = voidPaidBack(sale.payments, sale.changeDue);
    if (paidBack.some((part) => REVERSED_ELSEWHERE.includes(part.method)) && !input.reversalConfirmed) {
      throw new BadRequestException({
        code: "VOID_REVERSAL_NOT_CONFIRMED",
        message: "Reverse the card or wallet payment first, then confirm it here.",
      });
    }

    await this.sales.voidInTransaction(tx, { tenantId, branchId, userId: user.userId, saleId });
    const approver = await tx.appUser.findFirst({
      where: { id: evidence.approvedByUserId, tenantMemberships: { some: { tenantId } } },
      select: { fullName: true },
    });
    await this.audit.log({
      tenantId, branchId, actorUserId: user.userId, eventName: "sale.voided",
      entityName: "sale", entityId: saleId,
      payload: {
        invoiceNo: sale.invoiceNo,
        reason: input.reason,
        amount: sale.grandTotal.toFixed(2),
        refundedTo: paidBack.map((part) => ({ method: part.method, amount: part.amount.toFixed(2) })),
        reversalConfirmed: input.reversalConfirmed,
        approvalId: evidence.approvalId,
        approvedByUserId: evidence.approvedByUserId,
        approverName: approver?.fullName ?? null,
        shiftId,
        command,
      },
    }, tx);
    return { invoiceNo: sale.invoiceNo, amount: sale.grandTotal, paidBack };
  }

  /** The sale's own state, with a reason a cashier can act on: posted, this person's open shift, no refund waiting. */
  private async assertVoidable(db: Tx | PrismaService, user: RequestUser, branchId: string, saleId: string) {
    const { tenantId } = user;
    const sale = await db.sale.findFirst({
      where: { tenantId, branchId, id: saleId },
      select: {
        invoiceNo: true, status: true, grandTotal: true, changeDue: true, shiftId: true,
        shift: { select: { staffUserId: true, closedAt: true } },
        payments: { select: { method: true, amount: true } },
      },
    });
    if (!sale) throw new NotFoundException("Sale not found");
    if (sale.status === SaleStatus.voided)
      throw new ConflictException({ code: "SALE_ALREADY_VOIDED", message: "This sale is already voided." });
    if (sale.status !== SaleStatus.posted)
      throw new ConflictException({
        code: "VOID_AFTER_REFUND",
        message: "Items from this sale were already refunded, so it can't be voided. Use Return items for the rest.",
      });
    if (!sale.shift || sale.shift.closedAt || sale.shift.staffUserId !== user.userId) throw notThisShift();
    const waiting = await db.saleRefundRequest.findFirst({
      where: {
        tenantId, branchId, saleId,
        status: { in: [SaleRefundRequestStatus.prepared, SaleRefundRequestStatus.approved] },
      },
      select: { requestNumber: true },
    });
    if (waiting)
      throw new ConflictException({
        code: "VOID_REFUND_WAITING",
        message: `Refund ${waiting.requestNumber} is waiting for this sale. Finish or cancel it first.`,
      });
    return sale;
  }

  /** As for refunds: controlled and prescription sales are undone by someone who can approve them. */
  private async assertControlledAuthority(tx: Tx, tenantId: string, branchId: string, saleId: string, approverUserId: string) {
    const sale = await this.sales.lockSaleForRefund(tx, tenantId, branchId, saleId);
    if (!this.sales.needsControlledRefundGate(sale)) return;
    const approver = await this.access.resolveApprovalAuthority({ tenantId, userId: approverUserId }, branchId, tx);
    if (!approver.has("sales.approve_controlled"))
      throw new ForbiddenException({
        code: "APPROVER_NOT_AUTHORISED",
        coSign: "void",
        message: "This sale has controlled or prescription items. Ask someone who can approve controlled sales.",
      });
  }
}
