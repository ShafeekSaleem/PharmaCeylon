import { randomUUID } from "node:crypto";
import { PaymentMethod, StockMovementType } from "@prisma/client";
import { AuditService } from "../../src/audit/audit.service";
import { CustomersService } from "../../src/customers/customers.service";
import { StockService } from "../../src/inventory/stock/stock.service";
import { TaxService } from "../../src/pricing/tax.service";
import { SalesService } from "../../src/sales/sales.service";
import { createPrisma, createTenant, daysFromToday, type TenantFixture } from "./fixtures";

/**
 * The Customers page's list: its chips, the Filter menu and its sorts read sales, credit and
 * prescriptions together, which a mocked client can't prove.
 */
const prisma = createPrisma();
const stock = new StockService();
const sales = new SalesService(
  prisma as never,
  new AuditService(prisma as never),
  new TaxService({ get: () => "0" } as never),
  {} as never,
  { assertCanSell: async () => undefined } as never,
  stock,
);
const customers = new CustomersService(prisma as never);

const DAY_MS = 86_400_000;
let fx: TenantFixture;
let batchId: string;
const ids: Record<string, string> = {};

async function buy(name: string, price: string, method: PaymentMethod, daysAgo: number) {
  await sales.checkout(fx.tenantId, fx.mainBranchId, fx.ownerId, [], {
    customerId: ids[name],
    items: [{ productId: fx.productId, batchId, qty: 1, unitPrice: price }],
    payments: [{ method, amount: price }],
  } as never, undefined);
  const made = await prisma.sale.findFirstOrThrow({
    where: { tenantId: fx.tenantId, customerId: ids[name] },
    orderBy: { createdAt: "desc" },
  });
  await prisma.sale.update({
    where: { id: made.id },
    data: { soldAt: new Date(Date.now() - daysAgo * DAY_MS) },
  });
}

const prescription = (name: string, validUntil: Date | null) =>
  prisma.prescription.create({
    data: {
      tenantId: fx.tenantId,
      branchId: fx.mainBranchId,
      customerId: ids[name],
      rxNumber: `RX-${name}-${validUntil?.toISOString().slice(0, 10) ?? "open"}`,
      patientName: name,
      doctorName: "A. Wijeratne",
      issuedOn: daysFromToday(-30),
      validUntil,
      createdBy: fx.ownerId,
    },
  });

const names = async (filters: Parameters<CustomersService["list"]>[1]) =>
  (await customers.list(fx.tenantId, filters)).items.map((c) => c.fullName);

beforeAll(async () => {
  fx = await createTenant(prisma, "customers-directory");
  const batch = await prisma.batch.create({
    data: {
      tenantId: fx.tenantId,
      branchId: fx.mainBranchId,
      productId: fx.productId,
      batchNo: "DIR-1",
      expiryDate: daysFromToday(365),
      costPrice: "10",
      sellingPrice: "100",
      supplierId: fx.supplierId,
    },
  });
  batchId = batch.id;
  await prisma.$transaction((tx) =>
    stock.receive(
      tx,
      { tenantId: fx.tenantId, branchId: fx.mainBranchId, userId: fx.ownerId, referenceType: "adjustment", referenceId: randomUUID() },
      [{ productId: fx.productId, batchId, qty: 50, movementType: StockMovementType.opening_stock }],
    ),
  );
  for (const fullName of ["Amaya", "Bimal", "Chaminda", "Dilani"]) {
    const row = await prisma.customer.create({
      data: { tenantId: fx.tenantId, fullName, creditAllowed: true, isActive: fullName !== "Dilani" },
    });
    ids[fullName] = row.id;
  }
  // Amaya owes old and new credit, Bimal owes new credit only, Chaminda paid cash long ago, Dilani never came.
  await buy("Amaya", "100", PaymentMethod.credit, 120);
  await buy("Amaya", "50", PaymentMethod.credit, 5);
  await buy("Bimal", "400", PaymentMethod.credit, 40);
  await buy("Chaminda", "900", PaymentMethod.cash, 200);
  await prescription("Amaya", daysFromToday(3));
  await prescription("Bimal", daysFromToday(60));
  await prescription("Chaminda", daysFromToday(-1));
  await prescription("Dilani", null);
  // Deactivated, so never a refill to plan for.
  await prescription("Dilani", daysFromToday(5));
});
afterAll(async () => prisma.$disconnect());

it("counts each chip, and the refills due for the whole pharmacy whatever is searched", async () => {
  const res = await customers.list(fx.tenantId, {});
  expect(res.views).toEqual({ all: 4, owes: 2, refill: 1, active: 3, inactive: 1 });
  expect(res.refillDue.count).toBe(1);
  const searched = await customers.list(fx.tenantId, { q: "bimal" });
  expect(searched.views).toEqual({ all: 1, owes: 1, refill: 0, active: 1, inactive: 0 });
  expect(searched.refillDue.count).toBe(1);
  expect(await names({ status: "refill" })).toEqual(["Amaya"]);
});

it("narrows by what they owe, their last visit and their prescriptions", async () => {
  expect(await names({ owes: "over90" })).toEqual(["Amaya"]);
  expect(await names({ owes: "none" })).toEqual(["Chaminda", "Dilani"]);
  expect(await names({ lastVisit: "30" })).toEqual(["Amaya"]);
  expect(await names({ lastVisit: "90" })).toEqual(["Amaya", "Bimal"]);
  expect(await names({ lastVisit: "over90" })).toEqual(["Chaminda"]);
  expect(await names({ lastVisit: "never" })).toEqual(["Dilani"]);
  expect(await names({ prescriptions: "active" })).toEqual(["Amaya", "Bimal", "Dilani"]);
  expect(await names({ prescriptions: "none" })).toEqual(["Chaminda"]);
  expect(await names({ status: "owes", lastVisit: "30" })).toEqual(["Amaya"]);
});

it("sorts every match, not just one page", async () => {
  expect(await names({ dir: "desc" })).toEqual(["Dilani", "Chaminda", "Bimal", "Amaya"]);
  expect(await names({ sort: "owes", dir: "desc" })).toEqual(["Bimal", "Amaya", "Chaminda", "Dilani"]);
  expect(await names({ sort: "bought", dir: "asc" })).toEqual(["Amaya", "Bimal", "Chaminda", "Dilani"]);
  expect(await names({ sort: "lastVisit", dir: "asc" })).toEqual(["Chaminda", "Bimal", "Amaya", "Dilani"]);
  expect(await names({ sort: "bought", dir: "desc", page: 2, pageSize: 2 })).toEqual(["Amaya", "Dilani"]);
});

it("splits one customer's debt by age on their profile", async () => {
  const { account } = await customers.getProfile(fx.tenantId, ids.Amaya);
  expect(account.owes).toBe("150.00");
  expect(account.unpaidByAge.d90_plus).toEqual({ amount: "100.00", sales: 1 });
  expect(account.unpaidByAge.d0_30).toEqual({ amount: "50.00", sales: 1 });
  expect(account.lastPayment).toBeNull();
});
