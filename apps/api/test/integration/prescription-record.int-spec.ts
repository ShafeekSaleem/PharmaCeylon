import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { AuditService } from "../../src/audit/audit.service";
import { PrescriptionRecordService } from "../../src/customers/prescription-record.service";
import { PrescriptionsService } from "../../src/customers/prescriptions.service";
import { businessToday } from "../../src/common/business-date.util";
import { StockService } from "../../src/inventory/stock/stock.service";
import type { RequestUser } from "../../src/security/interfaces/authenticated-request.interface";
import { createPrisma, createStockedBatch, createTenant, type TenantFixture } from "./fixtures";

/** The prescription register, one prescription's panel, its notes and the export, on PostgreSQL. */
const prisma: PrismaClient = createPrisma();
const audit = new AuditService(prisma as never);
const register = new PrescriptionsService(prisma as never, audit);
let grants = new Set<string>(["prescriptions.view", "sales.view"]);
/** Grants apply at the branches the person works at; anywhere else they hold nothing. */
let worksAt: string[] | "all" = "all";
const access = {
  resolve: async (_user: RequestUser, branchId: string) => ({
    has: (key: string) => (worksAt === "all" || worksAt.includes(branchId)) && grants.has(key),
  }),
};
const records = new PrescriptionRecordService(prisma as never, audit, access as never, register);
const stock = new StockService();

let fx: TenantFixture;
let otcProductId: string;
const ids: Record<string, string> = {};
/** The pharmacy's calendar, which the register counts days on. */
const day = (offset: number) => new Date(businessToday("Asia/Colombo").getTime() + offset * 86_400_000);
const user = (): RequestUser => ({
  userId: fx.ownerId,
  tenantId: fx.tenantId,
  email: "owner@it.test",
  fullName: "Owner",
  authMethod: "cookie",
  branchRoles: [],
});

async function prescription(
  key: string,
  data: { issued: number; until?: number; doctor?: string; patient?: string; branchId?: string },
) {
  const row = await prisma.prescription.create({
    data: {
      tenantId: fx.tenantId,
      branchId: data.branchId ?? fx.mainBranchId,
      rxNumber: `RX-${key}`,
      patientName: data.patient ?? `Patient ${key}`,
      doctorName: data.doctor ?? "Silva",
      issuedOn: day(data.issued),
      validUntil: data.until === undefined ? null : day(data.until),
      createdBy: fx.clerkId,
    },
  });
  ids[key] = row.id;
}

async function dispense(key: string, options: { branchId?: string; status?: "posted" | "voided"; otc?: boolean } = {}) {
  const line = async (productId: string, qty: number) => {
    const batchId = await createStockedBatch(prisma, stock, fx, { qty: 0 });
    await prisma.batch.update({ where: { id: batchId }, data: { productId } });
    return { tenantId: fx.tenantId, productId, batchId, qty, unitPrice: "10.00", lineTotal: "10.00" };
  };
  return prisma.sale.create({
    data: {
      tenantId: fx.tenantId,
      branchId: options.branchId ?? fx.mainBranchId,
      invoiceNo: `INV-${randomUUID().slice(0, 8)}`,
      subtotal: "30.00",
      grandTotal: "30.00",
      amountPaid: "30.00",
      soldBy: fx.clerkId,
      status: options.status ?? "posted",
      prescriptionId: ids[key],
      items: { create: [await line(fx.productId, 2), ...(options.otc ? [await line(otcProductId, 1)] : [])] },
    },
  });
}

const numbers = async (filters: Parameters<PrescriptionsService["list"]>[2]) =>
  (await register.list(fx.tenantId, fx.mainBranchId, filters)).items.map((row) => row.rxNumber);

beforeAll(async () => {
  fx = await createTenant(prisma, "rx-record");
  await prisma.product.update({ where: { id: fx.productId }, data: { requiresPrescription: true } });
  const product = await prisma.product.findUniqueOrThrow({ where: { id: fx.productId } });
  const otc = await prisma.product.create({
    data: { tenantId: fx.tenantId, sku: `OTC-${randomUUID().slice(0, 6)}`, name: "Hand cream", unit: product.unit },
  });
  otcProductId = otc.id;
  await prescription("LAPSED", { issued: -60, until: -1 });
  await prescription("TODAY", { issued: -10, until: 0 });
  await prescription("SOON", { issued: -20, until: 14, doctor: "Perera" });
  await prescription("LATER", { issued: -5, until: 15, patient: "=Formula" });
  // No end date written and four months old: the pharmacy's three-month rule has ended it.
  await prescription("OPEN", { issued: -120 });
  await prescription("ELSEWHERE", { issued: -1, branchId: fx.otherBranchId });
  await dispense("TODAY", { otc: true });
  await dispense("LATER", { status: "voided" });
  await dispense("OPEN", { branchId: fx.otherBranchId });
});
afterAll(async () => prisma.$disconnect());

describe("the register's quick filters", () => {
  it("keeps each to what it says, and counts exactly what it would show", async () => {
    const expected = {
      valid: ["RX-LATER", "RX-TODAY", "RX-SOON"],
      expired: ["RX-LAPSED", "RX-OPEN"],
      runs_out: ["RX-TODAY", "RX-SOON"],
      // A voided sale and a sale at another branch dispensed nothing here.
      not_dispensed: ["RX-LATER", "RX-SOON", "RX-LAPSED", "RX-OPEN"],
      not_checked: ["RX-LATER", "RX-TODAY", "RX-SOON", "RX-LAPSED", "RX-OPEN"],
    };
    const { views } = await register.list(fx.tenantId, fx.mainBranchId, {});
    expect(views.all).toBe(5);
    for (const [status, rows] of Object.entries(expected)) {
      expect(await numbers({ status })).toEqual(rows);
      expect(views[status as keyof typeof views]).toBe(rows.length);
    }
  });

  it("counts them under the other filters, while the header's line stays branch-wide", async () => {
    const res = await register.list(fx.tenantId, fx.mainBranchId, { prescriber: "perera", status: "expired" });
    expect(res.total).toBe(0);
    expect(res.views).toMatchObject({ all: 1, runs_out: 1, expired: 0 });
    expect(res.summary).toEqual({
      total: 5,
      valid: 3,
      notChecked: 5,
      runsOut: { count: 2, soonest: day(0).toISOString().slice(0, 10) },
    });
  });

  it("filters by when it was issued and sorts by the end date, the rule's included", async () => {
    expect(await numbers({ issued: "over90" })).toEqual(["RX-OPEN"]);
    expect(await numbers({ issued: "30", sort: "validUntil", dir: "desc" })).toEqual(["RX-LATER", "RX-SOON", "RX-TODAY"]);
    expect(await numbers({ sort: "validUntil", dir: "asc" })).toEqual([
      "RX-OPEN", "RX-LAPSED", "RX-TODAY", "RX-SOON", "RX-LATER",
    ]);
    expect(await numbers({ validity: "by_rule" })).toEqual(["RX-OPEN"]);
  });

  it("leaves one with no end date open when the pharmacy turns the rule off", async () => {
    await prisma.tenantSettings.create({ data: { tenantId: fx.tenantId, prescriptionValidityMonths: 0 } });
    try {
      expect(await numbers({ status: "expired" })).toEqual(["RX-LAPSED"]);
      expect(await numbers({ validity: "no_end" })).toEqual(["RX-OPEN"]);
      expect((await numbers({ sort: "validUntil", dir: "asc" })).at(-1)).toBe("RX-OPEN");
    } finally {
      await prisma.tenantSettings.delete({ where: { tenantId: fx.tenantId } });
    }
  });
});

describe("one prescription's panel", () => {
  it("lists what was sold on it and which items needed the prescription", async () => {
    const rx = await records.record(user(), ids.TODAY!);
    expect(rx._count.sales).toBe(1);
    expect(rx.dispensings[0]).toMatchObject({ status: "posted", grandTotal: "30.00" });
    const items = rx.dispensings[0]!.items.map((i) => [i.qty, i.needsPrescription]);
    expect(items).toEqual(expect.arrayContaining([[2, true], [1, false]]));
  });

  it("holds the sale's total back from someone who can't see sales", async () => {
    grants = new Set(["prescriptions.view"]);
    const rx = await records.record(user(), ids.TODAY!);
    grants = new Set(["prescriptions.view", "sales.view"]);
    expect(rx.dispensings[0]!.grandTotal).toBeNull();
  });

  it("opens from any branch the person works at, and is not found to someone who doesn't work there", async () => {
    const id = ids.ELSEWHERE!;
    expect((await records.record(user(), id)).branch.id).toBe(fx.otherBranchId);
    worksAt = [fx.mainBranchId];
    try {
      await expect(records.record(user(), id)).rejects.toMatchObject({ status: 404 });
      await expect(records.activity(user(), id)).rejects.toMatchObject({ status: 404 });
      await expect(records.addNote(user(), id, "x")).rejects.toMatchObject({ status: 404 });
    } finally {
      worksAt = "all";
    }
  });

  it("is never found from another tenant", async () => {
    await expect(records.record({ ...user(), tenantId: randomUUID() }, ids.TODAY!)).rejects.toMatchObject({ status: 404 });
  });
});

describe("its activity", () => {
  it("adds a note, audits it without its text, and lists everything newest first", async () => {
    const id = ids.LATER!;
    await records.addNote(user(), id, "  Called the doctor  ");
    const entries = await records.activity(user(), id);
    expect(entries.map((e) => e.kind).sort()).toEqual([
      "prescription.dispensed",
      "prescription.note",
      "prescription.recorded",
    ]);
    expect(entries[0]).toMatchObject({ kind: "prescription.note", body: "Called the doctor" });
    // The register doesn't count a voided sale, but it stays in the history.
    expect(entries.find((e) => e.kind === "prescription.dispensed")?.details.saleStatus).toBe("voided");
    const event = await prisma.auditEvent.findFirstOrThrow({
      where: { tenantId: fx.tenantId, eventName: "prescription.note_added", entityId: id },
    });
    expect(JSON.stringify(event.payload)).not.toContain("Called");
  });
});

describe("the export", () => {
  it("holds the filtered register, defuses formulas and audits who took it", async () => {
    const csv = await records.exportCsv(user(), fx.mainBranchId, { status: "valid" });
    const lines = csv.trim().split("\r\n");
    expect(lines).toHaveLength(4);
    expect(csv).toContain("'=Formula");
    expect(csv).not.toContain("RX-LAPSED");
    const event = await prisma.auditEvent.findFirstOrThrow({
      where: { tenantId: fx.tenantId, eventName: "prescriptions.exported" },
    });
    expect(event.payload).toMatchObject({ count: 3, filters: { status: "valid" } });
  });
});
