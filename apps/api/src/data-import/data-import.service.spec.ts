import {
  DataImportService,
  SUPPLIER_MONEY_REFUSAL,
} from "./data-import.service";

function csv(lines: string[]) {
  return {
    buffer: Buffer.from(lines.join("\n")),
    originalname: "customers.csv",
  };
}

function setup(
  existing: Array<{ id: string; fullName: string; phone: string | null }> = [],
) {
  const created: unknown[] = [];
  const tx = {
    customer: {
      create: jest.fn(async ({ data }: { data: unknown }) => {
        created.push(data);
        return { id: `new-${created.length}` };
      }),
      findFirst: jest.fn(async ({ where }: { where: { id?: string } }) =>
        where.id
          ? {
              id: where.id,
              phone: "071 333 4444",
              email: null,
              address: null,
              notes: null,
              creditLimit: null,
            }
          : null,
      ),
      update: jest.fn(),
    },
    dataImport: {
      create: jest.fn(async (_args: { data: unknown }) => ({
        id: "imp-1",
        fileName: "customers.csv",
      })),
    },
    supplier: {
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn(async ({ data }: { data: unknown }) => {
        created.push(data);
        return { id: `sup-${created.length}` };
      }),
    },
    supplierInvoice: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn(async (_args: { data: Record<string, unknown> }) => ({
        id: "inv-1",
      })),
    },
    customerOpeningBalance: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn(async (_args: { data: Record<string, unknown> }) => ({
        id: "ob-1",
      })),
    },
  };
  const prisma = {
    customer: { findMany: jest.fn().mockResolvedValue(existing) },
    supplier: { findMany: jest.fn().mockResolvedValue([]) },
    $transaction: jest.fn((fn: (client: typeof tx) => unknown) => fn(tx)),
  };
  const audit = { log: jest.fn() };
  const loyalty = { postOpeningPoints: jest.fn().mockResolvedValue(0) };
  return {
    service: new DataImportService(
      prisma as never,
      audit as never,
      loyalty as never,
    ),
    tx,
    created,
    audit,
    loyalty,
  };
}

describe("DataImportService", () => {
  const file = csv([
    "Name,Phone,Email,Credit limit",
    "Kamal Silva,077 345 6789,kamal@x.lk,10000",
    "Bad Phone,0771,,",
    "Nimal,+94713334444,,",
  ]);

  it("checks without saving", async () => {
    const { service, tx } = setup([
      { id: "c-1", fullName: "Nimal Perera", phone: "0713334444" },
    ]);
    const check = await service.check("customers", "t", file);
    expect([
      check.totalRows,
      check.ready,
      check.needFix,
      check.duplicates,
    ]).toEqual([3, 1, 1, 1]);
    expect(tx.customer.create).not.toHaveBeenCalled();
  });

  it("saves rows that pass, merges duplicates by default and records the import", async () => {
    const { service, tx, created, audit } = setup([
      { id: "c-1", fullName: "Nimal Perera", phone: "0713334444" },
    ]);
    const result = await service.save("customers", "t", "u", file);
    expect(result).toEqual(
      expect.objectContaining({
        importId: "imp-1",
        created: 1,
        merged: 1,
        skipped: 1,
        openingOwed: "0.00",
      }),
    );
    expect(created[0]).toEqual(
      expect.objectContaining({
        fullName: "Kamal Silva",
        phone: "077 345 6789",
        creditAllowed: true,
      }),
    );
    expect(tx.customer.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "c-1", tenantId: "t" } }),
    );
    expect(tx.dataImport.create.mock.calls[0][0].data).toEqual(
      expect.objectContaining({ kind: "customers", createdIds: ["new-1"] }),
    );
    expect(audit.log.mock.calls[0][0].eventName).toBe(
      "data_import.customers_saved",
    );
  });

  it("skips a duplicate when asked", async () => {
    const { service } = setup([
      { id: "c-1", fullName: "Nimal Perera", phone: "0713334444" },
    ]);
    const result = await service.save(
      "customers",
      "t",
      "u",
      file,
      undefined,
      JSON.stringify({ 4: "skip" }),
    );
    expect(result).toEqual(
      expect.objectContaining({ created: 1, merged: 0, skipped: 2 }),
    );
  });

  describe("opening balances", () => {
    const owing = csv([
      "Name,Phone,Credit limit,Owes,Owed since,Loyalty points",
      'Dr. R. Gunawardena,0712345678,10000,"12,400",30/11/2026,150',
      "N. Rajapaksha,0779998888,,,,-40",
      "S. Perera,0765554444,,800,,",
    ]);

    it("totals what the file carries and offers to raise a limit", async () => {
      const { service } = setup();
      const check = await service.check("customers", "t", owing);
      expect(check.openingOwed).toBe("13200.00");
      expect(check.openingOwedCustomers).toBe(2);
      expect(check.openingPoints).toBe(150);
      const issues = check.issues.map((i) => [i.row, i.kind, i.problem]);
      expect(issues).toEqual([
        [2, "limit", "Above the LKR 10,000 credit limit"],
        [3, "fix", "Points cannot be negative"],
      ]);
      expect(check.issues[0]?.raiseLimitTo).toBe("12400.00");
    });

    it("records one audited entry per customer and raises the limit unless told not to", async () => {
      const { service, tx, created, audit, loyalty } = setup();
      const result = await service.save(
        "customers",
        "t",
        "u",
        owing,
        undefined,
        undefined,
        undefined,
        "b-1",
        { mayRecordSupplierMoney: true },
      );
      expect(result).toEqual(
        expect.objectContaining({
          created: 2,
          skipped: 1,
          openingOwed: "13200.00",
          openingCustomers: 2,
          openingPointsWaiting: 150,
        }),
      );
      expect(String((created[0] as { creditLimit: unknown }).creditLimit)).toBe(
        "12400",
      );
      const first = tx.customerOpeningBalance.create.mock.calls[0]![0].data;
      expect(first).toEqual(
        expect.objectContaining({
          customerId: "new-1",
          branchId: "b-1",
          points: 150,
          importId: "imp-1",
          owedSince: new Date("2026-11-30T00:00:00.000Z"),
        }),
      );
      expect(String(first.amount)).toBe("12400");
      expect(loyalty.postOpeningPoints).toHaveBeenCalledTimes(1);
      expect(
        audit.log.mock.calls.map(
          (c: [{ eventName: string }]) => c[0].eventName,
        ),
      ).toEqual([
        "customer.opening_balance_recorded",
        "customer.opening_balance_recorded",
        "data_import.customers_saved",
      ]);

      const kept = setup();
      await kept.service.save(
        "customers",
        "t",
        "u",
        owing,
        undefined,
        undefined,
        JSON.stringify([2]),
      );
      expect(
        String((kept.created[0] as { creditLimit: unknown }).creditLimit),
      ).toBe("10000");
    });
  });

  describe("supplier opening amounts owed", () => {
    const owed = csv([
      "Supplier,Phone,We owe,Owed since",
      'Hemas Pharmaceuticals,0112345678,"48,250.50",01/12/2026',
      "City Health,0117778888,,",
      "Bad Supplier,,-5,",
    ]);

    it("totals what the pharmacy owes and refuses a negative amount", async () => {
      const { service } = setup();
      const check = await service.check("suppliers", "t", owed, undefined, {
        mayRecordSupplierMoney: true,
      });
      expect(check.openingOwed).toBe("48250.50");
      expect(check.openingOwedSuppliers).toBe(1);
      expect(check.issues.map((i) => [i.row, i.problem])).toEqual([
        [4, "An amount owed can't be negative"],
      ]);
    });

    it("records one audited opening invoice per supplier, linked to the import", async () => {
      const { service, tx, audit } = setup();
      const result = await service.save(
        "suppliers",
        "t",
        "u",
        owed,
        undefined,
        undefined,
        undefined,
        "b-1",
        { mayRecordSupplierMoney: true },
      );
      expect(result).toEqual(
        expect.objectContaining({
          created: 2,
          skipped: 1,
          openingOwed: "48250.50",
          openingSuppliers: 1,
        }),
      );
      expect(tx.supplierInvoice.create).toHaveBeenCalledTimes(1);
      const data = tx.supplierInvoice.create.mock.calls[0]![0].data;
      expect(data).toEqual(
        expect.objectContaining({
          tenantId: "t",
          supplierId: "sup-1",
          branchId: "b-1",
          source: "opening",
          invoiceNumber: "OPENING-BALANCE",
          importId: "imp-1",
          invoiceDate: new Date("2026-12-01T00:00:00.000Z"),
        }),
      );
      expect(String(data.totalAmount)).toBe("48250.5");
      expect(
        audit.log.mock.calls.map(
          (c: [{ eventName: string }]) => c[0].eventName,
        ),
      ).toEqual([
        "supplier.opening_balance_recorded",
        "data_import.suppliers_saved",
      ]);
    });

    it("needs the supplier-invoice permission to bring amounts owed across", async () => {
      const { service, tx } = setup();
      await expect(service.check("suppliers", "t", owed)).rejects.toThrow(
        SUPPLIER_MONEY_REFUSAL,
      );
      await expect(service.save("suppliers", "t", "u", owed)).rejects.toThrow(
        SUPPLIER_MONEY_REFUSAL,
      );
      expect(tx.supplierInvoice.create).not.toHaveBeenCalled();
      // Without an amounts-owed column the same person can still import suppliers.
      const plain = csv(["Supplier,Phone", "City Health,0117778888"]);
      await expect(service.check("suppliers", "t", plain)).resolves.toEqual(
        expect.objectContaining({ ready: 1 }),
      );
    });

    it("leaves a supplier's existing opening amount alone", async () => {
      const { service, tx } = setup();
      tx.supplierInvoice.findFirst.mockResolvedValue({ id: "old" } as never);
      const result = await service.save(
        "suppliers",
        "t",
        "u",
        owed,
        undefined,
        undefined,
        undefined,
        undefined,
        { mayRecordSupplierMoney: true },
      );
      expect(tx.supplierInvoice.create).not.toHaveBeenCalled();
      expect(result.openingAlreadySet).toBe(1);
      expect(result.openingSuppliers).toBe(0);
    });
  });
});
