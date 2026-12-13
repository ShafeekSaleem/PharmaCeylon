import { DataImportService } from "./data-import.service";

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
  };
  const prisma = {
    customer: { findMany: jest.fn().mockResolvedValue(existing) },
    supplier: { findMany: jest.fn().mockResolvedValue([]) },
    $transaction: jest.fn((fn: (client: typeof tx) => unknown) => fn(tx)),
  };
  const audit = { log: jest.fn() };
  return {
    service: new DataImportService(prisma as never, audit as never),
    tx,
    created,
    audit,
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
    expect(result).toEqual({
      importId: "imp-1",
      created: 1,
      merged: 1,
      skipped: 1,
    });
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
});
