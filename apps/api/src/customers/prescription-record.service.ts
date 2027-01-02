import { randomUUID } from "node:crypto";
import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { AuditService } from "../audit/audit.service";
import { businessDateKey, safeTimeZone } from "../common/business-date.util";
import { PrismaService } from "../prisma/prisma.service";
import { csvCell } from "../sales/sale-history-csv";
import { AccessService } from "../security/access.service";
import { POS_ROLLOUT_SELECT, resolvePosRollout } from "../tenant/pos-rollout";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { findAccessiblePrescription } from "./prescription-access";
import { MANAGE_PRESCRIPTIONS, type PrescriptionEventDetails } from "./prescription-lifecycle.service";
import { readValidityRule } from "./prescription-validity";
import {
  PrescriptionsService,
  presentPrescription,
  registerRowSelect,
  registerWhere,
  toDispensing,
  type RegisterFilters,
} from "./prescriptions.service";

const VIEW_PRESCRIPTIONS = "prescriptions.view";

/** The sales one prescription's panel lists; `_count.sales` has them all. */
export const RECORD_SALES_SHOWN = 20;
const ACTIVITY_LIMIT = 200;
/** The most prescriptions one export holds; a longer register is narrowed first. */
export const PRESCRIPTIONS_EXPORT_LIMIT = 5000;

export type PrescriptionActivityEntry = {
  id: string;
  kind:
    | "prescription.recorded"
    | "prescription.dispensed"
    | "prescription.note"
    | "prescription.corrected"
    | "prescription.checked"
    | "prescription.cancelled"
    | "prescription.linked";
  at: string;
  actor: { id: string; fullName: string } | null;
  /** The note's text, for `prescription.note`. */
  body?: string;
  details: {
    /** The pharmacist whose registration was checked when it was recorded; null when none was. */
    checkedBy?: { fullName: string; slmcNumber: string } | null;
    saleId?: string;
    invoiceNo?: string;
    /** `posted`, `voided`, `refunded` or `partially_refunded`. */
    saleStatus?: string;
    dispensedBy?: string | null;
    /** `prescription.corrected`: what it said and what it says now. */
    changes?: PrescriptionEventDetails["corrected"]["changes"];
    /** `prescription.corrected`: the check it undid, if it had one. */
    clearedCheck?: { fullName: string; slmcNumber: string } | null;
    /** `prescription.cancelled`: why. */
    reason?: string;
    /** `prescription.linked`: the customer before and after. */
    from?: { id: string; fullName: string } | null;
    to?: { id: string; fullName: string } | null;
  };
};

const NOTE_SELECT = {
  id: true,
  body: true,
  createdAt: true,
  author: { select: { id: true, fullName: true } },
} satisfies Prisma.PrescriptionNoteSelect;

function noteEntry(
  note: Prisma.PrescriptionNoteGetPayload<{ select: typeof NOTE_SELECT }>,
): PrescriptionActivityEntry {
  return {
    id: note.id,
    kind: "prescription.note",
    at: note.createdAt.toISOString(),
    actor: note.author,
    body: note.body,
    details: {},
  };
}

/**
 * One prescription opened from the register: what was sold against it, what happened to it, the
 * team's notes, and the register as a file. What the doctor prescribed isn't recorded, so the
 * items are the linked sales' own lines. The register and its export are the active branch's; one
 * prescription opens from any branch the person may view prescriptions at, since a customer's
 * history links to all of them.
 */
@Injectable()
export class PrescriptionRecordService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: AccessService,
    private readonly prescriptions: PrescriptionsService,
  ) {}

  async record(user: RequestUser, id: string) {
    const { tenantId } = user;
    const { branchId, actor } = await findAccessiblePrescription(
      this.prisma,
      this.access,
      user,
      id,
      VIEW_PRESCRIPTIONS,
    );
    const select = registerRowSelect(tenantId, branchId, RECORD_SALES_SHOWN);
    const [row, rule] = await Promise.all([
      this.prisma.prescription.findFirst({
        where: { id, tenantId, branchId },
        select: {
          ...select,
          branch: { select: { id: true, name: true, ...POS_ROLLOUT_SELECT } },
          sales: {
            ...select.sales,
            select: {
              ...select.sales.select,
              grandTotal: true,
              items: {
                select: {
                  id: true,
                  qty: true,
                  product: { select: { name: true, requiresPrescription: true, isControlled: true } },
                  batch: { select: { batchNo: true, expiryDate: true } },
                },
                orderBy: { createdAt: "asc" },
              },
            },
          },
        },
      }),
      readValidityRule(this.prisma, tenantId),
    ]);
    if (!row) throw new NotFoundException("Prescription not found");
    const seesMoney = actor.has("sales.view");
    const { sales, branch, ...prescription } = row;
    return {
      ...presentPrescription(prescription, rule),
      /** Months the pharmacy's rule gives one with no end date; 0 = the rule is off. */
      validityMonths: rule.months,
      branch: { id: branch.id, name: branch.name },
      /** Its branch has gone live on PharmaCeylon POS, so it has counters to check this at. */
      hasCounter: resolvePosRollout(branch).state !== "not_live",
      /** May this person correct, cancel or link it, at the branch it belongs to. */
      canManage: actor.has(MANAGE_PRESCRIPTIONS),
      dispensings: sales.map((sale) => ({
        ...toDispensing(sale),
        /** Null without `sales.view`. */
        grandTotal: seesMoney ? sale.grandTotal.toFixed(2) : null,
        items: sale.items.map((item) => ({
          id: item.id,
          name: item.product.name,
          batchNo: item.batch.batchNo,
          expiryDate: item.batch.expiryDate.toISOString().slice(0, 10),
          qty: item.qty,
          /** Anything else on the bill was sold beside the prescription, not on it. */
          needsPrescription: item.product.requiresPrescription || item.product.isControlled,
        })),
      })),
    };
  }

  /** What happened to it, newest first: recorded, changed, checked, each sale on it, and notes. */
  async activity(user: RequestUser, id: string): Promise<PrescriptionActivityEntry[]> {
    const { tenantId } = user;
    const { branchId } = await findAccessiblePrescription(this.prisma, this.access, user, id, VIEW_PRESCRIPTIONS);
    const rx = await this.prisma.prescription.findFirst({
      where: { id, tenantId, branchId },
      select: {
        id: true,
        createdAt: true,
        creator: { select: { id: true, fullName: true } },
        checker: { select: { fullName: true } },
        checkedRegistration: { select: { slmcNumber: true } },
      },
    });
    if (!rx) throw new NotFoundException("Prescription not found");
    const [sales, notes, events] = await Promise.all([
      this.prisma.sale.findMany({
        // Voided sales too: the register doesn't count them, but what happened stays visible here.
        where: { tenantId, branchId, prescriptionId: rx.id },
        select: {
          id: true,
          invoiceNo: true,
          status: true,
          soldAt: true,
          seller: { select: { id: true, fullName: true } },
          dispenser: { select: { fullName: true } },
        },
        orderBy: { soldAt: "desc" },
        take: ACTIVITY_LIMIT,
      }),
      this.prisma.prescriptionNote.findMany({
        where: { tenantId, branchId, prescriptionId: rx.id },
        select: NOTE_SELECT,
        orderBy: { createdAt: "desc" },
        take: ACTIVITY_LIMIT,
      }),
      this.prisma.prescriptionEvent.findMany({
        where: { tenantId, branchId, prescriptionId: rx.id },
        select: {
          id: true,
          kind: true,
          details: true,
          createdAt: true,
          actor: { select: { id: true, fullName: true } },
        },
        orderBy: { createdAt: "desc" },
        take: ACTIVITY_LIMIT,
      }),
    ]);
    // Who checked it when it was recorded: a correction since then kept the check it undid, and a
    // later check means there was none.
    const firstCheckChange = events.filter((e) => e.kind === "corrected" || e.kind === "checked").at(-1);
    const checkedAtRecording = firstCheckChange
      ? firstCheckChange.kind === "corrected"
        ? (firstCheckChange.details as unknown as PrescriptionEventDetails["corrected"]).clearedCheck
        : null
      : rx.checker && rx.checkedRegistration
        ? { fullName: rx.checker.fullName, slmcNumber: rx.checkedRegistration.slmcNumber }
        : null;
    const entries: PrescriptionActivityEntry[] = [
      ...notes.map(noteEntry),
      ...events.map((event) => {
        const details = event.details as PrescriptionActivityEntry["details"] & { fullName?: string; slmcNumber?: string };
        return {
          id: event.id,
          kind: `prescription.${event.kind}` as PrescriptionActivityEntry["kind"],
          at: event.createdAt.toISOString(),
          actor: event.actor,
          details:
            event.kind === "checked"
              ? { checkedBy: { fullName: details.fullName ?? "", slmcNumber: details.slmcNumber ?? "" } }
              : details,
        };
      }),
      ...sales.map((sale) => ({
        id: sale.id,
        kind: "prescription.dispensed" as const,
        at: sale.soldAt.toISOString(),
        actor: sale.seller,
        details: {
          saleId: sale.id,
          invoiceNo: sale.invoiceNo,
          saleStatus: sale.status,
          dispensedBy: sale.dispenser?.fullName ?? null,
        },
      })),
      {
        id: rx.id,
        kind: "prescription.recorded",
        at: rx.createdAt.toISOString(),
        actor: rx.creator,
        details: { checkedBy: checkedAtRecording },
      },
    ];
    return entries.sort((a, b) => b.at.localeCompare(a.at)).slice(0, ACTIVITY_LIMIT);
  }

  /** Notes are append-only, like a sale's: what someone wrote stays as they wrote it. */
  async addNote(user: RequestUser, id: string, body: string): Promise<PrescriptionActivityEntry> {
    const { tenantId } = user;
    const rx = await findAccessiblePrescription(this.prisma, this.access, user, id, VIEW_PRESCRIPTIONS);
    const { branchId } = rx;
    return this.prisma.$transaction(async (tx) => {
      const note = await tx.prescriptionNote.create({
        data: { tenantId, branchId, prescriptionId: rx.id, body: body.trim(), createdBy: user.userId },
        select: NOTE_SELECT,
      });
      await this.audit.log(
        {
          tenantId,
          branchId,
          actorUserId: user.userId,
          eventName: "prescription.note_added",
          entityName: "prescription",
          entityId: rx.id,
          // The text may name a patient's condition, so it stays out of the audit log.
          payload: { noteId: note.id, rxNumber: rx.rxNumber },
        },
        tx,
      );
      return noteEntry(note);
    });
  }

  /**
   * The register under these filters as a CSV. Patient names leave the system in it, so who took
   * it, how many and under which filters is audited. A register longer than the limit is refused
   * rather than cut short.
   */
  async exportCsv(
    user: RequestUser,
    branchId: string,
    filters: RegisterFilters & { sort?: string; dir?: string },
  ): Promise<string> {
    const { tenantId } = user;
    const rule = await readValidityRule(this.prisma, tenantId);
    const where = registerWhere(tenantId, branchId, filters, rule);
    const count = await this.prisma.prescription.count({ where });
    if (count > PRESCRIPTIONS_EXPORT_LIMIT)
      throw new BadRequestException(
        `These filters match ${count.toLocaleString("en")} prescriptions; one export holds ${PRESCRIPTIONS_EXPORT_LIMIT.toLocaleString("en")}. Narrow the list first.`,
      );
    const [rows, tenant] = await Promise.all([
      this.prescriptions.registerRows(where, rule, filters, registerRowSelect(tenantId, branchId, 1), {
        skip: 0,
        take: PRESCRIPTIONS_EXPORT_LIMIT,
      }),
      this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { timezone: true } }),
    ]);
    const timeZone = safeTimeZone(tenant?.timezone);
    const day = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : "");
    const header = [
      "Prescription",
      "Issued",
      "Valid until",
      "End date set by",
      "Patient",
      "Doctor",
      "Doctor reg. no.",
      "Recorded by",
      "Checked by",
      "SLMC no.",
      "Times dispensed",
      "Last dispensed",
      "Last receipt",
      "Cancelled",
      "Cancelled because",
    ];
    const lines = rows.map(({ sales, ...row }) => {
      const rx = presentPrescription(row, rule);
      const last = sales[0];
      return [
        csvCell(rx.rxNumber),
        csvCell(day(rx.issuedOn), false),
        csvCell(day(rx.validUntil), false),
        csvCell(rx.validUntilSource === "rule" ? "Pharmacy rule" : rx.validUntil ? "Prescription" : "", false),
        csvCell(rx.patientName),
        csvCell(rx.doctorName),
        csvCell(rx.doctorRegNo),
        csvCell(rx.recordedBy.fullName),
        csvCell(rx.checkedBy?.fullName),
        csvCell(rx.checkedBy?.slmcNumber),
        csvCell(rx._count.sales, false),
        csvCell(last ? businessDateKey(timeZone, last.soldAt) : "", false),
        csvCell(last?.invoiceNo),
        csvCell(rx.cancelled ? businessDateKey(timeZone, new Date(rx.cancelled.at)) : "", false),
        csvCell(rx.cancelled?.reason),
      ].join(",");
    });
    await this.audit.log({
      tenantId,
      branchId,
      actorUserId: user.userId,
      eventName: "prescriptions.exported",
      entityName: "prescriptions_export",
      entityId: randomUUID(),
      payload: {
        count: rows.length,
        filters: Object.fromEntries(Object.entries(filters).filter(([, value]) => value)),
      } as Prisma.InputJsonObject,
    });
    // The byte-order mark tells Excel the file is UTF-8, for Sinhala and Tamil names.
    return `\ufeff${[header.join(","), ...lines].join("\r\n")}\r\n`;
  }
}
