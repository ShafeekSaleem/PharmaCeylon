import { ForbiddenException } from "@nestjs/common";
import { PrescriptionsService } from "./prescriptions.service";

/** The pharmacy's rule: months a prescription with no end date lasts, 0 for never ending. */
const tenantWith = (prescriptionValidityMonths: number) => ({
  findUnique: jest.fn().mockResolvedValue({ timezone: "Asia/Colombo", settings: { prescriptionValidityMonths } }),
});

describe("PrescriptionsService.list", () => {
  let prisma: any;
  let service: PrescriptionsService;

  beforeEach(() => {
    jest.clearAllMocks();
    prisma = {
      prescription: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        groupBy: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
      },
      tenant: tenantWith(0),
    };
    service = new PrescriptionsService(prisma as never, { log: jest.fn() } as never);
  });

  /** What the list asked for: the filters, then "not cancelled", then the quick filter. */
  const whereOf = () => prisma.prescription.findMany.mock.calls[0][0].where.AND[0];
  const quickFilter = () => prisma.prescription.findMany.mock.calls[0][0].where.AND[2];

  it("filters to prescriptions not checked by a pharmacist, and to one prescriber (#365)", async () => {
    await service.list("t1", "b1", { checked: "no", prescriber: " Wijesinghe " });
    expect(whereOf().checkedBy).toBeNull();
    expect(whereOf().doctorName).toEqual({ equals: "Wijesinghe", mode: "insensitive" });
  });

  it("returns the branch's not-checked count and prescribers, tenant- and branch-scoped (#365)", async () => {
    prisma.prescription.count.mockResolvedValueOnce(12).mockResolvedValueOnce(5);
    prisma.prescription.groupBy.mockResolvedValue([{ doctorName: "Perera", _count: { _all: 4 } }]);
    const res = await service.list("t1", "b1", { checked: "yes" });
    expect(whereOf().checkedBy).toEqual({ not: null });
    expect(prisma.prescription.count.mock.calls[1][0].where).toEqual({
      tenantId: "t1",
      branchId: "b1",
      cancelledAt: null,
      checkedBy: null,
    });
    expect(prisma.prescription.groupBy.mock.calls[0][0].where).toEqual({ tenantId: "t1", branchId: "b1", cancelledAt: null });
    expect(res.notCheckedCount).toBe(5);
    expect(res.prescribers).toEqual([{ name: "Perera", count: 4 }]);
  });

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

  it("with the rule off, treats a prescription with no end date as still valid", async () => {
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

  it("puts the quick filter beside the search and the other filters, not in place of them", async () => {
    await service.list("t1", "b1", { status: "valid", validity: "no_end", prescriber: "Silva" });
    const base = whereOf();
    expect(base).toMatchObject({ tenantId: "t1", branchId: "b1", validUntil: null });
    expect(base.doctorName.equals).toBe("Silva");
    expect(quickFilter().OR).toContainEqual({ validUntil: null });
  });

  it("flags only prescriptions ending within two weeks as running out", async () => {
    await service.list("t1", "b1", { status: "runs_out" });
    const { gte, lte } = quickFilter().validUntil;
    expect((lte.getTime() - gte.getTime()) / 86_400_000).toBe(14);
  });

  it("ignores a quick filter it doesn't know rather than showing nothing", async () => {
    await service.list("t1", "b1", { status: "nonsense" });
    expect(whereOf()).toEqual({ tenantId: "t1", branchId: "b1" });
    expect(quickFilter()).toBeUndefined();
  });

  it("keeps cancelled prescriptions to their own quick filter", async () => {
    await service.list("t1", "b1", {});
    expect(prisma.prescription.findMany.mock.calls[0][0].where.AND[1]).toEqual({ cancelledAt: null });
    prisma.prescription.findMany.mockClear();
    await service.list("t1", "b1", { status: "cancelled" });
    expect(prisma.prescription.findMany.mock.calls[0][0].where.AND[1]).toEqual({ cancelledAt: { not: null } });
  });

  it("counts a prescription as dispensed only by a sale here that isn't voided", async () => {
    await service.list("t1", "b1", { dispensed: "no" });
    expect(whereOf().sales).toEqual({ none: { tenantId: "t1", branchId: "b1", status: { not: "voided" } } });
  });

  it("puts prescriptions with no end date last either way when sorting by it", async () => {
    await service.list("t1", "b1", { sort: "validUntil", dir: "desc" });
    expect(prisma.prescription.findMany.mock.calls[0][0].orderBy).toEqual([
      { validUntil: { sort: "desc", nulls: "last" } },
      { id: "asc" },
    ]);
  });

  it("orders by issue date, newest first", async () => {
    await service.list("t1", "b1", {});

    expect(prisma.prescription.findMany.mock.calls[0][0].orderBy).toEqual([
      { issuedOn: "desc" },
      { id: "asc" },
    ]);
  });
});

describe("PrescriptionsService.create (the browser route)", () => {
  const dto = { patientName: "Nimal Perera", doctorName: "Silva", issuedOn: "2026-11-02" };
  const rollout = (desktopPosRollout: "not_live" | "live", fallbackEndsAt: Date | null = null) => ({
    desktopPosRollout,
    desktopPosLiveAt: desktopPosRollout === "live" ? new Date("2026-10-01T00:00:00Z") : null,
    posFallbackStartedAt: fallbackEndsAt ? new Date() : null,
    posFallbackEndsAt: fallbackEndsAt,
  });
  const evidence = { registrationId: "reg-1", slmcNumber: "PH/1" };
  let tx: { branch: { findFirst: jest.Mock } };
  let approvals: { verifyApproverPin: jest.Mock; listApprovers: jest.Mock };
  let registrations: { assertQualified: jest.Mock };
  let service: PrescriptionsService;
  let core: jest.SpyInstance;

  beforeEach(() => {
    tx = { branch: { findFirst: jest.fn().mockResolvedValue(rollout("not_live")) } };
    const prisma = { branch: tx.branch, $transaction: jest.fn(async (run: (c: unknown) => unknown) => run(tx)) };
    approvals = {
      verifyApproverPin: jest.fn().mockResolvedValue({ approverUserId: "ph-1", approverName: "Dilini" }),
      listApprovers: jest.fn().mockResolvedValue([]),
    };
    registrations = { assertQualified: jest.fn().mockResolvedValue(evidence) };
    service = new PrescriptionsService(
      prisma as never,
      { log: jest.fn() } as never,
      approvals as never,
      registrations as never,
    );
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

  it("refuses a live branch before trying a co-signer's PIN, so no attempt is used up", async () => {
    tx.branch.findFirst.mockResolvedValue(rollout("live"));
    await expect(
      service.create("t1", "b1", "u1", { ...dto, pharmacistApproval: { approverUserId: "ph-1", pin: "0000" } }),
    ).rejects.toMatchObject({ response: { code: "PRESCRIPTION_AT_COUNTER" } });
    expect(approvals.verifyApproverPin).not.toHaveBeenCalled();
  });

  it("records before go-live and during a fallback, checked against the recorder's registration (#295)", async () => {
    await expect(service.create("t1", "b1", "u1", dto)).resolves.toEqual({ id: "rx-1" });
    tx.branch.findFirst.mockResolvedValue(rollout("live", new Date(Date.now() + 3_600_000)));
    await expect(service.create("t1", "b1", "u1", dto)).resolves.toEqual({ id: "rx-1" });
    expect(core).toHaveBeenCalledTimes(2);
    expect(registrations.assertQualified).toHaveBeenCalledWith(tx, { tenantId: "t1", branchId: "b1", userId: "u1" });
    expect(core).toHaveBeenCalledWith(tx, "t1", "b1", "u1", dto, undefined, {
      ...evidence,
      pharmacistUserId: "u1",
      via: "self",
    });
    expect(approvals.verifyApproverPin).not.toHaveBeenCalled();
  });

  it("refuses again once the fallback has ended", async () => {
    tx.branch.findFirst.mockResolvedValue(rollout("live", new Date(Date.now() - 1_000)));
    await expect(service.create("t1", "b1", "u1", dto)).rejects.toMatchObject({
      response: { code: "PRESCRIPTION_AT_COUNTER" },
    });
  });

  it("says the recorder needs a co-sign when they hold no registration", async () => {
    registrations.assertQualified.mockRejectedValue(
      new ForbiddenException({ code: "PHARMACIST_REQUIRED", message: "x" }),
    );
    await expect(service.create("t1", "b1", "u1", dto)).rejects.toMatchObject({
      response: { code: "RECORDER_NOT_QUALIFIED" },
    });
    expect(core).not.toHaveBeenCalled();
  });

  it("checks a co-signer's PIN for prescriptions.create, then their registration, never the recorder's", async () => {
    const pharmacistApproval = { approverUserId: "ph-1", pin: "1234" };
    await service.create("t1", "b1", "u1", { ...dto, pharmacistApproval });
    expect(approvals.verifyApproverPin).toHaveBeenCalledWith("t1", "b1", "ph-1", "1234", "u1", "prescriptions.create");
    expect(registrations.assertQualified).toHaveBeenCalledWith(tx, { tenantId: "t1", branchId: "b1", userId: "ph-1" });
    // The PIN never reaches the record or its audit.
    expect(core).toHaveBeenCalledWith(tx, "t1", "b1", "u1", dto, undefined, {
      ...evidence,
      pharmacistUserId: "ph-1",
      via: "co_sign",
    });
    registrations.assertQualified.mockRejectedValue(
      new ForbiddenException({ code: "PHARMACIST_REQUIRED", message: "x" }),
    );
    await expect(service.create("t1", "b1", "u1", { ...dto, pharmacistApproval })).rejects.toMatchObject({
      response: { code: "APPROVER_NOT_QUALIFIED", message: expect.stringContaining("Dilini") },
    });
  });

  it("offers as co-signers only people with prescriptions.create here", async () => {
    await service.cosigners("t1", "b1");
    expect(approvals.listApprovers).toHaveBeenCalledWith("t1", "b1", "prescriptions.create");
  });
});

describe("the dispensing register (W5 #67)", () => {
  const row = (sales: unknown[]) => ({
    id: "rx1", rxNumber: "RX-1", patientName: "A", doctorName: "Dr B", doctorRegNo: null, issuedOn: new Date("2026-11-01"),
    validUntil: null, validUntilByRule: false, revision: 1, cancelledAt: null, cancelReason: null, canceller: null,
    notes: null, customerId: null, createdAt: new Date("2026-11-01"), customer: null,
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
        groupBy: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
      },
      tenant: tenantWith(3),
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
      // No end date was written, so the pharmacy's three months count from the issue date.
      validUntil: new Date("2027-02-01"),
      validUntilSource: "rule",
      cancelled: null,
      dispensings: [
        { saleId: "s2", invoiceNo: "INV-2", status: "posted", dispensedAt: "2026-11-05T10:00:00.000Z",
          dispensedBy: { id: "p1", fullName: "Pharmacist P", slmcNumber: "SLMC-123" } },
        { saleId: "s1", invoiceNo: "INV-1", status: "refunded", dispensedBy: null },
      ],
    });
    expect(items[0]).not.toHaveProperty("sales");
  });
});
