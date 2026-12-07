import { AuditEventsController } from "./audit-events.controller";
import { CRITICAL_AUDIT_EVENT_NAMES } from "./audit-taxonomy";
import { PrismaService } from "../prisma/prisma.service";
import { RequestUser } from "../security/interfaces/authenticated-request.interface";

describe("AuditEventsController", () => {
  let prisma: {
    auditEvent: { findMany: jest.Mock; count: jest.Mock };
    product: { findMany: jest.Mock };
    operationalTerminal: { findMany: jest.Mock };
    terminalEnrollment: { findMany: jest.Mock };
    tillShift: { findMany: jest.Mock };
    appUser: { findMany: jest.Mock };
  };
  let controller: AuditEventsController;

  const user = { tenantId: "tenant-1" } as RequestUser;

  beforeEach(() => {
    prisma = {
      auditEvent: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
      product: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      operationalTerminal: { findMany: jest.fn().mockResolvedValue([]) },
      terminalEnrollment: { findMany: jest.fn().mockResolvedValue([]) },
      tillShift: { findMany: jest.fn().mockResolvedValue([]) },
      appUser: { findMany: jest.fn().mockResolvedValue([]) },
    };
    controller = new AuditEventsController(prisma as unknown as PrismaService);
  });

  it("scopes by tenant and applies default paging", async () => {
    await controller.list(user);

    const where = prisma.auditEvent.findMany.mock.calls[0][0].where;
    expect(where).toEqual({ tenantId: "tenant-1" });
    expect(prisma.auditEvent.findMany.mock.calls[0][0]).toMatchObject({
      orderBy: { createdAt: "desc" },
      skip: 0,
      take: 25,
    });
  });

  it("caps take at 100", async () => {
    await controller.list(user, "9999");
    expect(prisma.auditEvent.findMany.mock.calls[0][0].take).toBe(100);
  });

  it("builds an OR of eventName prefixes for a module filter", async () => {
    await controller.list(user, undefined, undefined, undefined, undefined, undefined, "purchasing");

    const and = prisma.auditEvent.findMany.mock.calls[0][0].where.AND;
    expect(and).toEqual([
      {
        OR: [
          { eventName: { startsWith: "purchase_order." } },
          { eventName: { startsWith: "goods_receipt." } },
        ],
      },
    ]);
  });

  it("filters the Daily work module to assignment and priority events", async () => {
    await controller.list(user, undefined, undefined, undefined, undefined, undefined, "daily_work");

    const and = prisma.auditEvent.findMany.mock.calls[0][0].where.AND;
    expect(and).toEqual([{ OR: [{ eventName: { startsWith: "daily_work." } }] }]);
  });

  it("ignores an unknown module key", async () => {
    await controller.list(
      user,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      "not-a-real-module",
    );
    expect(prisma.auditEvent.findMany.mock.calls[0][0].where.AND).toBeUndefined();
  });

  it("filters to the critical event allowlist when severity=critical", async () => {
    await controller.list(
      user,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      "critical",
    );

    const and = prisma.auditEvent.findMany.mock.calls[0][0].where.AND;
    expect(and[0].eventName.in).toEqual(Array.from(CRITICAL_AUDIT_EVENT_NAMES));
  });

  it("searches eventName, entityName, and actor name/email for a free-text query", async () => {
    await controller.list(
      user,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      "nadeeka",
    );

    const and = prisma.auditEvent.findMany.mock.calls[0][0].where.AND;
    expect(and[0].OR).toHaveLength(4);
  });

  it("marks each returned row as critical or not using the shared allowlist", async () => {
    prisma.auditEvent.findMany.mockResolvedValue([
      { id: "1", eventName: "sale.voided" },
      { id: "2", eventName: "product.created" },
    ]);

    const result = await controller.list(user);

    const none = {
      terminal: null,
      enrollmentId: null,
      shift: null,
      commandId: null,
      requestedBy: null,
      approvedBy: null,
      executedBy: null,
    };
    expect(result.items).toEqual([
      { id: "1", eventName: "sale.voided", critical: true, entityLabel: null, provenance: none },
      { id: "2", eventName: "product.created", critical: false, entityLabel: null, provenance: none },
    ]);
    expect(result.total).toBe(0);
  });

  it("resolves a human-readable entityLabel via one batched lookup per entity type", async () => {
    prisma.auditEvent.findMany.mockResolvedValue([
      { id: "1", eventName: "product.updated", entityName: "product", entityId: "prod-1" },
      { id: "2", eventName: "product.created", entityName: "product", entityId: "prod-2" },
    ]);
    prisma.product.findMany.mockResolvedValue([
      { id: "prod-1", name: "Panadol 500mg" },
      { id: "prod-2", name: "Amoxicillin 250mg" },
    ]);

    const result = await controller.list(user);

    expect(prisma.product.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.product.findMany).toHaveBeenCalledWith({
      where: { tenantId: "tenant-1", id: { in: ["prod-1", "prod-2"] } },
      select: { id: true, name: true },
    });
    expect(result.items.map((i: { entityLabel: string | null }) => i.entityLabel)).toEqual([
      "Panadol 500mg",
      "Amoxicillin 250mg",
    ]);
  });

  describe("counter provenance (W10 #72)", () => {
    const T = "11111111-1111-4111-8111-111111111111";
    const S = "22222222-2222-4222-8222-222222222222";
    const U = "33333333-3333-4333-8333-333333333333";
    const C = "44444444-4444-4444-8444-444444444444";

    const listWith = (filters: { terminalId?: string; shiftId?: string; commandId?: string; personUserId?: string }) =>
      controller.list(
        user,
        undefined, undefined, undefined, undefined, undefined, undefined,
        undefined, undefined, undefined, undefined, undefined, undefined,
        filters.terminalId, filters.shiftId, filters.commandId, filters.personUserId,
      );

    it("filters by counter, shift, command and person", async () => {
      await listWith({ terminalId: T, shiftId: S, commandId: C, personUserId: U });

      const and = prisma.auditEvent.findMany.mock.calls[0][0].where.AND;
      expect(and).toHaveLength(4);
      expect(JSON.stringify(and)).toContain(T);
      expect(JSON.stringify(and)).toContain(S);
      expect(JSON.stringify(and)).toContain(C);
      expect(and[3].OR).toContainEqual({ actorUserId: U });
    });

    it("names the counter, shift and people on each row", async () => {
      prisma.auditEvent.findMany.mockResolvedValue([
        {
          id: "1",
          eventName: "till_shift.closed",
          entityName: "till_shift",
          entityId: S,
          payload: { terminalId: T, closedByUserId: U, commandId: C, closeKind: "assisted" },
        },
      ]);
      prisma.operationalTerminal.findMany.mockResolvedValue([{ id: T, label: "Front PC" }]);
      prisma.tillShift.findMany.mockResolvedValue([{ id: S, shiftNumber: "S-0412" }]);
      prisma.appUser.findMany.mockResolvedValue([{ id: U, fullName: "Asha Perera" }]);

      const result = await controller.list(user);

      expect(result.items[0]!.provenance).toEqual({
        terminal: { id: T, label: "Front PC" },
        enrollmentId: null,
        shift: { id: S, number: "S-0412" },
        commandId: C,
        requestedBy: null,
        approvedBy: null,
        executedBy: { id: U, name: "Asha Perera" },
      });
      expect(prisma.tillShift.findMany).toHaveBeenCalledWith({
        where: { tenantId: "tenant-1", id: { in: [S] } },
        select: { id: true, shiftNumber: true },
      });
    });
  });
});
