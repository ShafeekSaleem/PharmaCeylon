import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { containsCardNumber } from "@pharmaceylon/shared";
import { AuditService } from "../audit/audit.service";
import { PrismaService } from "../prisma/prisma.service";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import type { ResolveCollectedMoneyDto } from "./dto/sales-queues-query.dto";

/**
 * P6 #52: closing the two web recovery queues. Both write one retained management record beside
 * the immutable evidence and an audit event; neither posts or changes a sale, receipt, stock
 * movement, cash movement or card charge. A correction or refund of the customer's money happens on
 * the card machine or through the authorized refund workflows, and is linked here, not performed.
 *
 * Each is one row per item (unique), so a repeated request with the same content replays the row
 * and different content is refused: the natural idempotency of "closed once".
 */
@Injectable()
export class SalesRecoveryResolutionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** A manager has read an accepted incident note. The note is evidence and stays as signed. */
  async reviewIncidentNote(user: RequestUser, branchId: string, recordId: string, note: string) {
    const text = this.cleanNote(note);
    return this.prisma.$transaction(async (tx) => {
      const record = await tx.offlineSupportRecord.findFirst({
        where: { tenantId: user.tenantId, branchId, kind: "sale_incident", recordId, status: "accepted" },
        include: { incidentReview: true },
        orderBy: { receivedAt: "desc" },
      });
      if (!record) throw new NotFoundException("Incident note not found");
      if (record.incidentReview) {
        if (record.incidentReview.note === text) return this.reviewRow(record.incidentReview, true);
        throw new ConflictException({ code: "INCIDENT_ALREADY_REVIEWED", message: "This incident note has already been reviewed" });
      }
      const review = await tx.offlineIncidentReview
        .create({
          data: { id: randomUUID(), tenantId: user.tenantId, branchId, supportRecordId: record.id, reviewedBy: user.userId, note: text },
        })
        .catch((error: unknown) => {
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")
            throw new ConflictException({ code: "INCIDENT_ALREADY_REVIEWED", message: "This incident note has already been reviewed" });
          throw error;
        });
      await this.audit.log(
        {
          tenantId: user.tenantId, branchId, actorUserId: user.userId,
          eventName: "sale_incident.reviewed", entityName: "offline_support_record", entityId: record.id,
          payload: { recordId: record.recordId, reviewId: review.id },
        },
        tx,
      );
      return this.reviewRow(review, false);
    });
  }

  /** Card money charged on a sale that was not honoured has been accounted for. */
  async resolveCollectedMoney(user: RequestUser, branchId: string, paymentId: string, dto: ResolveCollectedMoneyDto) {
    const note = this.cleanNote(dto.note);
    const refundReference = dto.refundReference?.trim() || null;
    if (dto.kind === "refunded_to_customer") {
      if (!refundReference) throw new BadRequestException("Give the card provider's reference for the refund");
      if (dto.saleId) throw new BadRequestException("A refund names no sale");
      if (containsCardNumber(refundReference)) throw new BadRequestException("That reference looks like a card number; give the provider's refund reference");
    } else {
      if (!dto.saleId) throw new BadRequestException("Name the sale this charge was applied to");
      if (refundReference) throw new BadRequestException("A charge applied to a sale has no refund reference");
    }
    return this.prisma.$transaction(async (tx) => {
      const payment = await tx.offlineCollectedPayment.findFirst({
        where: { id: paymentId, tenantId: user.tenantId, branchId },
        include: { resolution: true },
      });
      if (!payment) throw new NotFoundException("Collected payment not found");
      const same = (r: NonNullable<typeof payment.resolution>) =>
        r.kind === dto.kind && r.note === note && r.refundReference === refundReference && r.saleId === (dto.saleId ?? null);
      if (payment.resolution) {
        if (same(payment.resolution)) return this.resolutionRow(payment.resolution, true);
        throw new ConflictException({ code: "COLLECTED_MONEY_ALREADY_RESOLVED", message: "This collected payment has already been resolved" });
      }
      if (dto.kind === "applied_to_sale") await this.assertSaleTookThisCharge(tx, user.tenantId, branchId, dto.saleId!, payment);
      const resolution = await tx.offlineCollectedPaymentResolution
        .create({
          data: {
            id: randomUUID(), tenantId: user.tenantId, branchId, paymentId, kind: dto.kind, resolvedBy: user.userId,
            note, refundReference, saleId: dto.saleId ?? null,
          },
        })
        .catch((error: unknown) => {
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")
            throw new ConflictException({ code: "COLLECTED_MONEY_ALREADY_RESOLVED", message: "This collected payment has already been resolved" });
          throw error;
        });
      await this.audit.log(
        {
          tenantId: user.tenantId, branchId, actorUserId: user.userId,
          eventName: "collected_money.resolved", entityName: "offline_collected_payment", entityId: payment.id,
          payload: {
            resolutionId: resolution.id, kind: dto.kind, amountMinor: Number(payment.amountMinor),
            providerReference: payment.providerReference, settlementId: payment.settlementId,
            saleId: dto.saleId ?? null, refundReference,
          },
        },
        tx,
      );
      return this.resolutionRow(resolution, false);
    });
  }

  /**
   * "Applied to a sale" must be a real, live sale at this branch that took this very charge: a card
   * payment of the same amount carrying the card provider's reference, and no other collected
   * payment already applied to it. Otherwise the money would be marked accounted for against nothing.
   */
  private async assertSaleTookThisCharge(
    tx: Prisma.TransactionClient,
    tenantId: string,
    branchId: string,
    saleId: string,
    payment: { id: string; amountMinor: bigint; providerReference: string },
  ) {
    const sale = await tx.sale.findFirst({
      where: { id: saleId, tenantId, branchId, status: { in: ["posted", "partially_refunded"] } },
      include: { payments: { where: { method: "card" } } },
    });
    if (!sale) throw new BadRequestException("That sale isn't a live sale at this branch");
    const amount = new Prisma.Decimal(payment.amountMinor.toString()).div(100);
    const matched = sale.payments.some((p) => p.reference === payment.providerReference && p.amount.equals(amount));
    if (!matched)
      throw new BadRequestException("That sale has no card payment for this amount with the charge's provider reference");
    const taken = await tx.offlineCollectedPaymentResolution.findFirst({ where: { tenantId, saleId, paymentId: { not: payment.id } }, select: { id: true } });
    if (taken) throw new ConflictException({ code: "SALE_ALREADY_APPLIED", message: "Another collected payment is already applied to that sale" });
  }

  private cleanNote(note: string) {
    const text = note.trim();
    if (!text) throw new BadRequestException("Say what was done");
    if (containsCardNumber(text)) throw new BadRequestException("A note can't contain a card number");
    return text;
  }

  private reviewRow(r: { id: string; supportRecordId: string; reviewedBy: string; reviewedAt: Date; note: string }, replayed: boolean) {
    return { id: r.id, supportRecordId: r.supportRecordId, reviewedBy: r.reviewedBy, reviewedAt: r.reviewedAt.toISOString(), note: r.note, replayed };
  }

  private resolutionRow(
    r: { id: string; paymentId: string; kind: string; resolvedBy: string; resolvedAt: Date; note: string; refundReference: string | null; saleId: string | null },
    replayed: boolean,
  ) {
    return {
      id: r.id, paymentId: r.paymentId, kind: r.kind, resolvedBy: r.resolvedBy, resolvedAt: r.resolvedAt.toISOString(),
      note: r.note, refundReference: r.refundReference, saleId: r.saleId, replayed,
    };
  }
}
