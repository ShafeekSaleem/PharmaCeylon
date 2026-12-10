import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { AuditService } from "../audit/audit.service";
import { nextDocumentNumber } from "../common/document-sequence.util";
import { PrismaService } from "../prisma/prisma.service";
import { POS_ROLLOUT_SELECT, resolvePosRollout } from "../tenant/pos-rollout";
import type { CommandProvenance } from "../terminals/command-provenance";
import type { ClinicalEvidence } from "../clinical/pharmacist-registration.service";
import { PharmacistRegistrationService } from "../clinical/pharmacist-registration.service";
import { PharmacistApprovalService } from "../sales/pharmacist-approval.service";
import { CreatePrescriptionDto, RecordPrescriptionDto } from "./dto/create-prescription.dto";

/** The permission a web co-signer needs, the same one the counter's co-sign asks for. */
const RECORD_PERMISSION = "prescriptions.create";

/** The registration a prescription recorded on the web was checked against (#295). */
type WebCheck = ClinicalEvidence & { pharmacistUserId: string; via: "self" | "co_sign" };

/** Who recorded a prescription and which pharmacist verified it (P1 #47). */
export const PRESCRIPTION_PEOPLE_SELECT = {
  creator: { select: { id: true, fullName: true } },
  checker: { select: { id: true, fullName: true } },
  checkedRegistration: { select: { slmcNumber: true } },
} satisfies Prisma.PrescriptionSelect;

type PeopleRow = Prisma.PrescriptionGetPayload<{ select: typeof PRESCRIPTION_PEOPLE_SELECT }>;

/**
 * `recordedBy` typed it in; `checkedBy` is the pharmacist whose SLMC registration the signed counter
 * command relied on (a PIN co-signer, or a registered pharmacist recording alone), with that
 * registration's number. Registers and inspectors need the second. The web route checks the same
 * way since #295; it is null only for a prescription recorded on the web before that.
 */
export function withPrescriptionPeople<T extends PeopleRow>(row: T) {
  const { creator, checker, checkedRegistration, ...rest } = row;
  return {
    ...rest,
    recordedBy: { id: creator.id, fullName: creator.fullName },
    checkedBy:
      checker && checkedRegistration
        ? { id: checker.id, fullName: checker.fullName, slmcNumber: checkedRegistration.slmcNumber }
        : null,
  };
}

const PRESCRIPTION_SELECT = {
  id: true,
  rxNumber: true,
  patientName: true,
  doctorName: true,
  doctorRegNo: true,
  issuedOn: true,
  validUntil: true,
  notes: true,
  customerId: true,
  createdAt: true,
  customer: { select: { id: true, fullName: true, phone: true } },
  ...PRESCRIPTION_PEOPLE_SELECT,
} satisfies Prisma.PrescriptionSelect;

/**
 * The sales a register counts as dispensed against a prescription. A prescription belongs to one
 * branch, and checkout only links it there, but the column itself carries no such constraint, so
 * the register scopes by tenant and branch itself. A voided sale dispensed nothing.
 */
function dispensedHere(tenantId: string, branchId: string): Prisma.SaleWhereInput {
  return { tenantId, branchId, status: { not: "voided" } };
}

/** How many of a prescription's dispensings the register lists; `_count.sales` has them all. */
export const DISPENSINGS_SHOWN = 5;

/** Midnight UTC today — the boundary a prescription lapses on. */
function startOfUtcToday(): Date {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
}

/** Parse a `YYYY-MM-DD` (or ISO) string into a UTC calendar date. */
function toUtcDate(value: string): Date {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestException(`Invalid date: ${value}`);
  }
  return new Date(
    Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate()),
  );
}

@Injectable()
export class PrescriptionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly approvals?: PharmacistApprovalService,
    @Optional() private readonly registrations?: PharmacistRegistrationService,
  ) {}

  /** Who may co-sign a web prescription here: `prescriptions.create` and a current registration. */
  cosigners(tenantId: string, branchId: string) {
    return this.clinical().approvals.listApprovers(tenantId, branchId, RECORD_PERMISSION);
  }

  private clinical() {
    if (!this.approvals || !this.registrations)
      throw new Error("Recording prescriptions on the web needs the pharmacist approval and registration services");
    return { approvals: this.approvals, registrations: this.registrations };
  }

  async search(
    tenantId: string,
    branchId: string,
    options: { q?: string; customerId?: string; take?: number } = {},
  ) {
    const term = options.q?.trim();
    const rows = await this.prisma.prescription.findMany({
      where: {
        tenantId,
        branchId,
        ...(options.customerId ? { customerId: options.customerId } : {}),
        ...(term
          ? {
              OR: [
                { rxNumber: { contains: term, mode: "insensitive" } },
                { patientName: { contains: term, mode: "insensitive" } },
                { doctorName: { contains: term, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      select: PRESCRIPTION_SELECT,
      orderBy: { createdAt: "desc" },
      take: Math.min(Math.max(options.take ?? 20, 1), 50),
    });
    return rows.map(withPrescriptionPeople);
  }

  /**
   * Paginated register for the Prescriptions page.
   *
   * `search` above backs the POS picker: capped at 50, no total. A register
   * needs paging and a count, plus validity filtering — "what is still valid"
   * and "what has lapsed" are the two questions a pharmacist actually asks of
   * this list.
   */
  async list(
    tenantId: string,
    branchId: string,
    filters: {
      q?: string;
      validity?: string;
      /** #365: "no" keeps prescriptions no registered pharmacist has checked; "yes" the rest. */
      checked?: string;
      /** #365: one prescriber, by name as recorded (case-insensitive). */
      prescriber?: string;
      page?: number;
      pageSize?: number;
    } = {},
  ) {
    const term = filters.q?.trim();
    const prescriber = filters.prescriber?.trim();
    const pageSize = Math.min(Math.max(filters.pageSize ?? 25, 1), 100);
    const page = Math.max(filters.page ?? 1, 1);
    const today = startOfUtcToday();

    const where: Prisma.PrescriptionWhereInput = {
      tenantId,
      branchId,
      // A prescription with no valid-until never lapses, so it counts as valid
      // and must be excluded from "expired" rather than silently dropped.
      ...(filters.validity === "valid"
        ? { OR: [{ validUntil: null }, { validUntil: { gte: today } }] }
        : filters.validity === "expired"
          ? { validUntil: { lt: today } }
          : {}),
      ...(filters.checked === "no"
        ? { checkedBy: null }
        : filters.checked === "yes"
          ? { checkedBy: { not: null } }
          : {}),
      ...(prescriber ? { doctorName: { equals: prescriber, mode: "insensitive" } } : {}),
      ...(term
        ? {
            AND: [
              {
                OR: [
                  { rxNumber: { contains: term, mode: "insensitive" } },
                  { patientName: { contains: term, mode: "insensitive" } },
                  { doctorName: { contains: term, mode: "insensitive" } },
                ],
              },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.prescription.findMany({
        where,
        select: {
          ...PRESCRIPTION_SELECT,
          // Counted and listed alike: this tenant and branch, never a voided sale (review on #285).
          _count: { select: { sales: { where: dispensedHere(tenantId, branchId) } } },
          // W5 #67: a dispensing register says what was dispensed against each prescription, by
          // whom, and under which SLMC registration. The latest few; the count says how many.
          sales: {
            where: dispensedHere(tenantId, branchId),
            select: {
              id: true, invoiceNo: true, status: true, soldAt: true,
              dispenser: { select: { id: true, fullName: true } },
              dispenserRegistration: { select: { slmcNumber: true } },
            },
            orderBy: { soldAt: "desc" },
            take: DISPENSINGS_SHOWN,
          },
        },
        orderBy: { issuedOn: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.prescription.count({ where }),
    ]);
    // #365: the "Not checked" chip's count and the prescriber picker, for the whole branch
    // register whatever the filters, so the chip and the options don't vanish once one is chosen.
    const [notCheckedCount, prescribers] = await Promise.all([
      this.prisma.prescription.count({ where: { tenantId, branchId, checkedBy: null } }),
      this.prisma.prescription.groupBy({
        by: ["doctorName"],
        where: { tenantId, branchId },
        _count: { _all: true },
        orderBy: { doctorName: "asc" },
        take: 200,
      }),
    ]);

    return {
      notCheckedCount,
      prescribers: prescribers.map((p) => ({ name: p.doctorName, count: p._count._all })),
      items: items.map(({ sales, ...row }) => ({
        ...withPrescriptionPeople(row),
        dispensings: sales.map((sale) => ({
          saleId: sale.id,
          invoiceNo: sale.invoiceNo,
          status: sale.status,
          dispensedAt: sale.soldAt.toISOString(),
          // Null when no one was recorded as dispensing (a sale from before dispensers were kept).
          dispensedBy: sale.dispenser
            ? { id: sale.dispenser.id, fullName: sale.dispenser.fullName,
                slmcNumber: sale.dispenserRegistration?.slmcNumber ?? null }
            : null,
        })),
      })),
      total,
      page,
      pageSize,
    };
  }

  async getOne(tenantId: string, branchId: string, id: string) {
    const rx = await this.prisma.prescription.findFirst({
      where: { id, tenantId, branchId },
      select: PRESCRIPTION_SELECT,
    });
    if (!rx) throw new NotFoundException("Prescription not found");
    return withPrescriptionPeople(rx);
  }

  /**
   * The browser route. At a branch live on PharmaCeylon POS it refuses: prescriptions are recorded
   * at a counter there, through the signed command (P1 #47). Before go-live and during an owner's
   * fallback it records, with the same clinical check as the counter (#295, decided 2026-12-03):
   * the person recording holds a current SLMC registration at the branch, or a registered
   * pharmacist co-signs with their till PIN (`pharmacistApproval`). The registration relied on is
   * stored with the prescription as `checkedBy`, share-locked until it commits.
   */
  async create(
    tenantId: string,
    branchId: string,
    userId: string,
    input: RecordPrescriptionDto,
  ) {
    const { approvals, registrations } = this.clinical();
    const { pharmacistApproval, ...dto } = input;
    // A live branch is refused before any PIN is tried, so a co-sign sent there can't use up the
    // pharmacist's attempts (review on #299). Read again inside the transaction below.
    await this.assertWebMayRecord(this.prisma, tenantId, branchId);
    // The PIN is checked outside the transaction, so a wrong one is counted even though nothing is
    // recorded (as at checkout).
    const cosigner = pharmacistApproval
      ? await approvals.verifyApproverPin(
          tenantId,
          branchId,
          pharmacistApproval.approverUserId,
          pharmacistApproval.pin,
          userId,
          RECORD_PERMISSION,
        )
      : null;
    return this.prisma.$transaction(async (tx) => {
      await this.assertWebMayRecord(tx, tenantId, branchId);
      const pharmacistUserId = cosigner?.approverUserId ?? userId;
      let evidence: ClinicalEvidence;
      try {
        evidence = await registrations.assertQualified(tx, { tenantId, branchId, userId: pharmacistUserId });
      } catch (error) {
        const code =
          error instanceof ForbiddenException
            ? (error.getResponse() as { code?: unknown }).code
            : undefined;
        if (code !== "PHARMACIST_REQUIRED") throw error;
        throw new ForbiddenException(
          cosigner
            ? {
                code: "APPROVER_NOT_QUALIFIED",
                message: `${cosigner.approverName} has no current SLMC registration at this branch, so they can't co-sign prescriptions. Choose another pharmacist, or ask the owner to record or renew the registration.`,
              }
            : {
                code: "RECORDER_NOT_QUALIFIED",
                message:
                  "You have no current SLMC registration at this branch. Ask a registered pharmacist to co-sign with their PIN.",
              },
        );
      }
      return this.createInTransaction(tx, tenantId, branchId, userId, dto, undefined, {
        ...evidence,
        pharmacistUserId,
        via: cosigner ? "co_sign" : "self",
      });
    });
  }

  /** At a branch live on PharmaCeylon POS, prescriptions are recorded at a counter. */
  private async assertWebMayRecord(
    db: Pick<Prisma.TransactionClient, "branch">,
    tenantId: string,
    branchId: string,
  ) {
    const branch = await db.branch.findFirst({
      where: { id: branchId, tenantId },
      select: POS_ROLLOUT_SELECT,
    });
    if (branch && resolvePosRollout(branch).state === "live")
      throw new ForbiddenException({
        code: "PRESCRIPTION_AT_COUNTER",
        message:
          "This branch uses PharmaCeylon POS: record the prescription at a counter, where the pharmacist's registration is checked.",
      });
  }

  /**
   * Recording core shared by the browser route and the signed terminal executor, in the
   * caller's transaction. `command` is verified provenance (including the SLMC registration the
   * pharmacist was qualified by) copied into the success audit.
   */
  async createInTransaction(
    tx: Prisma.TransactionClient,
    tenantId: string,
    branchId: string,
    userId: string,
    dto: CreatePrescriptionDto,
    command?: CommandProvenance,
    /** The browser route's clinical check (#295); the signed command's is in `command`. */
    webCheck?: WebCheck,
  ) {
    const issuedOn = toUtcDate(dto.issuedOn);
    const validUntil = dto.validUntil ? toUtcDate(dto.validUntil) : null;
    if (validUntil && validUntil < issuedOn) {
      throw new BadRequestException("Valid-until cannot be before the issue date");
    }

    if (dto.customerId) {
      const customer = await tx.customer.findFirst({
        where: { id: dto.customerId, tenantId },
        select: { id: true },
      });
      if (!customer) throw new BadRequestException("Customer not found");
    }

    const rxNumber =
      dto.rxNumber?.trim() ||
      (await nextDocumentNumber(tx, tenantId, branchId, "prescription", "RX-"));

    const clash = await tx.prescription.findFirst({
      where: { tenantId, branchId, rxNumber },
      select: { id: true },
    });
    if (clash) {
      throw new BadRequestException(`Prescription ${rxNumber} already exists`);
    }

    let created;
    try {
      created = await tx.prescription.create({
        data: {
          tenantId,
          branchId,
          rxNumber,
          patientName: dto.patientName.trim(),
          doctorName: dto.doctorName.trim(),
          doctorRegNo: dto.doctorRegNo?.trim() || null,
          issuedOn,
          validUntil,
          notes: dto.notes?.trim() || null,
          customerId: dto.customerId ?? null,
          createdBy: userId,
          // The signed command's clinical evidence: who verified it, and on which registration.
          checkedBy: command?.pharmacistUserId ?? webCheck?.pharmacistUserId ?? null,
          checkedRegistrationId: command?.pharmacistRegistrationId ?? webCheck?.registrationId ?? null,
        },
        select: PRESCRIPTION_SELECT,
      });
    } catch (e) {
      // Two counters typing the same number at once: the unique index decides.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        throw new BadRequestException(`Prescription ${rxNumber} already exists`);
      }
      throw e;
    }
    await this.audit.log(
      {
        tenantId,
        branchId,
        actorUserId: userId,
        eventName: "prescription.recorded",
        entityName: "prescription",
        entityId: created.id,
        payload: {
          rxNumber: created.rxNumber,
          customerId: created.customerId,
          ...(command ? { command } : {}),
          ...(webCheck
            ? {
                check: {
                  via: webCheck.via,
                  pharmacistUserId: webCheck.pharmacistUserId,
                  pharmacistRegistrationId: webCheck.registrationId,
                  slmcNumber: webCheck.slmcNumber,
                },
              }
            : {}),
        },
      },
      tx,
    );
    return withPrescriptionPeople(created);
  }
}
