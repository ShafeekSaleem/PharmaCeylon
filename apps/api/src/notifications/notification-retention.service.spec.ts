import {
  NotificationRetentionService,
  RETENTION_BATCH,
} from "./notification-retention.service";

describe("NotificationRetentionService (N1 #391, decision D5)", () => {
  it("deletes in batches until a batch comes back short", async () => {
    const prisma = {
      $executeRaw: jest
        .fn()
        .mockResolvedValueOnce(RETENTION_BATCH)
        .mockResolvedValueOnce(12),
    };
    const service = new NotificationRetentionService(prisma as never);

    await expect(service.sweep()).resolves.toBe(RETENTION_BATCH + 12);
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(2);
  });

  it("keeps unread notifications and live condition alerts out of the delete", async () => {
    const prisma = { $executeRaw: jest.fn().mockResolvedValue(0) };
    const service = new NotificationRetentionService(prisma as never);

    await service.sweep();

    const sql = (prisma.$executeRaw.mock.calls[0]?.[0] as TemplateStringsArray).join("?");
    expect(sql).toContain("resolved_at < now()");
    expect(sql).toContain("archived_at < now()");
    expect(sql).toMatch(/resolved_at IS NULL\s+AND source <> 'operational_scan'\s+AND read_at < now\(\)/);
    expect(sql).not.toMatch(/created_at/);
  });

  it("never throws when the database fails; the next sweep tries again", async () => {
    const prisma = { $executeRaw: jest.fn().mockRejectedValue(new Error("down")) };
    const service = new NotificationRetentionService(prisma as never);

    await expect(service.sweep()).resolves.toBe(0);
  });
});
