import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { Injectable, NotFoundException } from "@nestjs/common";
import { AuditService } from "../audit/audit.service";
import { PrismaService } from "../prisma/prisma.service";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { SaleReadService } from "./sale-read.service";

/** How many activity entries one sale returns at most; a sale rarely has more than a dozen. */
const ACTIVITY_LIMIT = 200;

/** Payload fields the Activity tab may show. Others stay in the audit log. */
const SHOWN_PAYLOAD_KEYS = [
  "amount",
  "grandTotal",
  "invoiceNo",
  "reason",
  "requestNumber",
  "refundedTo",
  "refundTotal",
  "selfApproved",
  "count",
  "counterLabel",
  "approverName",
] as const;

export type SaleActivityEntry = {
  id: string;
  /** An audit event name (`sale.posted`, `sale.refund_approved`, …) or `sale.note`. */
  kind: string;
  at: string;
  actor: { id: string; fullName: string } | null;
  /** The note's text, for `sale.note`. */
  body?: string;
  details: Record<string, unknown>;
};

/**
 * SH1 #530 PR 7: what happened to one sale, newest first — its own audit events, those of its
 * refund requests and goods returns, and the notes people added. Notes are append-only; a
 * reprint at a counter is recorded so a second counter receipt for the same sale is never silent
 * (the web's "Receipt copy" is marked COPY on the paper and is not counted here).
 */
@Injectable()
export class SaleActivityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reads: SaleReadService,
    private readonly audit: AuditService,
  ) {}

  private async viewableSale(user: RequestUser, saleId: string) {
    const branchIds = (await this.reads.viewableBranches(user)).map((branch) => branch.id);
    const sale = await this.prisma.sale.findFirst({
      where: { id: saleId, tenantId: user.tenantId, branchId: { in: branchIds } },
      select: { id: true, branchId: true, invoiceNo: true },
    });
    if (!sale) throw new NotFoundException("Sale not found");
    return sale;
  }

  async activity(user: RequestUser, saleId: string): Promise<SaleActivityEntry[]> {
    const sale = await this.viewableSale(user, saleId);
    const [requests, returns] = await Promise.all([
      this.prisma.saleRefundRequest.findMany({
        where: { tenantId: user.tenantId, saleId },
        select: { id: true },
      }),
      this.prisma.goodsReturn.findMany({
        where: { tenantId: user.tenantId, saleId },
        select: { id: true },
      }),
    ]);
    const [events, notes] = await Promise.all([
      this.prisma.auditEvent.findMany({
        where: {
          tenantId: user.tenantId,
          OR: [
            { entityName: "sale", entityId: sale.id },
            ...(requests.length
              ? [{ entityName: "sale_refund_request", entityId: { in: requests.map((r) => r.id) } }]
              : []),
            ...(returns.length
              ? [{ entityName: "goods_return", entityId: { in: returns.map((r) => r.id) } }]
              : []),
          ],
        },
        select: {
          id: true,
          eventName: true,
          createdAt: true,
          payload: true,
          actor: { select: { id: true, fullName: true } },
        },
        orderBy: { createdAt: "desc" },
        take: ACTIVITY_LIMIT,
      }),
      this.prisma.saleNote.findMany({
        where: { tenantId: user.tenantId, saleId: sale.id },
        select: { id: true, body: true, createdAt: true, author: { select: { id: true, fullName: true } } },
        orderBy: { createdAt: "desc" },
        take: ACTIVITY_LIMIT,
      }),
    ]);
    const entries: SaleActivityEntry[] = [
      ...events
        // A note is shown from its own row, with its text; its audit twin would repeat it.
        .filter((event) => event.eventName !== "sale.note_added")
        .map((event) => ({
          id: event.id,
          kind: event.eventName,
          at: event.createdAt.toISOString(),
          actor: event.actor,
          details: shownDetails(event.payload),
        })),
      ...notes.map((note) => ({
        id: note.id,
        kind: "sale.note",
        at: note.createdAt.toISOString(),
        actor: note.author,
        body: note.body,
        details: {},
      })),
    ];
    return entries.sort((a, b) => b.at.localeCompare(a.at)).slice(0, ACTIVITY_LIMIT);
  }

  async addNote(user: RequestUser, saleId: string, body: string): Promise<SaleActivityEntry> {
    const sale = await this.viewableSale(user, saleId);
    const text = body.trim();
    return this.prisma.$transaction(async (tx) => {
      const note = await tx.saleNote.create({
        data: {
          tenantId: user.tenantId,
          branchId: sale.branchId,
          saleId: sale.id,
          body: text,
          createdBy: user.userId,
        },
        select: { id: true, body: true, createdAt: true, author: { select: { id: true, fullName: true } } },
      });
      await this.audit.log(
        {
          tenantId: user.tenantId,
          branchId: sale.branchId,
          actorUserId: user.userId,
          eventName: "sale.note_added",
          entityName: "sale",
          entityId: sale.id,
          payload: { noteId: note.id, invoiceNo: sale.invoiceNo },
        },
        tx,
      );
      return {
        id: note.id,
        kind: "sale.note",
        at: note.createdAt.toISOString(),
        actor: note.author,
        body: note.body,
        details: {},
      };
    });
  }

  /**
   * A counter printed this sale's receipt again. Recorded with the running count, so the
   * activity says "reprinted (2nd copy)" and a stack of copies stands out.
   */
  async recordReprint(
    user: RequestUser,
    branchId: string,
    saleId: string,
    counterLabel: string | null,
  ): Promise<{ count: number }> {
    const sale = await this.prisma.sale.findFirst({
      where: { id: saleId, tenantId: user.tenantId, branchId },
      select: { id: true, invoiceNo: true },
    });
    if (!sale) throw new NotFoundException("Sale not found");
    return this.prisma.$transaction(async (tx) => {
      // Lock the sale first, so two counters reprinting it in the same instant count 2nd and
      // 3rd copy rather than both saying 2nd.
      await tx.$queryRaw`
        SELECT id FROM sale WHERE id = ${sale.id}::uuid AND tenant_id = ${user.tenantId}::uuid FOR UPDATE`;
      const before = await tx.auditEvent.count({
        where: {
          tenantId: user.tenantId,
          entityName: "sale",
          entityId: sale.id,
          eventName: "sale.receipt_reprinted",
        },
      });
      const count = before + 1;
      await this.audit.log(
        {
          tenantId: user.tenantId,
          branchId,
          actorUserId: user.userId,
          eventName: "sale.receipt_reprinted",
          entityName: "sale",
          entityId: sale.id,
          payload: { invoiceNo: sale.invoiceNo, count, counterLabel },
        },
        tx,
      );
      return { count };
    });
  }

  /**
   * An export took sales (and maybe customer phone numbers) out of the system: record who, how
   * many, from which branches and under which filters, once per branch in the file.
   */
  async recordExport(
    user: RequestUser,
    branchIds: string[],
    count: number,
    filters: Record<string, unknown>,
  ): Promise<void> {
    const exportId = randomUUID();
    const shown = Object.fromEntries(
      Object.entries(filters).filter(([, value]) => value !== undefined && value !== ""),
    );
    for (const branchId of branchIds) {
      await this.audit.log({
        tenantId: user.tenantId,
        branchId,
        actorUserId: user.userId,
        eventName: "sales.exported",
        entityName: "sales_export",
        entityId: exportId,
        payload: { count, branchCount: branchIds.length, filters: shown } as Prisma.InputJsonObject,
      });
    }
  }
}

function shownDetails(payload: unknown): Record<string, unknown> {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return {};
  const source = payload as Record<string, unknown>;
  const details: Record<string, unknown> = {};
  for (const key of SHOWN_PAYLOAD_KEYS) if (source[key] !== undefined) details[key] = source[key];
  return details;
}
