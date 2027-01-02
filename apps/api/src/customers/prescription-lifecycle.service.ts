import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { AuditService } from "../audit/audit.service";
import { PrismaService } from "../prisma/prisma.service";
import { AccessService } from "../security/access.service";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import type { CommandProvenance } from "../terminals/command-provenance";
import type {
  CancelPrescriptionDto,
  CheckPrescriptionDto,
  CorrectPrescriptionDto,
} from "./dto/prescription-lifecycle.dto";
import { findAccessiblePrescription } from "./prescription-access";
import { endByRule, readValidityRule, validityOf } from "./prescription-validity";
import { PrescriptionsService, toUtcDate } from "./prescriptions.service";

type Tx = Prisma.TransactionClient;

export const MANAGE_PRESCRIPTIONS = "prescriptions.manage";

/** One corrected field, as the Activity tab shows it. Dates are `YYYY-MM-DD`; null = empty. */
export type PrescriptionChange = {
  field: "patientName" | "doctorName" | "doctorRegNo" | "issuedOn" | "validUntil";
  from: string | null;
  to: string | null;
};
export type PrescriptionCheck = { fullName: string; slmcNumber: string };

/** What each event keeps. `clearedCheck` is the check a correction undid. */
export type PrescriptionEventDetails = {
  corrected: { changes: PrescriptionChange[]; clearedCheck: PrescriptionCheck | null };
  checked: PrescriptionCheck;
  cancelled: { reason: string };
  linked: { from: { id: string; fullName: string } | null; to: { id: string; fullName: string } | null };
};

const day = (date: Date | null) => date?.toISOString().slice(0, 10) ?? null;

const LOCKED_SELECT = {
  id: true,
  branchId: true,
  rxNumber: true,
  patientName: true,
  doctorName: true,
  doctorRegNo: true,
  issuedOn: true,
  validUntil: true,
  validUntilByRule: true,
  revision: true,
  cancelledAt: true,
  checkedBy: true,
  customer: { select: { id: true, fullName: true } },
  checker: { select: { fullName: true } },
  checkedRegistration: { select: { slmcNumber: true } },
  sales: { where: { status: { not: "voided" } }, select: { invoiceNo: true }, take: 1 },
} satisfies Prisma.PrescriptionSelect;

const refuse = (code: string, message: string) => new ConflictException({ code, message });

/**
 * What may happen to a prescription after it is recorded. Nothing is ever deleted:
 *
 * - **Correct** the patient, doctor or dates, only until the first sale on it: after that the
 *   record is what was dispensed against. A pharmacist's check covers the details they saw, so a
 *   correction clears it and the prescription needs checking again.
 * - **Cancel**, at any time and with a reason. Checkout refuses it from then on; sales already
 *   made keep their link.
 * - **Link to a customer**, which changes nothing the pharmacist checked. Once something was sold
 *   on it, the customer it has stays.
 * - **Check**, at a counter, by a registered pharmacist's own PIN (the signed command); the
 *   browser route does the same only before a branch goes live.
 *
 * Each takes the prescription's row lock first. A checkout takes the same row's share lock before
 * it sells on it, so the two can't both win.
 */
@Injectable()
export class PrescriptionLifecycleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: AccessService,
    private readonly prescriptions: PrescriptionsService,
  ) {}

  async correct(user: RequestUser, id: string, dto: CorrectPrescriptionDto) {
    const rx = await findAccessiblePrescription(this.prisma, this.access, user, id, MANAGE_PRESCRIPTIONS);
    const issuedOn = toUtcDate(dto.issuedOn);
    const written = dto.validUntil ? toUtcDate(dto.validUntil) : null;
    if (written && written < issuedOn) throw new BadRequestException("Valid-until cannot be before the issue date");
    await this.prisma.$transaction(async (tx) => {
      const now = await this.lock(tx, user.tenantId, rx.branchId, rx.id);
      this.assertOpen(now);
      if (now.sales[0])
        throw refuse(
          "PRESCRIPTION_DISPENSED",
          `It was already dispensed on ${now.sales[0].invoiceNo}, so its details can't change. Cancel it and record the right one.`,
        );
      this.assertRevision(now.revision, dto.revision);
      const rule = await readValidityRule(tx, user.tenantId);
      // With the same issue date and still no doctor's date, the end stays exactly as it was: the
      // rule may have changed since, and a corrected name mustn't move a date someone was told.
      const keepsEnd =
        written === null &&
        (now.validUntilByRule || now.validUntil === null) &&
        now.issuedOn.getTime() === issuedOn.getTime();
      const ending = validityOf(now, rule).validUntil;
      const validUntil = keepsEnd ? ending : (written ?? endByRule(issuedOn, rule.months));
      const next = {
        patientName: dto.patientName,
        doctorName: dto.doctorName,
        doctorRegNo: dto.doctorRegNo || null,
        issuedOn: day(issuedOn),
        validUntil: day(validUntil),
      };
      const before = {
        patientName: now.patientName,
        doctorName: now.doctorName,
        doctorRegNo: now.doctorRegNo,
        issuedOn: day(now.issuedOn),
        validUntil: day(ending),
      };
      const changes = (Object.keys(next) as PrescriptionChange["field"][])
        .filter((field) => next[field] !== before[field])
        .map((field) => ({ field, from: before[field], to: next[field] }));
      if (changes.length === 0) throw new BadRequestException("Nothing was changed.");
      const clearedCheck =
        now.checker && now.checkedRegistration
          ? { fullName: now.checker.fullName, slmcNumber: now.checkedRegistration.slmcNumber }
          : null;
      await tx.prescription.updateMany({
        where: { id: now.id, tenantId: user.tenantId },
        data: {
          patientName: next.patientName,
          doctorName: next.doctorName,
          doctorRegNo: next.doctorRegNo,
          issuedOn,
          ...(keepsEnd ? {} : { validUntil, validUntilByRule: written === null && validUntil !== null }),
          checkedBy: null,
          checkedRegistrationId: null,
          revision: { increment: 1 },
        },
      });
      await this.event(tx, user, now, "corrected", { changes, clearedCheck });
      // Which fields, never their values: those name the patient, and the event keeps them.
      await this.log(tx, user, now, "prescription.corrected", {
        fields: changes.map((change) => change.field),
        clearedCheck: clearedCheck !== null,
      });
    });
    return { id: rx.id };
  }

  async cancel(user: RequestUser, id: string, dto: CancelPrescriptionDto) {
    const rx = await findAccessiblePrescription(this.prisma, this.access, user, id, MANAGE_PRESCRIPTIONS);
    await this.prisma.$transaction(async (tx) => {
      const now = await this.lock(tx, user.tenantId, rx.branchId, rx.id);
      this.assertOpen(now);
      await tx.prescription.updateMany({
        where: { id: now.id, tenantId: user.tenantId },
        data: { cancelledAt: new Date(), cancelledBy: user.userId, cancelReason: dto.reason },
      });
      await this.event(tx, user, now, "cancelled", { reason: dto.reason });
      await this.log(tx, user, now, "prescription.cancelled", {});
    });
    return { id: rx.id };
  }

  async linkCustomer(user: RequestUser, id: string, customerId: string | null) {
    const rx = await findAccessiblePrescription(this.prisma, this.access, user, id, MANAGE_PRESCRIPTIONS);
    await this.prisma.$transaction(async (tx) => {
      const now = await this.lock(tx, user.tenantId, rx.branchId, rx.id);
      this.assertOpen(now);
      if ((now.customer?.id ?? null) === customerId) return;
      if (now.customer && now.sales[0])
        throw refuse(
          "PRESCRIPTION_DISPENSED",
          `It was dispensed on ${now.sales[0].invoiceNo} for ${now.customer.fullName}, so the customer stays.`,
        );
      const customer = customerId
        ? await tx.customer.findFirst({
            where: { id: customerId, tenantId: user.tenantId, isActive: true },
            select: { id: true, fullName: true },
          })
        : null;
      if (customerId && !customer) throw new BadRequestException("Customer not found");
      await tx.prescription.updateMany({
        where: { id: now.id, tenantId: user.tenantId },
        data: { customerId: customer?.id ?? null },
      });
      await this.event(tx, user, now, "linked", { from: now.customer, to: customer });
      await this.log(tx, user, now, "prescription.customer_linked", {
        customerId: customer?.id ?? null,
        previousCustomerId: now.customer?.id ?? null,
      });
    });
    return { id: rx.id };
  }

  /** The browser's check; refused at a live branch, where it happens at a counter. */
  async checkOnWeb(user: RequestUser, branchId: string, id: string, dto: CheckPrescriptionDto) {
    return this.prescriptions.withWebCheck(
      user.tenantId,
      branchId,
      user.userId,
      dto.pharmacistApproval,
      (tx, check) =>
        this.checkInTransaction(
          tx,
          user,
          branchId,
          { prescriptionId: id, revision: dto.revision },
          { pharmacistUserId: check.pharmacistUserId, registrationId: check.registrationId },
        ),
    );
  }

  /**
   * A registered pharmacist has compared it with the paper. Shared by the signed counter command,
   * whose clinical evidence says who they are, and the browser route. It can't be switched back;
   * only a correction clears it.
   */
  async checkInTransaction(
    tx: Tx,
    user: RequestUser,
    branchId: string,
    input: { prescriptionId: string; revision: number },
    pharmacist: { pharmacistUserId: string; registrationId: string },
    command?: CommandProvenance,
  ) {
    const now = await this.lock(tx, user.tenantId, branchId, input.prescriptionId);
    this.assertOpen(now);
    if (now.checkedBy)
      throw refuse("PRESCRIPTION_ALREADY_CHECKED", `${now.rxNumber} was already checked by ${now.checker?.fullName}.`);
    this.assertRevision(now.revision, input.revision);
    await tx.prescription.updateMany({
      where: { id: now.id, tenantId: user.tenantId },
      data: { checkedBy: pharmacist.pharmacistUserId, checkedRegistrationId: pharmacist.registrationId },
    });
    const registration = await tx.pharmacistRegistration.findFirstOrThrow({
      where: { id: pharmacist.registrationId, tenantId: user.tenantId },
      select: { slmcNumber: true, membership: { select: { user: { select: { fullName: true } } } } },
    });
    await this.event(tx, user, now, "checked", {
      fullName: registration.membership.user.fullName,
      slmcNumber: registration.slmcNumber,
    });
    await this.log(tx, user, now, "prescription.checked", {
      pharmacistUserId: pharmacist.pharmacistUserId,
      pharmacistRegistrationId: pharmacist.registrationId,
      ...(command ? { command } : {}),
    });
    return { prescriptionId: now.id, rxNumber: now.rxNumber };
  }

  private async lock(tx: Tx, tenantId: string, branchId: string, id: string) {
    await tx.$queryRaw`SELECT id FROM prescription
      WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid AND branch_id = ${branchId}::uuid FOR UPDATE`;
    const row = await tx.prescription.findFirst({ where: { id, tenantId, branchId }, select: LOCKED_SELECT });
    if (!row) throw new NotFoundException("Prescription not found");
    return row;
  }

  private assertOpen(row: { cancelledAt: Date | null; rxNumber: string }) {
    if (row.cancelledAt) throw refuse("PRESCRIPTION_CANCELLED", `${row.rxNumber} was cancelled.`);
  }

  private assertRevision(current: number, seen: number) {
    if (current !== seen)
      throw refuse("PRESCRIPTION_CHANGED", "Someone corrected this prescription while you had it open. Open it again.");
  }

  private async event<K extends keyof PrescriptionEventDetails>(
    tx: Tx,
    user: RequestUser,
    rx: { id: string; branchId: string },
    kind: K,
    details: PrescriptionEventDetails[K],
  ) {
    await tx.prescriptionEvent.create({
      data: {
        tenantId: user.tenantId,
        branchId: rx.branchId,
        prescriptionId: rx.id,
        kind,
        details: details as unknown as Prisma.InputJsonObject,
        createdBy: user.userId,
      },
    });
  }

  private async log(
    tx: Tx,
    user: RequestUser,
    rx: { id: string; branchId: string; rxNumber: string },
    eventName: string,
    payload: Record<string, unknown>,
  ) {
    await this.audit.log(
      {
        tenantId: user.tenantId,
        branchId: rx.branchId,
        actorUserId: user.userId,
        eventName,
        entityName: "prescription",
        entityId: rx.id,
        payload: { rxNumber: rx.rxNumber, ...payload } as Prisma.InputJsonObject,
      },
      tx,
    );
  }
}
