import { PrescriptionsService } from "./prescriptions.service";

describe("PrescriptionsService.list", () => {
  let prisma: any;
  let service: PrescriptionsService;

  beforeEach(() => {
    jest.clearAllMocks();
    prisma = {
      prescription: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
    };
    service = new PrescriptionsService(prisma as never, { log: jest.fn() } as never);
  });

  const whereOf = () => prisma.prescription.findMany.mock.calls[0][0].where;

  it("scopes to the tenant and the active branch", async () => {
    await service.list("t1", "b1", {});

    expect(whereOf()).toMatchObject({ tenantId: "t1", branchId: "b1" });
  });

  it("pages from 1 and caps the page size", async () => {
    await service.list("t1", "b1", { page: 4, pageSize: 999 });

    const args = prisma.prescription.findMany.mock.calls[0][0];
    expect(args.take).toBe(100);
    expect(args.skip).toBe(300);
  });

  it("treats a prescription with no expiry as still valid", async () => {
    // The subtle case: `validUntil: null` means "never lapses", so filtering to
    // valid must include it rather than silently dropping it.
    await service.list("t1", "b1", { validity: "valid" });

    const or = whereOf().OR;
    expect(or).toContainEqual({ validUntil: null });
    expect(or).toHaveLength(2);
  });

  it("excludes never-expiring prescriptions from the expired list", async () => {
    await service.list("t1", "b1", { validity: "expired" });

    const where = whereOf();
    expect(where.validUntil).toHaveProperty("lt");
    expect(where.OR).toBeUndefined();
  });

  it("compares validity against midnight UTC, so today is not yet expired", async () => {
    await service.list("t1", "b1", { validity: "expired" });

    const cutoff: Date = whereOf().validUntil.lt;
    expect(cutoff.getUTCHours()).toBe(0);
    expect(cutoff.getUTCMinutes()).toBe(0);
    expect(cutoff.getUTCSeconds()).toBe(0);
  });

  it("applies no validity clause when unfiltered", async () => {
    await service.list("t1", "b1", {});

    const where = whereOf();
    expect(where.OR).toBeUndefined();
    expect(where.validUntil).toBeUndefined();
  });

  it("keeps the search terms out of the validity clause", async () => {
    // Search is nested under AND so it cannot collide with the validity OR —
    // a flat OR would widen "valid" back out to everything matching the term.
    await service.list("t1", "b1", { q: "amoxi", validity: "valid" });

    const where = whereOf();
    expect(where.OR).toHaveLength(2);
    expect(where.AND[0].OR).toHaveLength(3);
  });

  it("orders by issue date, newest first", async () => {
    await service.list("t1", "b1", {});

    expect(prisma.prescription.findMany.mock.calls[0][0].orderBy).toEqual({
      issuedOn: "desc",
    });
  });
});

describe("PrescriptionsService.create (the unsigned browser route)", () => {
  const dto = { patientName: "Nimal Perera", doctorName: "Silva", issuedOn: "2026-11-02" };
  const rollout = (desktopPosRollout: "not_live" | "live", fallbackEndsAt: Date | null = null) => ({
    desktopPosRollout,
    desktopPosLiveAt: desktopPosRollout === "live" ? new Date("2026-10-01T00:00:00Z") : null,
    posFallbackStartedAt: fallbackEndsAt ? new Date() : null,
    posFallbackEndsAt: fallbackEndsAt,
  });
  let tx: { branch: { findFirst: jest.Mock } };
  let service: PrescriptionsService;
  let core: jest.SpyInstance;

  beforeEach(() => {
    tx = { branch: { findFirst: jest.fn() } };
    const prisma = { $transaction: jest.fn(async (run: (c: unknown) => unknown) => run(tx)) };
    service = new PrescriptionsService(prisma as never, { log: jest.fn() } as never);
    core = jest.spyOn(service, "createInTransaction").mockResolvedValue({ id: "rx-1" } as never);
  });

  it("refuses at a branch live on PharmaCeylon POS: the counter checks the pharmacist's registration", async () => {
    tx.branch.findFirst.mockResolvedValue(rollout("live"));
    await expect(service.create("t1", "b1", "u1", dto)).rejects.toMatchObject({
      status: 403,
      response: { code: "PRESCRIPTION_AT_COUNTER" },
    });
    expect(tx.branch.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "b1", tenantId: "t1" } }),
    );
    expect(core).not.toHaveBeenCalled();
  });

  it("still records before go-live and during an owner's fallback to the web POS", async () => {
    tx.branch.findFirst.mockResolvedValue(rollout("not_live"));
    await expect(service.create("t1", "b1", "u1", dto)).resolves.toEqual({ id: "rx-1" });
    tx.branch.findFirst.mockResolvedValue(rollout("live", new Date(Date.now() + 3_600_000)));
    await expect(service.create("t1", "b1", "u1", dto)).resolves.toEqual({ id: "rx-1" });
    expect(core).toHaveBeenCalledTimes(2);
    expect(core).toHaveBeenCalledWith(tx, "t1", "b1", "u1", dto);
  });

  it("refuses again once the fallback has ended", async () => {
    tx.branch.findFirst.mockResolvedValue(rollout("live", new Date(Date.now() - 1_000)));
    await expect(service.create("t1", "b1", "u1", dto)).rejects.toMatchObject({
      response: { code: "PRESCRIPTION_AT_COUNTER" },
    });
  });
});

describe("the dispensing register (W5 #67)", () => {
  const row = (sales: unknown[]) => ({
    id: "rx1", rxNumber: "RX-1", patientName: "A", doctorName: "Dr B", doctorRegNo: null, issuedOn: new Date("2026-11-01"),
    validUntil: null, notes: null, customerId: null, createdAt: new Date("2026-11-01"), customer: null,
    creator: { id: "u1", fullName: "Cashier" }, checker: null, checkedRegistration: null,
    _count: { sales: sales.length }, sales,
  });

  it("lists each prescription's latest dispensings with who dispensed under which registration", async () => {
    const prisma = {
      prescription: {
        findMany: jest.fn().mockResolvedValue([row([
          { id: "s2", invoiceNo: "INV-2", status: "posted", soldAt: new Date("2026-11-05T10:00:00Z"),
            dispenser: { id: "p1", fullName: "Pharmacist P" }, dispenserRegistration: { slmcNumber: "SLMC-123" } },
          { id: "s1", invoiceNo: "INV-1", status: "refunded", soldAt: new Date("2026-11-02T10:00:00Z"),
            dispenser: null, dispenserRegistration: null },
        ])]),
        count: jest.fn().mockResolvedValue(1),
      },
    };
    const service = new PrescriptionsService(prisma as never, { log: jest.fn() } as never);
    const { items } = await service.list("t1", "b1", {});
    const select = prisma.prescription.findMany.mock.calls[0][0].select;
    const here = { tenantId: "t1", branchId: "b1", status: { not: "voided" } };
    expect(select.sales).toMatchObject({ where: here, orderBy: { soldAt: "desc" }, take: 5 });
    expect(select._count).toEqual({ select: { sales: { where: here } } });
    // Only these dispenser fields: never contact details.
    expect(select.sales.select.dispenser).toEqual({ select: { id: true, fullName: true } });
    expect(select.sales.select.dispenserRegistration).toEqual({ select: { slmcNumber: true } });
    expect(items[0]).toMatchObject({
      recordedBy: { id: "u1", fullName: "Cashier" },
      _count: { sales: 2 },
      dispensings: [
        { saleId: "s2", invoiceNo: "INV-2", status: "posted", dispensedAt: "2026-11-05T10:00:00.000Z",
          dispensedBy: { id: "p1", fullName: "Pharmacist P", slmcNumber: "SLMC-123" } },
        { saleId: "s1", invoiceNo: "INV-1", status: "refunded", dispensedBy: null },
      ],
    });
    expect(items[0]).not.toHaveProperty("sales");
  });
});
