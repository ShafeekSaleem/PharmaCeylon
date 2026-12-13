import { ConflictException } from "@nestjs/common";
import { SetupReadinessService } from "./setup-readiness.service";

describe("SetupReadinessService", () => {
  let setupBranch: unknown;
  const tenantId = "00000000-0000-4000-8000-000000000001";
  const branchId = "00000000-0000-4000-8000-000000000002";

  function setup(overrides: Record<string, unknown> = {}) {
    const branch = {
      id: branchId,
      code: "MAIN-01",
      name: "Matale Main",
      addressLine1: "1 Main Street",
      timezone: "Asia/Colombo",
      setupRequired: true,
      setupMode: "migrating",
      setupCompletedAt: null,
      salesSettingsReviewedAt: null,
      openingStockConfirmedAt: null,
      checkoutPreparedAt: null,
      tenant: {
        id: tenantId,
        displayName: "Royal Pharmacy",
        legalName: "Royal Pharmacy",
        currency: "LKR",
        timezone: "Asia/Colombo",
        logoUrl: null,
      },
      ...overrides,
    };
    setupBranch = branch;
    const prisma = {
      branch: {
        findFirst: jest.fn().mockResolvedValue(branch),
        findFirstOrThrow: jest
          .fn()
          .mockResolvedValue({ setupCompletedAt: new Date() }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      product: { count: jest.fn().mockResolvedValue(1) },
      stockLedger: {
        groupBy: jest
          .fn()
          .mockResolvedValue([{ batchId: "batch-1", _sum: { qtyDelta: 12 } }]),
      },
      userBranchRole: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ userId: "owner-1" }, { userId: "staff-1" }]),
      },
      tenantSettings: {
        findUnique: jest.fn().mockResolvedValue({
          posDefaultPaymentMethod: "cash",
          posAutoPrintReceipt: true,
          receiptHeaderText: "Royal Pharmacy",
          receiptPaperSize: "80mm",
        }),
      },
      batch: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: "batch-1", needsExpiryReview: false }]),
      },
      terminalEnrollment: { count: jest.fn().mockResolvedValue(0) },
      terminalCounter: { count: jest.fn().mockResolvedValue(0) },
      terminalStaffPreparation: { findMany: jest.fn().mockResolvedValue([]) },
      terminalTestReceipt: { count: jest.fn().mockResolvedValue(0) },
      appUser: { findMany: jest.fn().mockResolvedValue([]) },
      offlineTerminalNomination: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    };
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    // Catalog coverage sits in the optional block and never gates readiness — stubbed so
    // these tests stay about the journey's required tasks.
    const organize = {
      coverage: jest
        .fn()
        .mockResolvedValue({
          ranged: 0,
          categorized: 0,
          unplaced: 0,
          percent: 100,
        }),
    };
    return {
      service: new SetupReadinessService(
        prisma as never,
        audit as never,
        organize as never,
      ),
      prisma,
      audit,
    };
  }

  it("derives product and opening-stock completion from operational records", async () => {
    const { service, prisma } = setup({
      salesSettingsReviewedAt: new Date(),
      openingStockConfirmedAt: new Date(),
      checkoutPreparedAt: new Date(),
    });
    prisma.terminalEnrollment.count.mockResolvedValue(1);

    const result = await service.get(tenantId, branchId);

    expect(result.readyForSales).toBe(true);
    expect(result.completedCount).toBe(5);
    expect(result.optional.teamInvited).toBe(true);
    expect(
      result.tasks.find((task) => task.key === "opening_inventory")?.complete,
    ).toBe(true);
  });

  it("does not treat products as opening inventory when net stock is zero", async () => {
    const { service, prisma } = setup();
    prisma.stockLedger.groupBy.mockResolvedValue([
      { batchId: "batch-1", _sum: { qtyDelta: 0 } },
    ]);

    const result = await service.get(tenantId, branchId);

    expect(result.tasks.find((task) => task.key === "products")?.complete).toBe(
      true,
    );
    expect(
      result.tasks.find((task) => task.key === "opening_inventory")?.complete,
    ).toBe(false);
  });

  it("asks every branch to enroll a counter, with no web checkout step (OB1 A2)", async () => {
    const { service, prisma } = setup({
      desktopPosRollout: "not_live",
      plannedCounterCount: 2,
      salesSettingsReviewedAt: new Date(),
      openingStockConfirmedAt: new Date(),
      // Set by the old web checkout step; it no longer makes a branch ready.
      checkoutPreparedAt: new Date(),
    });
    prisma.terminalCounter.count.mockResolvedValue(3);

    const result = await service.get(tenantId, branchId);

    expect(result.tasks.map((task) => task.key)).not.toContain("checkout");
    const enroll = result.tasks.find((task) => task.key === "enroll_counter")!;
    expect(enroll.optional).toBeUndefined();
    expect(enroll.facts).toContainEqual({
      label: "Counters enrolled",
      value: "0 of 3",
      ok: false,
    });
    expect(result.readyForSales).toBe(false);
    expect(result.nextTask).toBe("enroll_counter");

    prisma.terminalEnrollment.count.mockResolvedValue(1);
    expect((await service.get(tenantId, branchId)).readyForSales).toBe(true);
  });

  it("adds tasks from sources, orders tasks by stage and reports stage progress (OB1 A3)", async () => {
    const { prisma } = setup({ salesSettingsReviewedAt: new Date() });
    const source = {
      tasks: jest.fn().mockResolvedValue([
        {
          key: "licence_pharmacist",
          title: "Add the pharmacy licence and pharmacist",
          description: "",
          complete: false,
          available: true,
          href: "/settings/branches",
          optional: true,
        },
      ]),
    };
    const service = new SetupReadinessService(
      prisma as never,
      { log: jest.fn() } as never,
      {
        coverage: jest.fn().mockResolvedValue({
          ranged: 0,
          categorized: 0,
          unplaced: 0,
          percent: 100,
        }),
      } as never,
      [source],
    );

    const result = await service.get(tenantId, branchId);

    expect(source.tasks).toHaveBeenCalledWith({ tenantId, branchId });
    expect(result.tasks.map((task) => task.key)).toEqual([
      "business_branch",
      "sales_settings",
      "licence_pharmacist",
      "products",
      "opening_inventory",
      "enroll_counter",
      "choose_offline_counter",
      "prepare_staff",
    ]);
    expect(
      result.tasks.find((task) => task.key === "licence_pharmacist"),
    ).toMatchObject({ stage: "pharmacy", gates: "go_live" });
    // An optional sourced task never gates selling.
    expect(result.totalCount).toBe(5);
    expect(result.stages?.map((stage) => [stage.key, stage.completed, stage.total])).toEqual([
      ["pharmacy", 2, 2],
      ["stock", 1, 2],
      ["counters", 0, 1],
      ["team", 0, 0],
      ["go_live", 0, 0],
    ]);
  });

  it("lists branches still in setup with their progress (OB1 B1)", async () => {
    const { service, prisma } = setup();
    Object.assign(prisma.branch, {
      findMany: jest.fn().mockResolvedValue([
        { id: branchId, name: "Matale Main", createdAt: new Date() },
      ]),
    });
    prisma.branch.findFirst
      .mockResolvedValueOnce({ id: "first-branch" })
      .mockImplementation(() => Promise.resolve(setupBranch));

    const result = await service.branches(tenantId);

    expect(
      (prisma.branch as unknown as { findMany: jest.Mock }).findMany,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId,
          setupRequired: true,
          setupCompletedAt: null,
        }),
      }),
    );
    expect(result).toEqual([
      expect.objectContaining({
        branchId,
        name: "Matale Main",
        isNew: true,
        readyForSales: false,
      }),
    ]);
  });

  it("refuses to confirm the retired web checkout step", async () => {
    const { service, prisma } = setup({ salesSettingsReviewedAt: new Date() });

    await expect(
      service.confirm(tenantId, branchId, "owner-1", "checkout"),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.branch.updateMany).not.toHaveBeenCalled();
  });

  it("blocks checkout until every required task is complete", async () => {
    const { service } = setup();

    await expect(
      service.assertCanSell(tenantId, branchId),
    ).rejects.toBeInstanceOf(ConflictException);
  });
  it.each([false, true])(
    "derives live desktop steps from enrollment and staff records, never web checkout (fallback=%s)",
    async (fallback) => {
      const { service, prisma } = setup({
        desktopPosRollout: "live",
        posFallbackEndsAt: fallback ? new Date(Date.now() + 600000) : null,
        plannedCounterCount: 8,
        salesSettingsReviewedAt: new Date(),
        openingStockConfirmedAt: new Date(),
        checkoutPreparedAt: new Date(),
      });
      let data = await service.get(tenantId, branchId);
      expect(data.readyForSales).toBe(false);
      expect(data.tasks.find((task) => task.key === "checkout")).toBeUndefined();
      expect(
        data.tasks.find((task) => task.key === "enroll_counter"),
      ).toMatchObject({
        complete: false,
        title: "Install PharmaCeylon POS and enroll your first counter",
        href: "/settings/counters",
      });
      expect(
        data.tasks.find((task) => task.key === "prepare_staff"),
      ).toMatchObject({ optional: true, complete: false });
      expect(
        data.tasks.find((task) => task.key === "choose_offline_counter"),
      ).toMatchObject({ optional: true, complete: false });
      await expect(service.assertCanSell(tenantId, branchId)).rejects.toBeInstanceOf(
        ConflictException,
      );

      prisma.terminalEnrollment.count.mockResolvedValue(1);
      data = await service.get(tenantId, branchId);
      expect(data.desktopSetup).toEqual({
        enrolledCounters: 1,
        staffPrepared: false,
        testReceipt: false,
        offlineCounterChosen: false,
      });
      expect(data.branch.plannedCounterCount).toBe(8);
      expect(
        data.tasks.find((task) => task.key === "enroll_counter"),
      ).toMatchObject({ complete: true });
      expect(
        data.tasks.find((task) => task.key === "prepare_staff"),
      ).toMatchObject({ complete: false, available: true, optional: true });
      expect(data.readyForSales).toBe(true);
      expect(data.completedCount).toBe(5);
      expect(data.totalCount).toBe(5);
      expect(data.percent).toBe(100);
      expect(data.nextTask).toBeNull();

      prisma.terminalStaffPreparation.findMany.mockResolvedValue([
        { staffUserId: "staff-1", pinVersion: 2 },
      ]);
      prisma.appUser.findMany.mockResolvedValue([
        { id: "staff-1", posPinVersion: 2 },
      ]);
      data = await service.get(tenantId, branchId);
      expect(data.desktopSetup?.staffPrepared).toBe(true);
      expect(
        data.tasks.find((task) => task.key === "prepare_staff"),
      ).toMatchObject({ complete: true, optional: true });
      expect(data.readyForSales).toBe(true);
      await expect(service.assertCanSell(tenantId, branchId)).resolves.toBeUndefined();
      expect(prisma.terminalEnrollment.count).toHaveBeenCalledWith({
        where: {
          tenantId,
          branchId,
          revokedAt: null,
          terminal: { retiredAt: null },
        },
      });
      await expect(
        service.confirm(tenantId, branchId, "owner-1", "checkout"),
      ).rejects.toThrow(/cannot be confirmed on the web/);
      expect(prisma.branch.updateMany).not.toHaveBeenCalled();
    },
  );

  it("optional prepare_staff and choose_offline_counter never block readyForSales", async () => {
    const { service, prisma } = setup({
      desktopPosRollout: "live",
      salesSettingsReviewedAt: new Date(),
      openingStockConfirmedAt: new Date(),
    });
    prisma.terminalEnrollment.count.mockResolvedValue(1);
    prisma.offlineTerminalNomination.findFirst.mockResolvedValue(null);

    const data = await service.get(tenantId, branchId);
    expect(
      data.tasks.find((task) => task.key === "prepare_staff"),
    ).toMatchObject({ complete: false, optional: true });
    expect(
      data.tasks.find((task) => task.key === "choose_offline_counter"),
    ).toMatchObject({ complete: false, optional: true });
    expect(data.readyForSales).toBe(true);
    expect(data.completedCount).toBe(5);
    expect(data.totalCount).toBe(5);
    expect(data.percent).toBe(100);
    expect(data.nextTask).toBeNull();
    expect(data.tasks).toHaveLength(7);
  });

  it("live readyForSales stays false with zero enrolled counters even when earlier steps are done", async () => {
    const { service, prisma } = setup({
      desktopPosRollout: "live",
      salesSettingsReviewedAt: new Date(),
      openingStockConfirmedAt: new Date(),
    });
    prisma.terminalEnrollment.count.mockResolvedValue(0);
    const data = await service.get(tenantId, branchId);
    expect(
      data.tasks.find((task) => task.key === "enroll_counter"),
    ).toMatchObject({ complete: false });
    expect(data.readyForSales).toBe(false);
    expect(data.completedCount).toBe(4);
    expect(data.totalCount).toBe(5);
    expect(data.percent).toBe(80);
    expect(data.nextTask).toBe("enroll_counter");
  });

  it("marks offline counter step complete when a nomination exists", async () => {
    const { service, prisma } = setup({
      desktopPosRollout: "live",
      salesSettingsReviewedAt: new Date(),
    });
    prisma.offlineTerminalNomination.findFirst.mockResolvedValue({
      id: "nomination-1",
      terminalId: "terminal-1",
      activatedAt: new Date(),
    });
    const data = await service.get(tenantId, branchId);
    expect(
      data.tasks.find((task) => task.key === "choose_offline_counter"),
    ).toMatchObject({ complete: true });
    expect(data.desktopSetup?.offlineCounterChosen).toBe(true);
  });
  it("only counts a nomination on a live enrollment of this tenant and branch", async () => {
    const { service, prisma } = setup({
      desktopPosRollout: "live",
      salesSettingsReviewedAt: new Date(),
    });
    await service.get(tenantId, branchId);
    expect(prisma.offlineTerminalNomination.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tenantId,
          branchId,
          enrollment: { revokedAt: null, terminal: { retiredAt: null } },
        },
      }),
    );
  });

  it("never names an optional step as the next task, and finishes without it", async () => {
    const { service, prisma } = setup({
      desktopPosRollout: "live",
      salesSettingsReviewedAt: new Date(),
      openingStockConfirmedAt: new Date(),
    });
    prisma.terminalEnrollment.count.mockResolvedValue(1);
    const data = await service.get(tenantId, branchId);
    expect(data.tasks.some((t) => t.optional && !t.complete)).toBe(true);
    expect(data.nextTask).toBeNull();
    expect(data.readyForSales).toBe(true);
  });

  it("does not count a counter plan as enrollment and directs live opening-stock work to staging", async () => {
    const { service, prisma } = setup({
      desktopPosRollout: "live",
      plannedCounterCount: 50,
    });
    prisma.stockLedger.groupBy.mockResolvedValue([]);
    const data = await service.get(tenantId, branchId);
    expect(data.desktopSetup?.enrolledCounters).toBe(0);
    expect(
      data.tasks.find((task) => task.key === "opening_inventory"),
    ).toMatchObject({ complete: false, href: "/products/import?mode=stage" });
  });

  it("persists explicit settings confirmation and writes an audit event", async () => {
    const { service, prisma, audit } = setup();

    await service.confirm(tenantId, branchId, "owner-1", "sales_settings");

    expect(prisma.branch.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { salesSettingsReviewedAt: expect.any(Date) },
      }),
    );
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        eventName: "onboarding.sales_settings_confirmed",
      }),
    );
  });

  it("finishes a ready journey, disables Get started, and records the handoff", async () => {
    const { service, prisma, audit } = setup();
    jest.spyOn(service, "get").mockResolvedValue({
      journeyEnabled: true,
      readyForSales: true,
      completedCount: 5,
      totalCount: 5,
      percent: 100,
      tenant: { id: tenantId, name: "Royal Pharmacy", hasLogo: false },
      branch: { id: branchId, name: "Main", code: "MAIN", setupMode: "fresh" },
      tasks: [],
      optional: {
        teamInvited: false,
        logoAdded: false,
        catalogOrganized: true,
        catalogCoverage: {
          ranged: 0,
          categorized: 0,
          unplaced: 0,
          percent: 100,
        },
      },
      nextTask: null,
    });

    const result = await service.complete(tenantId, branchId, "owner-1");

    expect(result).toEqual(
      expect.objectContaining({
        completed: true,
        nextPath: "/dashboard?setup=complete",
      }),
    );
    expect(prisma.branch.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: branchId,
          tenantId,
          setupRequired: true,
          setupCompletedAt: null,
        },
        data: { setupRequired: false, setupCompletedAt: expect.any(Date) },
      }),
    );
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        eventName: "onboarding.branch_setup_completed",
      }),
    );
  });

  it("does not finish while required checks remain incomplete", async () => {
    const { service, prisma } = setup();
    jest.spyOn(service, "get").mockResolvedValue({
      journeyEnabled: true,
      readyForSales: false,
      completedCount: 4,
      totalCount: 5,
      percent: 80,
      tenant: { id: tenantId, name: "Royal Pharmacy", hasLogo: false },
      branch: { id: branchId, name: "Main", code: "MAIN", setupMode: "fresh" },
      tasks: [
        {
          key: "checkout",
          title: "Prepare checkout",
          description: "",
          complete: false,
          available: true,
          href: "/pos",
        },
      ],
      optional: {
        teamInvited: false,
        logoAdded: false,
        catalogOrganized: true,
        catalogCoverage: {
          ranged: 0,
          categorized: 0,
          unplaced: 0,
          percent: 100,
        },
      },
      nextTask: "checkout",
    });

    await expect(
      service.complete(tenantId, branchId, "owner-1"),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.branch.updateMany).not.toHaveBeenCalled();
  });
});

/**
 * The wizard asks "how are you getting started" and stores the answer; before this it changed
 * nothing downstream, so both answers led to the identical five-step journey. These are the
 * two steps where the answer has to actually show up.
 */
describe("SetupReadinessService — setupMode routes the journey", () => {
  const tenantId = "00000000-0000-4000-8000-000000000001";
  const branchId = "00000000-0000-4000-8000-000000000002";

  function serviceFor(setupMode: string, referenceCount = 1) {
    const prisma = {
      branch: {
        findFirst: jest.fn().mockResolvedValue({
          id: branchId,
          code: "MAIN-01",
          name: "Matale Main",
          addressLine1: "1 Main Street",
          timezone: "Asia/Colombo",
          setupRequired: true,
          setupMode,
          setupCompletedAt: null,
          salesSettingsReviewedAt: null,
          openingStockConfirmedAt: null,
          checkoutPreparedAt: null,
          tenant: {
            id: tenantId,
            displayName: "Royal Pharmacy",
            legalName: "Royal Pharmacy",
            currency: "LKR",
            timezone: "Asia/Colombo",
            logoUrl: null,
          },
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      // Two counts now: ranged products, then whether a reference catalog exists.
      product: { count: jest.fn().mockResolvedValue(referenceCount) },
      stockLedger: { groupBy: jest.fn().mockResolvedValue([]) },
      userBranchRole: {
        findMany: jest.fn().mockResolvedValue([{ userId: "owner-1" }]),
      },
      tenantSettings: {
        findUnique: jest.fn().mockResolvedValue({
          posDefaultPaymentMethod: "cash",
          posAutoPrintReceipt: true,
          receiptHeaderText: "Royal Pharmacy",
          receiptPaperSize: "80mm",
        }),
      },
      batch: { findMany: jest.fn().mockResolvedValue([]) },
      terminalEnrollment: { count: jest.fn().mockResolvedValue(0) },
      terminalCounter: { count: jest.fn().mockResolvedValue(0) },
      terminalStaffPreparation: { findMany: jest.fn().mockResolvedValue([]) },
      terminalTestReceipt: { count: jest.fn().mockResolvedValue(0) },
      appUser: { findMany: jest.fn().mockResolvedValue([]) },
      offlineTerminalNomination: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    };
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    // Catalog coverage sits in the optional block and never gates readiness — stubbed so
    // these tests stay about the journey's required tasks.
    const organize = {
      coverage: jest
        .fn()
        .mockResolvedValue({
          ranged: 0,
          categorized: 0,
          unplaced: 0,
          percent: 100,
        }),
    };
    return {
      service: new SetupReadinessService(
        prisma as never,
        audit as never,
        organize as never,
      ),
      prisma,
    };
  }

  it("sends a migrating pharmacy to the importer", async () => {
    const { service } = serviceFor("migrating");

    const result = await service.get(tenantId, branchId);
    const products = result.tasks.find((t) => t.key === "products")!;

    expect(products.href).toBe("/products/import");
    expect(products.title).toMatch(/import/i);
  });

  it("sends a fresh pharmacy to the catalog to build a range", async () => {
    const { service } = serviceFor("fresh");

    const result = await service.get(tenantId, branchId);
    const products = result.tasks.find((t) => t.key === "products")!;

    expect(products.href).toBe("/products?scope=reference");
    expect(products.title).not.toMatch(/import/i);
  });

  it("asks a fresh pharmacy to load the register first when it has no catalog to search", async () => {
    // Otherwise "search the catalog and add what you stock" is a link to an empty page —
    // which is exactly what a brand-new workspace would have hit.
    const { service } = serviceFor("fresh", 0);

    const result = await service.get(tenantId, branchId);
    const products = result.tasks.find((t) => t.key === "products")!;

    expect(products.href).toBe("/products?import=nmra");
    expect(products.title).toMatch(/load/i);
  });

  it("keeps the same task keys either way, so completion tracking is unaffected", async () => {
    const migrating = await serviceFor("migrating").service.get(
      tenantId,
      branchId,
    );
    const fresh = await serviceFor("fresh").service.get(tenantId, branchId);

    expect(migrating.tasks.map((t) => t.key)).toEqual(
      fresh.tasks.map((t) => t.key),
    );
    expect(migrating.totalCount).toBe(fresh.totalCount);
  });

  it("counts only the pharmacy's own ranged products, not imported registry rows", async () => {
    const { service, prisma } = serviceFor("fresh");

    await service.get(tenantId, branchId);

    expect(prisma.product.count).toHaveBeenCalledWith({
      where: { tenantId, isActive: true, rangeStatus: "RANGED" },
    });
  });
});

/**
 * Posting stock and agreeing it is right are different events. An import puts thousands of
 * units on the books in one go — which is exactly the moment a figure most needs checking
 * against the shelf, not the moment to tick the step off automatically.
 */
describe("SetupReadinessService — opening stock is confirmed, not inferred", () => {
  const tenantId = "00000000-0000-4000-8000-000000000001";
  const branchId = "00000000-0000-4000-8000-000000000002";

  function serviceFor(openingStockConfirmedAt: Date | null) {
    const prisma = {
      branch: {
        findFirst: jest.fn().mockResolvedValue({
          id: branchId,
          code: "MAIN-01",
          name: "Matale Main",
          addressLine1: "1 Main Street",
          timezone: "Asia/Colombo",
          setupRequired: true,
          setupMode: "migrating",
          setupCompletedAt: null,
          salesSettingsReviewedAt: null,
          openingStockConfirmedAt,
          checkoutPreparedAt: null,
          tenant: {
            id: tenantId,
            displayName: "Royal Pharmacy",
            legalName: "Royal Pharmacy",
            currency: "LKR",
            timezone: "Asia/Colombo",
            logoUrl: null,
          },
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      product: { count: jest.fn().mockResolvedValue(4) },
      stockLedger: {
        groupBy: jest
          .fn()
          .mockResolvedValue([
            { batchId: "batch-1", _sum: { qtyDelta: 1412 } },
          ]),
      },
      userBranchRole: {
        findMany: jest.fn().mockResolvedValue([{ userId: "owner-1" }]),
      },
      tenantSettings: {
        findUnique: jest.fn().mockResolvedValue({
          posDefaultPaymentMethod: "cash",
          posAutoPrintReceipt: true,
          receiptHeaderText: "Royal Pharmacy",
          receiptPaperSize: "80mm",
        }),
      },
      batch: {
        findMany: jest.fn().mockResolvedValue([
          { id: "b1", needsExpiryReview: false },
          { id: "b2", needsExpiryReview: true },
        ]),
      },
      terminalEnrollment: { count: jest.fn().mockResolvedValue(0) },
      terminalCounter: { count: jest.fn().mockResolvedValue(0) },
      terminalStaffPreparation: { findMany: jest.fn().mockResolvedValue([]) },
      terminalTestReceipt: { count: jest.fn().mockResolvedValue(0) },
      appUser: { findMany: jest.fn().mockResolvedValue([]) },
      offlineTerminalNomination: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    };
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    // Catalog coverage sits in the optional block and never gates readiness — stubbed so
    // these tests stay about the journey's required tasks.
    const organize = {
      coverage: jest
        .fn()
        .mockResolvedValue({
          ranged: 0,
          categorized: 0,
          unplaced: 0,
          percent: 100,
        }),
    };
    return new SetupReadinessService(
      prisma as never,
      audit as never,
      organize as never,
    );
  }

  it("stays incomplete while stock is posted but unconfirmed", async () => {
    const result = await serviceFor(null).get(tenantId, branchId);
    const task = result.tasks.find((t) => t.key === "opening_inventory")!;

    expect(task.complete).toBe(false);
    expect(task.title).toMatch(/confirm/i);
  });

  it("shows the figures being confirmed, and flags batches with no expiry date", async () => {
    const result = await serviceFor(null).get(tenantId, branchId);
    const task = result.tasks.find((t) => t.key === "opening_inventory")!;

    expect(task.facts).toEqual([
      { label: "Batches on the shelf", value: "2", ok: true },
      { label: "Units counted", value: "1,412", ok: true },
      { label: "Missing an expiry date", value: "1", ok: false },
    ]);
  });

  it("completes once someone has confirmed it", async () => {
    const result = await serviceFor(new Date()).get(tenantId, branchId);
    expect(
      result.tasks.find((t) => t.key === "opening_inventory")!.complete,
    ).toBe(true);
  });
});
