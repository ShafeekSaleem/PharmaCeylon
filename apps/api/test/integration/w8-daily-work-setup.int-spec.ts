import { randomBytes, randomUUID } from "node:crypto";
import { DesktopPosRollout } from "@prisma/client";
import { SETUP_TASK_DAILY_WORK_KIND, type SetupReadiness } from "@pharmaceylon/shared";
import { AuditService } from "../../src/audit/audit.service";
import { DailyWorkService } from "../../src/dashboard/daily-work.service";
import { SetupReadinessService } from "../../src/setup/setup-readiness.service";
import type { RequestUser } from "../../src/security/interfaces/authenticated-request.interface";
import { createPrisma, createTenant, type TenantFixture } from "./fixtures";

/** W8 #70 / W11 #145: get-started steps in Daily work come from setup readiness, never a copy of it. */
describe("Onboarding steps in Daily work against PostgreSQL", () => {
  const prisma = createPrisma();
  const readiness = new SetupReadinessService(
    prisma as never,
    new AuditService(prisma as never),
    { coverage: async () => ({ ranged: 0, categorized: 0, unplaced: 0, percent: 100 }) } as never,
  );
  const access = { resolve: async () => ({ canSelfApprove: true, has: () => true }) };
  const work = new DailyWorkService(prisma as never, access as never, readiness);
  let fx: TenantFixture;
  const asRole = (role: "owner" | "manager"): RequestUser => ({
    userId: fx.ownerId,
    tenantId: fx.tenantId,
    email: "owner@example.test",
    fullName: "Owner",
    authMethod: "cookie",
    branchRoles: [{ branchId: fx.mainBranchId, role }],
  });
  const setupRows = async (user: RequestUser) =>
    (await work.get(user, fx.mainBranchId, { filter: "all", page: 1, pageSize: 50 })).items.filter(
      (item) => item.category === "setup",
    );
  const openRequired = (data: SetupReadiness) =>
    data.tasks
      .filter((t) => !t.optional && !t.complete && t.available && SETUP_TASK_DAILY_WORK_KIND[t.key])
      .map((t) => SETUP_TASK_DAILY_WORK_KIND[t.key]!)
      .sort();

  beforeAll(async () => {
    fx = await createTenant(prisma, "w8-daily-setup");
    await prisma.branch.update({
      where: { id: fx.mainBranchId },
      data: { setupRequired: true, desktopPosRollout: DesktopPosRollout.live, desktopPosLiveAt: new Date() },
    });
  });
  afterAll(async () => prisma.$disconnect());

  it("lists exactly the required steps readiness says are open, as web work for the owner", async () => {
    const data = await readiness.get(fx.tenantId, fx.mainBranchId);
    const rows = await setupRows(asRole("owner"));
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.map((r) => r.kind).sort()).toEqual(openRequired(data));
    for (const row of rows) {
      expect(row).toMatchObject({ where: "web", category: "setup", approval: false, blocked: false });
      expect(row.id).toBe(`setup:${fx.mainBranchId}:${row.kind.slice("setup.".length)}`);
    }
  });

  it("counts them under All work and the setup category, not as decisions or counter work", async () => {
    const result = await work.get(asRole("owner"), fx.mainBranchId, { filter: "all", page: 1, pageSize: 50 });
    const setup = result.items.filter((i) => i.category === "setup").length;
    expect(result.categories.setup).toBe(setup);
    const approvals = await work.get(asRole("owner"), fx.mainBranchId, { filter: "approvals", page: 1, pageSize: 50 });
    expect(approvals.items.some((i) => i.category === "setup")).toBe(false);
    const filtered = await work.get(asRole("owner"), fx.mainBranchId, { filter: "all", category: "setup", page: 1, pageSize: 50 });
    expect(filtered.items.length).toBe(setup);
  });

  it("follows readiness as steps complete and unlock: nothing is stored apart from it", async () => {
    const kinds = async () => (await setupRows(asRole("owner"))).map((r) => r.kind);
    const matchesReadiness = async () =>
      expect((await kinds()).sort()).toEqual(openRequired(await readiness.get(fx.tenantId, fx.mainBranchId)));

    // Counter enrollment waits behind the sales-settings review, so it has no row yet.
    let now = await kinds();
    expect(now).toContain("setup.sales_settings");
    expect(now).not.toContain("setup.enroll_counter");
    await matchesReadiness();

    await prisma.branch.update({ where: { id: fx.mainBranchId }, data: { salesSettingsReviewedAt: new Date() } });
    now = await kinds();
    expect(now).not.toContain("setup.sales_settings");
    expect(now).toContain("setup.enroll_counter");
    await matchesReadiness();

    const terminal = await prisma.operationalTerminal.create({
      data: { tenantId: fx.tenantId, branchId: fx.mainBranchId, label: "W8 daily-work counter" },
    });
    await prisma.terminalEnrollment.create({
      data: {
        tenantId: fx.tenantId,
        branchId: fx.mainBranchId,
        terminalId: terminal.id,
        keyId: randomUUID(),
        publicKeyHex: randomBytes(32).toString("hex"),
        enrolledByUserId: fx.ownerId,
      },
    });
    expect(await kinds()).not.toContain("setup.enroll_counter");
    await matchesReadiness();
  });

  it("shows nothing to a manager, who may not use the setup journey", async () => {
    expect(await setupRows(asRole("manager"))).toEqual([]);
  });

  it("shows nothing for the one kind a scan asks for when it is not a setup kind", async () => {
    const result = await work.get(asRole("owner"), fx.mainBranchId, { filter: "all", page: 1 }, { kinds: ["stocktake.post"] });
    expect(result.items).toEqual([]);
  });

  it("shows nothing once the setup journey is finished", async () => {
    await prisma.branch.update({ where: { id: fx.mainBranchId }, data: { setupRequired: false } });
    expect(await setupRows(asRole("owner"))).toEqual([]);
  });
});
