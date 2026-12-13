import { OwnerRegistrationStatus, RoleName } from "@prisma/client";
import { WEEKDAYS } from "@pharmaceylon/shared";
import { WorkspaceProvisioningService } from "./workspace-provisioning.service";

describe("WorkspaceProvisioningService", () => {
  const registrationId = "00000000-0000-4000-8000-000000000001";
  const tenantId = "00000000-0000-4000-8000-000000000002";
  const branchId = "00000000-0000-4000-8000-000000000003";
  const userId = "00000000-0000-4000-8000-000000000004";

  const owner = {
    registrationId,
    email: "owner@example.com",
    firstName: "Asha",
    lastName: "Perera",
    phone: "+94 771234567",
    status: "verified" as const,
    completedTenantId: null,
    completedUserId: null,
    nextPath: "/onboarding/pharmacy" as const,
  };

  const draft = {
    currentStep: 4,
    businessName: "Royal Pharmacy",
    legalName: "Royal Pharmacy (Pvt) Ltd",
    country: "LK",
    currency: "LKR",
    timezone: "Asia/Colombo",
    businessEmail: "hello@royal.lk",
    businessPhoneCountryCode: "+94",
    businessPhone: "112345678",
    branchName: "Matale Main",
    branchCode: "MAT-01",
    addressLine1: "1 Main Street",
    city: "Matale",
    district: "Matale",
    branchTimezone: "Asia/Colombo",
    migrationMode: "migrating" as const,
    sellsDepartments: ["Personal Care", "Baby & Mother Care"],
    receiptDisplayName: "Royal Pharmacy",
    paymentMethods: ["cash", "card"],
    branchHours: {
      schemaVersion: 1,
      weekly: Object.fromEntries(
        WEEKDAYS.map((day) => [day, { mode: "open_24h" }]),
      ),
      exceptions: [],
      mandatory: null,
    },
    plannedCounterCount: 3,
  };

  it("creates the workspace, owner access and defaults in one transaction", async () => {
    const tx = {
      ownerRegistration: {
        findUnique: jest.fn().mockResolvedValue({
          id: registrationId,
          email: owner.email,
          firstName: owner.firstName,
          lastName: owner.lastName,
          phone: owner.phone,
          passwordHash: "password-hash",
          status: OwnerRegistrationStatus.verified,
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      appUser: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: userId }),
      },
      tenant: {
        create: jest.fn().mockResolvedValue({
          id: tenantId,
          displayName: draft.businessName,
        }),
      },
      branch: {
        create: jest
          .fn()
          .mockResolvedValue({ id: branchId, name: draft.branchName }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      tenantSettings: { create: jest.fn().mockResolvedValue({}) },
      permission: { upsert: jest.fn().mockResolvedValue({}) },
      role: {
        create: jest
          .fn()
          .mockImplementation(({ data }) =>
            Promise.resolve({ id: `role-${data.key}`, key: data.key }),
          ),
      },
      rolePermission: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
      userBranchRole: { create: jest.fn().mockResolvedValue({}) },
      tenantMembership: { create: jest.fn().mockResolvedValue({}) },
      terminalCounter: {
        create: jest.fn().mockImplementation(({ data }) =>
          Promise.resolve({
            id: `counter-${data.label}`,
            tillId: `till-${data.label}`,
            label: data.label,
          }),
        ),
      },
      notificationPreference: { create: jest.fn().mockResolvedValue({}) },
      auditEvent: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: jest.fn((callback) => callback(tx)),
    };
    const drafts = { get: jest.fn().mockResolvedValue({ draft }) };
    const taxonomy = {
      ensureCommercialTemplate: jest.fn().mockResolvedValue(undefined),
      applyOnboardingSelection: jest.fn().mockResolvedValue(undefined),
    };
    const service = new WorkspaceProvisioningService(
      prisma as never,
      drafts as never,
      taxonomy as never,
    );

    const result = await service.complete(owner);

    expect(result).toEqual(
      expect.objectContaining({
        tenantId,
        branchId,
        userId,
        alreadyCompleted: false,
      }),
    );
    expect(tx.branch.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          setupRequired: true,
          setupMode: "migrating",
          plannedCounterCount: 3,
          operatingHours: draft.branchHours,
          operatingHoursOrigin: "editor",
          // OB1 A1: every ticked way to pay reaches the branch, not just the first.
          counterPolicy: expect.objectContaining({
            onlinePaymentMethods: ["card"],
          }),
          pharmacyLicenceNo: null,
        }),
      }),
    );
    // A draft from before named counters still gets one slot per planned counter.
    expect(
      tx.terminalCounter.create.mock.calls.map((call) => call[0].data.label),
    ).toEqual(["Counter 1", "Counter 2", "Counter 3"]);
    expect(tx.tenantSettings.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ posDefaultPaymentMethod: "cash" }),
      }),
    );
    expect(tx.branch.updateMany).toHaveBeenCalledWith({
      where: { id: branchId, tenantId },
      data: { operatingHoursUpdatedBy: userId },
    });
    expect(tx.userBranchRole.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          role: RoleName.owner,
          roleId: "role-owner",
        }),
      }),
    );
    expect(tx.ownerRegistration.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: OwnerRegistrationStatus.completed,
        }),
      }),
    );
    expect(taxonomy.ensureCommercialTemplate).toHaveBeenCalledWith(tenantId);
    // The wizard's "what does your pharmacy sell" answer has to reach provisioning, or the
    // toggles are just a form that does nothing.
    expect(taxonomy.applyOnboardingSelection).toHaveBeenCalledWith(
      tenantId,
      draft.sellsDepartments ?? [],
    );
  });

  it("keeps the licence, pharmacist, named counters and default way to pay", async () => {
    const created: Record<string, unknown> = {};
    const tx = {
      ownerRegistration: {
        findUnique: jest.fn().mockResolvedValue({
          id: registrationId,
          email: owner.email,
          firstName: owner.firstName,
          lastName: owner.lastName,
          phone: owner.phone,
          passwordHash: "password-hash",
          status: OwnerRegistrationStatus.verified,
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      appUser: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: userId }),
      },
      tenant: {
        create: jest
          .fn()
          .mockResolvedValue({ id: tenantId, displayName: draft.businessName }),
      },
      branch: {
        create: jest.fn().mockImplementation(({ data }) => {
          created.branch = data;
          return Promise.resolve({ id: branchId, name: draft.branchName });
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      tenantSettings: {
        create: jest.fn().mockImplementation(({ data }) => {
          created.settings = data;
          return Promise.resolve({});
        }),
      },
      permission: { upsert: jest.fn().mockResolvedValue({}) },
      role: {
        create: jest
          .fn()
          .mockImplementation(({ data }) =>
            Promise.resolve({ id: `role-${data.key}`, key: data.key }),
          ),
      },
      rolePermission: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
      userBranchRole: { create: jest.fn().mockResolvedValue({}) },
      tenantMembership: { create: jest.fn().mockResolvedValue({}) },
      terminalCounter: {
        create: jest
          .fn()
          .mockImplementation(({ data }) =>
            Promise.resolve({
              id: `c-${data.label}`,
              tillId: "t",
              label: data.label,
            }),
          ),
      },
      notificationPreference: { create: jest.fn().mockResolvedValue({}) },
      auditEvent: { create: jest.fn().mockResolvedValue({}) },
    };
    const service = new WorkspaceProvisioningService(
      { $transaction: jest.fn((callback) => callback(tx)) } as never,
      {
        get: jest.fn().mockResolvedValue({
          draft: {
            ...draft,
            counterNames: [" Front counter ", "Dispensary", ""],
            paymentMethods: ["cash", "card", "credit"],
            defaultPaymentMethod: "card",
            pharmacyLicenceNo: " PH/WP/2024/0871 ",
            pharmacyLicenceExpiry: "2027-03-31",
            responsiblePharmacist: "Dr. Anjali Fernando",
            pharmacistSlmcNo: "30214",
          },
        }),
      } as never,
      {
        ensureCommercialTemplate: jest.fn(),
        applyOnboardingSelection: jest.fn(),
      } as never,
    );

    await service.complete(owner);

    expect(created.branch).toEqual(
      expect.objectContaining({
        plannedCounterCount: 2,
        pharmacyLicenceNo: "PH/WP/2024/0871",
        pharmacyLicenceExpiry: new Date("2027-03-31T00:00:00.000Z"),
        responsiblePharmacist: "Dr. Anjali Fernando",
        pharmacistSlmcNo: "30214",
        counterPolicy: expect.objectContaining({
          onlinePaymentMethods: ["card", "credit"],
          offlineEnabled: false,
        }),
      }),
    );
    expect(created.settings).toEqual(
      expect.objectContaining({ posDefaultPaymentMethod: "card" }),
    );
    expect(
      tx.terminalCounter.create.mock.calls.map((call) => call[0].data.label),
    ).toEqual(["Front counter", "Dispensary"]);
    expect(tx.auditEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          eventName: "terminal.counter_created",
        }),
      }),
    );
  });

  it("refuses two counters with the same name and an impossible licence date", async () => {
    const make = (extra: Record<string, unknown>) =>
      new WorkspaceProvisioningService(
        { $transaction: jest.fn() } as never,
        {
          get: jest.fn().mockResolvedValue({ draft: { ...draft, ...extra } }),
        } as never,
        {} as never,
      );
    await expect(
      make({ counterNames: ["Front", "front "] }).complete(owner),
    ).rejects.toThrow("Two counters are called");
    await expect(
      make({ pharmacyLicenceExpiry: "2027-02-30" }).complete(owner),
    ).rejects.toThrow("real licence expiry");
  });

  it("resumes an already-completed registration without creating duplicates", async () => {
    const prisma = {
      tenant: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ displayName: "Royal Pharmacy" }),
      },
      branch: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: branchId, name: "Matale Main" }),
      },
      $transaction: jest.fn(),
    };
    const taxonomy = {
      ensureCommercialTemplate: jest.fn().mockResolvedValue(undefined),
      applyOnboardingSelection: jest.fn().mockResolvedValue(undefined),
    };
    const drafts = {
      get: jest.fn().mockResolvedValue({
        draft: { sellsDepartments: ["Personal Care"] },
      }),
    };
    const service = new WorkspaceProvisioningService(
      prisma as never,
      drafts as never,
      taxonomy as never,
    );

    const result = await service.complete({
      ...owner,
      status: "completed",
      completedTenantId: tenantId,
      completedUserId: userId,
      nextPath: "/get-started",
    });

    expect(result.alreadyCompleted).toBe(true);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(taxonomy.ensureCommercialTemplate).toHaveBeenCalledWith(tenantId);
    // Resuming re-applies the department selection, so a completion that died after the
    // transaction still lands with the right departments switched on.
    expect(taxonomy.applyOnboardingSelection).toHaveBeenCalledWith(tenantId, [
      "Personal Care",
    ]);
  });
});
