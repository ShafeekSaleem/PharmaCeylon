import { AuditService } from "../audit/audit.service";
import { InventoryService } from "./inventory.service";

describe("confirm imported expiry", () => {
  function setup() {
    const prisma: any = {
      batch: {
        findFirst: jest
          .fn()
          .mockResolvedValue({
            productId: "p",
            expiryDate: new Date("2099-12-31"),
          }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      auditEvent: { create: jest.fn() },
      branch: { findFirst: jest.fn().mockResolvedValue({ desktopPosRollout: "not_live", desktopPosLiveAt: null,
        posFallbackStartedAt: null, posFallbackEndsAt: null }) },
    };
    prisma.$transaction = (fn: any) => fn(prisma);
    return {
      prisma,
      service: new InventoryService(
        prisma,
        new AuditService(prisma),
        {} as never,
        {} as never,
      ),
    };
  }
  it("saves the actual date and audit event scoped to the branch", async () => {
    const { service, prisma } = setup();
    await service.confirmBatchExpiry("t", "branch", "u", "b", "2025-02-28");
    expect(prisma.batch.updateMany).toHaveBeenCalledWith({
      where: {
        id: "b",
        tenantId: "t",
        branchId: "branch",
        needsExpiryReview: true,
      },
      data: { expiryDate: new Date("2025-02-28"), needsExpiryReview: false },
    });
    expect(prisma.auditEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ eventName: "batch.expiry_confirmed" }),
      }),
    );
  });
  it("rejects calendar rollover and inaccessible batches", async () => {
    const { service, prisma } = setup();
    await expect(
      service.confirmBatchExpiry("t", "branch", "u", "b", "2026-02-30"),
    ).rejects.toThrow(/actual expiry/);
    prisma.batch.findFirst.mockResolvedValue(null);
    await expect(
      service.confirmBatchExpiry("t", "branch", "u", "b", "2026-02-28"),
    ).rejects.toThrow(/not found/);
    expect(prisma.batch.updateMany).not.toHaveBeenCalled();
  });
  it("does not overwrite a batch another operator already reviewed", async () => {
    const { service, prisma } = setup();
    prisma.batch.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      service.confirmBatchExpiry("t", "branch", "u", "b", "2026-02-28"),
    ).rejects.toThrow(/already been reviewed/);
    expect(prisma.auditEvent.create).not.toHaveBeenCalled();
  });
  it("refuses the browser at a live branch, changing nothing (W5 #67)", async () => {
    const { service, prisma } = setup();
    prisma.branch.findFirst.mockResolvedValue({ desktopPosRollout: "live", desktopPosLiveAt: new Date(),
      posFallbackStartedAt: null, posFallbackEndsAt: null });
    await expect(service.confirmBatchExpiry("t", "branch", "u", "b", "2026-02-28"))
      .rejects.toMatchObject({ response: { code: "TERMINAL_REQUIRED" } });
    expect(prisma.batch.updateMany).not.toHaveBeenCalled();
    expect(prisma.branch.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "branch", tenantId: "t" } }));
  });
  it("a repeat with the same date is already applied, and writes no second audit", async () => {
    const { service, prisma } = setup();
    prisma.batch.updateMany.mockResolvedValue({ count: 0 });
    prisma.batch.findFirst
      .mockResolvedValueOnce({ productId: "p", expiryDate: new Date("2099-12-31") })
      .mockResolvedValueOnce({ expiryDate: new Date("2026-02-28T00:00:00.000Z"), needsExpiryReview: false });
    await expect(service.confirmBatchExpiryInTransaction(prisma, "t", "branch", "u", "b", "2026-02-28"))
      .resolves.toEqual({ applied: false, productId: "p" });
    expect(prisma.auditEvent.create).not.toHaveBeenCalled();
  });
});
