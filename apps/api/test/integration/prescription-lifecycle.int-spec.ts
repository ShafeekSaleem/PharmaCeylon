import { randomUUID } from "node:crypto";
import { PaymentMethod } from "@prisma/client";
import { AuditService } from "../../src/audit/audit.service";
import { businessToday } from "../../src/common/business-date.util";
import { CustomersService } from "../../src/customers/customers.service";
import { PrescriptionLifecycleService } from "../../src/customers/prescription-lifecycle.service";
import { PrescriptionRecordService } from "../../src/customers/prescription-record.service";
import { PrescriptionsService } from "../../src/customers/prescriptions.service";
import { StockService } from "../../src/inventory/stock/stock.service";
import { TaxService } from "../../src/pricing/tax.service";
import { SalesService } from "../../src/sales/sales.service";
import type { RequestUser } from "../../src/security/interfaces/authenticated-request.interface";
import { createPrisma, createStockedBatch, createTenant, type TenantFixture } from "./fixtures";

/** Correcting, cancelling and linking a prescription, and what checkout does about each. */
const prisma = createPrisma();
const audit = new AuditService(prisma as never);
const register = new PrescriptionsService(prisma as never, audit);
let grants = new Set<string>();
const access = { resolve: async () => ({ has: (key: string) => grants.has(key) }) };
const lifecycle = new PrescriptionLifecycleService(prisma as never, audit, access as never, register);
const records = new PrescriptionRecordService(prisma as never, audit, access as never, register);
const customers = new CustomersService(prisma as never);
const stock = new StockService();
const sales = new SalesService(
  prisma as never,
  audit,
  new TaxService({ get: () => "0" } as never),
  {} as never,
  { assertCanSell: async () => undefined } as never,
  stock,
);

let fx: TenantFixture;
let batchId: string;
let registrationId: string;
const day = (offset: number) => new Date(businessToday("Asia/Colombo").getTime() + offset * 86_400_000);
const key = (offset: number) => day(offset).toISOString().slice(0, 10);
const user = (): RequestUser => ({
  userId: fx.ownerId,
  tenantId: fx.tenantId,
  email: "owner@it.test",
  fullName: "Owner",
  authMethod: "cookie",
  branchRoles: [],
});

const prescribe = (data: Record<string, unknown> = {}) =>
  prisma.prescription.create({
    data: {
      tenantId: fx.tenantId,
      branchId: fx.mainBranchId,
      rxNumber: `RX-${randomUUID().slice(0, 8)}`,
      patientName: "Nimal Perera",
      doctorName: "Silva",
      issuedOn: day(-10),
      validUntil: day(20),
      createdBy: fx.clerkId,
      checkedBy: fx.ownerId,
      checkedRegistrationId: registrationId,
      ...data,
    } as never,
  });
const correction = (extra: Record<string, unknown> = {}) => ({
  revision: 1,
  patientName: "Nimal Perera",
  doctorName: "Silva",
  doctorRegNo: null,
  issuedOn: key(-10),
  validUntil: key(20),
  ...extra,
});
const sell = (prescriptionId: string, customerId?: string) =>
  sales.checkout(fx.tenantId, fx.mainBranchId, fx.ownerId, [], {
    prescriptionId,
    customerId,
    items: [{ productId: fx.productId, batchId, qty: 1, unitPrice: "10.00" }],
    payments: [{ method: PaymentMethod.cash, amount: "10.00" }],
  } as never, undefined);
const customer = (fullName: string) =>
  prisma.customer.create({
    data: { tenantId: fx.tenantId, fullName, phone: `07${Math.floor(1e8 + Math.random() * 9e8)}` },
  });

beforeAll(async () => {
  fx = await createTenant(prisma, "rx-lifecycle");
  batchId = await createStockedBatch(prisma, stock, fx, { qty: 100 });
  registrationId = (
    await prisma.pharmacistRegistration.create({
      data: {
        tenantId: fx.tenantId,
        userId: fx.ownerId,
        slmcNumber: "PH-1",
        expiresOn: day(300),
        recordedByUserId: fx.ownerId,
      },
    })
  ).id;
});
beforeEach(() => {
  grants = new Set(["prescriptions.view", "prescriptions.manage"]);
});
afterAll(async () => prisma.$disconnect());

describe("correcting", () => {
  it("keeps the old and new values, clears the check and says what the audit log may", async () => {
    const rx = await prescribe();
    await lifecycle.correct(user(), rx.id, correction({ patientName: "Nimal Pereira", validUntil: null }));
    const record = await records.record(user(), rx.id);
    expect(record).toMatchObject({
      patientName: "Nimal Pereira",
      checkedBy: null,
      revision: 2,
      // No end date now, so the pharmacy's rule gives it one.
      validUntilSource: "rule",
      expired: false,
      canManage: true,
    });
    const [corrected, recorded] = await records.activity(user(), rx.id);
    expect(corrected).toMatchObject({
      kind: "prescription.corrected",
      details: {
        changes: [
          { field: "patientName", from: "Nimal Perera", to: "Nimal Pereira" },
          { field: "validUntil", from: key(20), to: record.validUntil!.toISOString().slice(0, 10) },
        ],
        clearedCheck: { slmcNumber: "PH-1" },
      },
    });
    // The pharmacist who checked it when it was recorded stays on that line.
    expect(recorded).toMatchObject({ kind: "prescription.recorded", details: { checkedBy: { slmcNumber: "PH-1" } } });
    const event = await prisma.auditEvent.findFirstOrThrow({
      where: { tenantId: fx.tenantId, eventName: "prescription.corrected", entityId: rx.id },
    });
    expect(event.payload).toMatchObject({ fields: ["patientName", "validUntil"], clearedCheck: true });
    expect(JSON.stringify(event.payload)).not.toContain("Pereira");
  });

  it("never moves an end date the rule set when the rule has changed since, unless the issue date does", async () => {
    const rule = (prescriptionValidityMonths: number) =>
      prisma.tenantSettings.upsert({
        where: { tenantId: fx.tenantId },
        create: { tenantId: fx.tenantId, prescriptionValidityMonths },
        update: { prescriptionValidityMonths },
      });
    const end = async (id: string) => (await records.record(user(), id)).validUntil?.toISOString().slice(0, 10) ?? null;
    try {
      for (const months of [1, 0]) {
        const rx = await prescribe({ validUntil: day(80), validUntilByRule: true });
        await rule(months);
        await lifecycle.correct(user(), rx.id, correction({ patientName: "Nimal Pereira", validUntil: null }));
        expect(await end(rx.id)).toBe(key(80));
        const [corrected] = await records.activity(user(), rx.id);
        expect(corrected!.details.changes!.map((c) => c.field)).toEqual(["patientName"]);
        // A new issue date is counted by the rule as it is now.
        await lifecycle.correct(
          user(), rx.id, correction({ revision: 2, patientName: "Nimal Pereira", issuedOn: key(-9), validUntil: null }),
        );
        expect(await end(rx.id)).not.toBe(key(80));
      }
      // One from before the rule keeps its empty date, so it goes on following the setting.
      await rule(3);
      const legacy = await prescribe({ validUntil: null });
      await lifecycle.correct(user(), legacy.id, correction({ doctorName: "Fernando", validUntil: null }));
      expect((await prisma.prescription.findUniqueOrThrow({ where: { id: legacy.id } })).validUntil).toBeNull();
    } finally {
      await prisma.tenantSettings.delete({ where: { tenantId: fx.tenantId } });
    }
  });

  it("refuses details someone else just changed, no change at all, and an end before the issue date", async () => {
    const rx = await prescribe();
    await expect(lifecycle.correct(user(), rx.id, correction())).rejects.toMatchObject({ status: 400 });
    await expect(
      lifecycle.correct(user(), rx.id, correction({ validUntil: key(-11) })),
    ).rejects.toMatchObject({ status: 400 });
    await lifecycle.correct(user(), rx.id, correction({ doctorName: "Fernando" }));
    await expect(
      lifecycle.correct(user(), rx.id, correction({ doctorName: "Perera" })),
    ).rejects.toMatchObject({ response: { code: "PRESCRIPTION_CHANGED" } });
  });

  it("stops at the first sale, though not for one that was voided", async () => {
    const rx = await prescribe();
    const sale = (await sell(rx.id))!;
    await expect(
      lifecycle.correct(user(), rx.id, correction({ doctorName: "Fernando" })),
    ).rejects.toMatchObject({ response: { code: "PRESCRIPTION_DISPENSED", message: expect.stringContaining(sale.invoiceNo) } });
    await prisma.sale.updateMany({ where: { id: sale.id, tenantId: fx.tenantId }, data: { status: "voided" } });
    await lifecycle.correct(user(), rx.id, correction({ doctorName: "Fernando" }));
  });

  it("needs prescriptions.manage at the prescription's own branch", async () => {
    const rx = await prescribe();
    grants = new Set(["prescriptions.view"]);
    await expect(lifecycle.correct(user(), rx.id, correction({ doctorName: "X Y" }))).rejects.toMatchObject({ status: 404 });
    await expect(lifecycle.cancel(user(), rx.id, { reason: "wrong one" })).rejects.toMatchObject({ status: 404 });
    await expect(lifecycle.linkCustomer(user(), rx.id, null)).rejects.toMatchObject({ status: 404 });
    expect((await records.record(user(), rx.id)).canManage).toBe(false);
  });
});

describe("cancelling", () => {
  it("keeps it on record under Cancelled, hides it from the counter and refuses a sale on it", async () => {
    const rx = await prescribe();
    const sale = (await sell(rx.id))!;
    await lifecycle.cancel(user(), rx.id, { reason: "Doctor replaced it" });
    await expect(sell(rx.id)).rejects.toMatchObject({ response: { code: "PRESCRIPTION_CANCELLED" } });
    const find = (status?: string) => register.list(fx.tenantId, fx.mainBranchId, { q: rx.rxNumber, status });
    expect((await find()).total).toBe(0);
    const cancelled = await find("cancelled");
    expect(cancelled.views.cancelled).toBe(1);
    expect(cancelled.items[0]).toMatchObject({
      cancelled: { reason: "Doctor replaced it", by: { id: fx.ownerId } },
      // What was sold on it before keeps its link.
      dispensings: [{ saleId: sale.id }],
    });
    expect(await register.search(fx.tenantId, fx.mainBranchId, { q: rx.rxNumber })).toEqual([]);
    for (const again of [
      () => lifecycle.cancel(user(), rx.id, { reason: "again" }),
      () => lifecycle.correct(user(), rx.id, correction({ doctorName: "Fernando" })),
      () => lifecycle.linkCustomer(user(), rx.id, null),
    ])
      await expect(again()).rejects.toMatchObject({ response: { code: "PRESCRIPTION_CANCELLED" } });
  });

  it("never lets a sale and a correction both win", async () => {
    for (let round = 0; round < 8; round++) {
      const rx = await prescribe();
      const [sold, corrected] = await Promise.allSettled([
        sell(rx.id),
        lifecycle.correct(user(), rx.id, correction({ doctorName: "Fernando" })),
      ]);
      const row = await prisma.prescription.findFirstOrThrow({
        where: { id: rx.id, tenantId: fx.tenantId },
        include: { sales: true },
      });
      // Corrected first and then sold is fine; sold and then corrected never is.
      if (sold.status === "fulfilled" && corrected.status === "fulfilled")
        expect(row.sales[0]!.createdAt.getTime()).toBeGreaterThanOrEqual(row.updatedAt.getTime() - 50);
      else expect([sold.status, corrected.status]).toContain("fulfilled");
      if (corrected.status === "rejected") expect(row.doctorName).toBe("Silva");
    }
  });
});

describe("the end-date rule at checkout", () => {
  it("sells on the last day and refuses the day after, with no end date written too", async () => {
    await expect(sell((await prescribe({ validUntil: day(0) })).id)).resolves.toMatchObject({ status: "posted" });
    await expect(sell((await prescribe({ validUntil: day(-1) })).id)).rejects.toThrow("expired");
    await expect(sell((await prescribe({ validUntil: null, issuedOn: day(-30) })).id)).resolves.toMatchObject({ status: "posted" });
    await expect(sell((await prescribe({ validUntil: null, issuedOn: day(-95) })).id)).rejects.toThrow("expired");
  });
});

describe("linking to a customer", () => {
  it("links a walk-in's, shows both names in the activity and keeps the check", async () => {
    const rx = await prescribe();
    const [first, second] = [await customer("Priya Fernando"), await customer("Ruwan Silva")];
    await lifecycle.linkCustomer(user(), rx.id, first.id);
    await lifecycle.linkCustomer(user(), rx.id, second.id);
    const record = await records.record(user(), rx.id);
    expect(record).toMatchObject({ customer: { id: second.id }, revision: 1, checkedBy: { slmcNumber: "PH-1" } });
    expect((await records.activity(user(), rx.id))[0]).toMatchObject({
      kind: "prescription.linked",
      details: { from: { fullName: "Priya Fernando" }, to: { fullName: "Ruwan Silva" } },
    });
    // Once something was sold on it for them, it stays theirs.
    await sell(rx.id, second.id);
    await expect(lifecycle.linkCustomer(user(), rx.id, first.id)).rejects.toMatchObject({
      response: { code: "PRESCRIPTION_DISPENSED" },
    });
  });

  it("refuses another pharmacy's customer, and never counts a cancelled one as active", async () => {
    const other = await createTenant(prisma, "rx-other");
    const stranger = await prisma.customer.create({
      data: { tenantId: other.tenantId, fullName: "Stranger", phone: "0770000000" },
    });
    const rx = await prescribe();
    await expect(lifecycle.linkCustomer(user(), rx.id, stranger.id)).rejects.toMatchObject({ status: 400 });
    const mine = await customer("Kamala Dias");
    await prescribe({ customerId: mine.id, validUntil: null, issuedOn: day(-85) });
    const gone = await prescribe({ customerId: mine.id });
    await lifecycle.cancel(user(), gone.id, { reason: "duplicate" });
    const { items } = await customers.list(fx.tenantId, { q: "Kamala", status: "refill" });
    expect(items[0]).toMatchObject({ activePrescriptions: 1, nextPrescriptionEnd: expect.any(Date) });
    const profile = await customers.getProfile(fx.tenantId, mine.id);
    expect(profile.prescriptions.map((p) => Boolean(p.cancelled)).sort()).toEqual([false, true]);
  });
});
