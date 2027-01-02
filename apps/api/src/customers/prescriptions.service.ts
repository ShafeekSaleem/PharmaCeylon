import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { AuditService } from "../audit/audit.service";
import { addDays } from "../common/business-date.util";
import { nextDocumentNumber } from "../common/document-sequence.util";
import { PrismaService } from "../prisma/prisma.service";
import { POS_ROLLOUT_SELECT, resolvePosRollout } from "../tenant/pos-rollout";
import type { CommandProvenance } from "../terminals/command-provenance";
import type { ClinicalEvidence } from "../clinical/pharmacist-registration.service";
import { PharmacistRegistrationService } from "../clinical/pharmacist-registration.service";
import { PharmacistApprovalService } from "../sales/pharmacist-approval.service";
import { CreatePrescriptionDto, RecordPrescriptionDto } from "./dto/create-prescription.dto";
import {
  endByRule,
  endedBefore,
  endsBetween,
  endsFrom,
  readValidityRule,
  validityOf,
  type ValidityRule,
} from "./prescription-validity";

/** The permission a web co-signer needs, the same one the counter's co-sign asks for. */
const RECORD_PERMISSION = "prescriptions.create";

/** The registration a prescription recorded on the web was checked against (#295). */
export type WebCheck = ClinicalEvidence & { pharmacistUserId: string; via: "self" | "co_sign" };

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

/** What the pharmacy knows about one prescription: who, when it ends and whether it was cancelled. */
const LIFECYCLE_SELECT = {
  validUntilByRule: true,
  revision: true,
  cancelledAt: true,
  cancelReason: true,
  canceller: { select: { id: true, fullName: true } },
} satisfies Prisma.PrescriptionSelect;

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
  ...LIFECYCLE_SELECT,
  ...PRESCRIPTION_PEOPLE_SELECT,
} satisfies Prisma.PrescriptionSelect;

type LifecycleRow = PeopleRow & {
  issuedOn: Date;
  validUntil: Date | null;
  validUntilByRule: boolean;
  cancelledAt: Date | null;
  cancelReason: string | null;
  canceller: { id: string; fullName: string } | null;
};

/**
 * One prescription as every caller gets it: its people, the date it ends (by the pharmacy's rule
 * when the doctor wrote none), whether that day has passed, and its cancellation.
 */
export function presentPrescription<T extends LifecycleRow>(row: T, rule: ValidityRule) {
  const { validUntilByRule, cancelledAt, cancelReason, canceller, ...rest } = withPrescriptionPeople(row);
  return {
    ...rest,
    ...validityOf({ issuedOn: row.issuedOn, validUntil: row.validUntil, validUntilByRule }, rule),
    cancelled: cancelledAt
      ? { at: cancelledAt.toISOString(), reason: cancelReason ?? "", by: canceller }
      : null,
  };
}

/** Not cancelled: what the register, the counter and a customer's active list work with. */
export const NOT_CANCELLED = { cancelledAt: null } satisfies Prisma.PrescriptionWhereInput;

/**
 * The sales a register counts as dispensed against a prescription. A prescription belongs to one
 * branch, and checkout only links it there, but the column itself carries no such constraint, so
 * the register scopes by tenant and branch itself. A voided sale dispensed nothing.
 */
export function dispensedHere(tenantId: string, branchId: string): Prisma.SaleWhereInput {
  return { tenantId, branchId, status: { not: "voided" } };
}

/** How many of a prescription's dispensings the register lists; `_count.sales` has them all. */
export const DISPENSINGS_SHOWN = 5;

/** Parse a `YYYY-MM-DD` (or ISO) string into a UTC calendar date. */
export function toUtcDate(value: string): Date {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestException(`Invalid date: ${value}`);
  }
  return new Date(
    Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate()),
  );
}

/** A prescription ending this many days ahead or sooner runs out soon, as on the customers list. */
export const RUNS_OUT_SOON_DAYS = 14;

/** The register's quick filters. Each narrows on top of the search and the other filters. */
export const REGISTER_STATUSES = [
  "not_checked",
  "not_dispensed",
  "runs_out",
  "valid",
  "expired",
  "cancelled",
] as const;
export type RegisterStatus = (typeof REGISTER_STATUSES)[number];

export type RegisterFilters = {
  q?: string;
  status?: string;
  validity?: string;
  /** #365: "no" keeps prescriptions no registered pharmacist has checked; "yes" the rest. */
  checked?: string;
  /** #365: one prescriber, by name as recorded (case-insensitive). */
  prescriber?: string;
  /** "yes": a sale here was dispensed against it; "no": none was. */
  dispensed?: string;
  /** Issued within `30` or `90` days, or `over90` days ago. */
  issued?: string;
};

function statusWhere(
  status: Exclude<RegisterStatus, "cancelled">,
  tenantId: string,
  branchId: string,
  rule: ValidityRule,
): Prisma.PrescriptionWhereInput {
  switch (status) {
    case "not_checked":
      return { checkedBy: null };
    case "not_dispensed":
      return { sales: { none: dispensedHere(tenantId, branchId) } };
    case "runs_out":
      return endsBetween(rule, rule.today, addDays(rule.today, RUNS_OUT_SOON_DAYS));
    case "valid":
      return endsFrom(rule);
    case "expired":
      return endedBefore(rule);
  }
}

/** Whose end date: `by_rule` the pharmacy's rule, `no_end` none at all (only with the rule off). */
function validityWhere(validity: string | undefined, rule: ValidityRule): Prisma.PrescriptionWhereInput {
  switch (validity) {
    case "valid":
      return endsFrom(rule);
    case "expired":
      return endedBefore(rule);
    case "by_rule":
      return rule.months > 0
        ? { OR: [{ validUntilByRule: true }, { validUntil: null }] }
        : { validUntilByRule: true };
    case "no_end":
      return rule.months > 0 ? { id: { in: [] } } : { validUntil: null };
    default:
      return {};
  }
}

/**
 * The register's filters without its quick filter, so each quick filter can be counted under them.
 * Cancelled prescriptions are only in their own quick filter.
 */
function registerBaseWhere(
  tenantId: string,
  branchId: string,
  filters: RegisterFilters,
  rule: ValidityRule,
): Prisma.PrescriptionWhereInput {
  const term = filters.q?.trim();
  const prescriber = filters.prescriber?.trim();
  return {
    tenantId,
    branchId,
    ...validityWhere(filters.validity, rule),
    ...(filters.checked === "no"
      ? { checkedBy: null }
      : filters.checked === "yes"
        ? { checkedBy: { not: null } }
        : {}),
    ...(filters.dispensed === "no"
      ? { sales: { none: dispensedHere(tenantId, branchId) } }
      : filters.dispensed === "yes"
        ? { sales: { some: dispensedHere(tenantId, branchId) } }
        : {}),
    ...(filters.issued === "30" || filters.issued === "90"
      ? { issuedOn: { gte: addDays(rule.today, -Number(filters.issued)) } }
      : filters.issued === "over90"
        ? { issuedOn: { lt: addDays(rule.today, -90) } }
        : {}),
    ...(prescriber ? { doctorName: { equals: prescriber, mode: "insensitive" } } : {}),
    ...(term
      ? {
          // Under AND, so it can't collide with the validity OR and widen it.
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
}

/** Everything the register's filters match, its quick filter included. */
export function registerWhere(
  tenantId: string,
  branchId: string,
  filters: RegisterFilters,
  rule: ValidityRule,
): Prisma.PrescriptionWhereInput {
  const base = registerBaseWhere(tenantId, branchId, filters, rule);
  const status = REGISTER_STATUSES.find((known) => known === filters.status);
  if (status === "cancelled") return { AND: [base, { cancelledAt: { not: null } }] };
  return { AND: [base, NOT_CANCELLED, ...(status ? [statusWhere(status, tenantId, branchId, rule)] : [])] };
}

/** The order asked for, newest issued first otherwise. Ids break ties, so pages never overlap. */
export function registerOrder(
  sort?: string,
  dir?: string,
): Prisma.PrescriptionOrderByWithRelationInput[] {
  const order = dir === "desc" ? "desc" : "asc";
  const by: Prisma.PrescriptionOrderByWithRelationInput[] =
    sort === "rxNumber"
      ? [{ rxNumber: order }]
      : sort === "patient"
        ? [{ patientName: order }]
        : sort === "prescriber"
          ? [{ doctorName: order }]
          : sort === "validUntil"
            ? [{ validUntil: { sort: order, nulls: "last" } }]
            : [{ issuedOn: "desc" }];
  return [...by, { id: "asc" }];
}

/** One register row's sales: who dispensed each, and under which SLMC registration. */
const DISPENSING_SELECT = {
  id: true,
  invoiceNo: true,
  status: true,
  soldAt: true,
  dispenser: { select: { id: true, fullName: true } },
  dispenserRegistration: { select: { slmcNumber: true } },
} satisfies Prisma.SaleSelect;

/** A register row: the prescription, and the latest few sales dispensed against it here. */
export function registerRowSelect(tenantId: string, branchId: string, sales = DISPENSINGS_SHOWN) {
  return {
    ...PRESCRIPTION_SELECT,
    // Counted and listed alike: this tenant and branch, never a voided sale (review on #285).
    _count: { select: { sales: { where: dispensedHere(tenantId, branchId) } } },
    // W5 #67: a dispensing register says what was dispensed against each prescription, by
    // whom, and under which SLMC registration. The latest few; the count says how many.
    sales: {
      where: dispensedHere(tenantId, branchId),
      select: DISPENSING_SELECT,
      orderBy: { soldAt: "desc" },
      take: sales,
    },
  } satisfies Prisma.PrescriptionSelect;
}

export function toDispensing(sale: Prisma.SaleGetPayload<{ select: typeof DISPENSING_SELECT }>) {
  return {
    saleId: sale.id,
    invoiceNo: sale.invoiceNo,
    status: sale.status,
    dispensedAt: sale.soldAt.toISOString(),
    // Null when no one was recorded as dispensing (a sale from before dispensers were kept).
    dispensedBy: sale.dispenser
      ? {
          id: sale.dispenser.id,
          fullName: sale.dispenser.fullName,
          slmcNumber: sale.dispenserRegistration?.slmcNumber ?? null,
        }
      : null,
  };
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
    const rule = await readValidityRule(this.prisma, tenantId);
    const rows = await this.prisma.prescription.findMany({
      where: {
        tenantId,
        branchId,
        // The counter picks from this list, and a cancelled one is never dispensed.
        ...NOT_CANCELLED,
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
    return rows.map((row) => presentPrescription(row, rule));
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
    filters: RegisterFilters & { sort?: string; dir?: string; page?: number; pageSize?: number } = {},
  ) {
    const pageSize = Math.min(Math.max(filters.pageSize ?? 25, 1), 100);
    const page = Math.max(filters.page ?? 1, 1);
    const rule = await readValidityRule(this.prisma, tenantId);
    const { today } = rule;
    const where = registerWhere(tenantId, branchId, filters, rule);
    const base = registerBaseWhere(tenantId, branchId, filters, rule);
    const branch = { tenantId, branchId, ...NOT_CANCELLED };
    const count = (w: Prisma.PrescriptionWhereInput) => this.prisma.prescription.count({ where: w });
    const shown = (status: Exclude<RegisterStatus, "cancelled">) =>
      count({ AND: [base, NOT_CANCELLED, statusWhere(status, tenantId, branchId, rule)] });

    const [items, total] = await Promise.all([
      this.registerRows(where, rule, filters, registerRowSelect(tenantId, branchId), {
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      count(where),
    ]);
    // #365: the not-checked count and the prescriber picker, for the whole branch register
    // whatever the filters, so the options don't vanish once one is chosen.
    const [notCheckedCount, prescribers] = await Promise.all([
      count({ ...branch, checkedBy: null }),
      this.prisma.prescription.groupBy({
        by: ["doctorName"],
        where: branch,
        _count: { _all: true },
        orderBy: { doctorName: "asc" },
        take: 200,
      }),
    ]);
    const runsOut = endsBetween(rule, today, addDays(today, RUNS_OUT_SOON_DAYS));
    const [all, valid, runsOutCount, soonestWritten, soonestByRule] = await Promise.all([
      count(branch),
      count({ ...branch, ...endsFrom(rule) }),
      count({ ...branch, ...runsOut }),
      this.prisma.prescription.findFirst({
        where: { AND: [{ ...branch, validUntil: { not: null } }, runsOut] },
        select: { validUntil: true },
        orderBy: { validUntil: "asc" },
      }),
      rule.months === 0
        ? null
        : this.prisma.prescription.findFirst({
            where: { AND: [{ ...branch, validUntil: null }, runsOut] },
            select: { issuedOn: true },
            orderBy: { issuedOn: "asc" },
          }),
    ]);
    const soonest = [
      soonestWritten?.validUntil ?? null,
      soonestByRule ? endByRule(soonestByRule.issuedOn, rule.months) : null,
    ]
      .filter((day): day is Date => day !== null)
      .sort((a, b) => a.getTime() - b.getTime())[0];
    const [everything, cancelled, notChecked, notDispensed, runningOut, stillValid, expired] = await Promise.all([
      count({ AND: [base, NOT_CANCELLED] }),
      count({ AND: [base, { cancelledAt: { not: null } }] }),
      shown("not_checked"),
      shown("not_dispensed"),
      shown("runs_out"),
      shown("valid"),
      shown("expired"),
    ]);

    return {
      notCheckedCount,
      prescribers: prescribers.map((p) => ({ name: p.doctorName, count: p._count._all })),
      /** The whole branch register, whatever the filters: the page's header line. */
      summary: {
        total: all,
        valid,
        notChecked: notCheckedCount,
        runsOut: {
          count: runsOutCount,
          soonest: soonest?.toISOString().slice(0, 10) ?? null,
        },
      },
      /** Months a prescription lasts when the doctor wrote no end date; 0 = it never ends. */
      validityMonths: rule.months,
      /** What each quick filter holds under the same search and filters. */
      views: {
        all: everything,
        not_checked: notChecked,
        not_dispensed: notDispensed,
        runs_out: runningOut,
        valid: stillValid,
        expired,
        cancelled,
      },
      items: items.map(({ sales, ...row }) => ({
        ...presentPrescription(row, rule),
        dispensings: sales.map(toDispensing),
      })),
      total,
      page,
      pageSize,
    };
  }

  /**
   * One page of the register. By end date the order has to count the ends the rule gives too, which
   * no column holds, so that sort ranks every match first and then reads its page; everything else
   * sorts in the database.
   */
  async registerRows<S extends Prisma.PrescriptionSelect>(
    where: Prisma.PrescriptionWhereInput,
    rule: ValidityRule,
    filters: { sort?: string; dir?: string },
    select: S,
    { skip, take }: { skip: number; take: number },
  ): Promise<Prisma.PrescriptionGetPayload<{ select: S }>[]> {
    const byRule =
      filters.sort === "validUntil" &&
      rule.months > 0 &&
      (await this.prisma.prescription.count({ where: { AND: [where, { validUntil: null }] } })) > 0;
    if (!byRule) {
      return (await this.prisma.prescription.findMany({
        where,
        select,
        orderBy: registerOrder(filters.sort, filters.dir),
        skip,
        take,
      })) as unknown as Prisma.PrescriptionGetPayload<{ select: S }>[];
    }
    const matches = await this.prisma.prescription.findMany({
      where,
      select: { id: true, issuedOn: true, validUntil: true },
      orderBy: { id: "asc" },
    });
    const sign = filters.dir === "desc" ? -1 : 1;
    const end = (row: { issuedOn: Date; validUntil: Date | null }) =>
      (row.validUntil ?? endByRule(row.issuedOn, rule.months)!).getTime();
    const ids = matches
      .sort((a, b) => sign * (end(a) - end(b)))
      .slice(skip, skip + take)
      .map((row) => row.id);
    const rows = (await this.prisma.prescription.findMany({
      where: { id: { in: ids } },
      select: { ...select, id: true } as Prisma.PrescriptionSelect,
    })) as unknown as (Prisma.PrescriptionGetPayload<{ select: S }> & { id: string })[];
    return rows.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  }

  /** The pharmacy's rule for the counter's form: how long one lasts with no end date written. */
  async rules(tenantId: string) {
    const rule = await readValidityRule(this.prisma, tenantId);
    return { validityMonths: rule.months, today: rule.today.toISOString().slice(0, 10) };
  }

  async getOne(tenantId: string, branchId: string, id: string) {
    const rule = await readValidityRule(this.prisma, tenantId);
    const rx = await this.prisma.prescription.findFirst({
      where: { id, tenantId, branchId },
      select: PRESCRIPTION_SELECT,
    });
    if (!rx) throw new NotFoundException("Prescription not found");
    return presentPrescription(rx, rule);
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
    const { pharmacistApproval, ...dto } = input;
    return this.withWebCheck(tenantId, branchId, userId, pharmacistApproval, (tx, check) =>
      this.createInTransaction(tx, tenantId, branchId, userId, dto, undefined, check),
    );
  }

  /**
   * The browser's clinical check (#295), around one transaction: recording a prescription, or
   * checking one that no pharmacist has. Refused at a branch live on PharmaCeylon POS, where both
   * happen at a counter.
   */
  async withWebCheck<T>(
    tenantId: string,
    branchId: string,
    userId: string,
    pharmacistApproval: RecordPrescriptionDto["pharmacistApproval"],
    work: (tx: Prisma.TransactionClient, check: WebCheck) => Promise<T>,
  ): Promise<T> {
    const { approvals, registrations } = this.clinical();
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
      return work(tx, {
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
          "This branch uses PharmaCeylon POS: record and check prescriptions at a counter, where the pharmacist's registration is checked.",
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
    const rule = await readValidityRule(tx, tenantId);
    // The doctor's own date wins; with none, the pharmacy's rule decides now, so a later change of
    // the rule never moves the end of a prescription someone has already been told.
    const written = dto.validUntil ? toUtcDate(dto.validUntil) : null;
    const validUntil = written ?? endByRule(issuedOn, rule.months);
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
          validUntilByRule: written === null && validUntil !== null,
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
    return presentPrescription(created, rule);
  }
}
