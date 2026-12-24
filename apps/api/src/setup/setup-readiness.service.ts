import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import {
  READINESS_TASKS,
  SALES_REVIEW_SECTIONS,
  parseSalesReviewRecord,
  SETUP_READINESS_DESKTOP_TASKS,
  orderReadinessTasks,
  readinessStageProgress,
  type ReadinessTaskKey,
  type SetupReadiness,
} from "@pharmaceylon/shared";
import { AuditService } from "../audit/audit.service";
import { ProductOrganizeService } from "../products/product-organize.service";
import { PrismaService } from "../prisma/prisma.service";
import { counterEvidence } from "../terminals/counter-evidence";
import {
  READINESS_TASK_SOURCES,
  type ReadinessTaskSource,
} from "./readiness-task-source";

export type { ReadinessTaskKey, SetupReadiness };

/** Steps whose completion is an explicit decision by the owner, not something derived. */
export type ConfirmableTaskKey =
  "opening_inventory" | "sales_settings" | "checkout";

type SetupReadinessTask = SetupReadiness["tasks"][number];
type MutableSetupTask = SetupReadinessTask & {
  title: string;
  description: string;
  href: string;
};

export type SetupBranchProgress = {
  branchId: string;
  name: string;
  completedCount: number;
  totalCount: number;
  readyForSales: boolean;
  /** A branch added after the first one (OB1 A2). */
  isNew: boolean;
};

export type SetupCompletion = {
  completed: true;
  completedAt: string;
  nextPath: "/dashboard?setup=complete";
};

const PAYMENT_LABELS: Record<string, string> = {
  cash: "Cash",
  card: "Card",
  mobile_wallet: "Mobile wallet",
  credit: "Customer credit",
  loyalty_points: "Rewards points",
};

@Injectable()
export class SetupReadinessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly organize: ProductOrganizeService,
    @Optional()
    @Inject(READINESS_TASK_SOURCES)
    private readonly sources: ReadinessTaskSource[] = [],
  ) {}

  async get(tenantId: string, branchId: string): Promise<SetupReadiness> {
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, tenantId },
      select: {
        id: true,
        code: true,
        name: true,
        addressLine1: true,
        timezone: true,
        setupRequired: true,
        setupMode: true,
        desktopPosRollout: true,
        plannedCounterCount: true,
        setupCompletedAt: true,
        salesSettingsReviewedAt: true,
        salesReview: true,
        openingStockConfirmedAt: true,
        checkoutPreparedAt: true,
        tenant: {
          select: {
            id: true,
            displayName: true,
            legalName: true,
            currency: true,
            timezone: true,
            logoUrl: true,
          },
        },
        _count: { select: { userBranchRoles: true } },
      },
    });
    if (!branch) throw new NotFoundException("Branch not found");

    const [
      productCount,
      referenceCount,
      stockGroups,
      team,
      settings,
      batchStats,
    ] = await Promise.all([
      // Only the pharmacy's own range counts. Importing the NMRA registry used to tick this
      // step off before the shop had decided what it actually sells.
      this.prisma.product.count({
        where: { tenantId, isActive: true, rangeStatus: "RANGED" },
      }),
      // Whether there is a reference catalog to search yet. A brand-new pharmacy has none, so
      // "search the catalog and add what you stock" would send it to an empty page.
      this.prisma.product.count({
        where: { tenantId, rangeStatus: "REFERENCE" },
      }),
      this.prisma.stockLedger.groupBy({
        by: ["batchId"],
        where: { tenantId, branchId, batchId: { not: null } },
        _sum: { qtyDelta: true },
      }),
      this.prisma.userBranchRole.findMany({
        where: {
          tenantId,
          branchId,
          user: {
            isActive: true,
            tenantMemberships: { some: { tenantId, isActive: true } },
          },
        },
        distinct: ["userId"],
        select: { userId: true },
      }),
      this.prisma.tenantSettings.findUnique({
        where: { tenantId },
        select: {
          posDefaultPaymentMethod: true,
          posAutoPrintReceipt: true,
          receiptHeaderText: true,
          receiptPaperSize: true,
        },
      }),
      this.prisma.batch.findMany({
        where: { tenantId, branchId },
        select: { id: true, needsExpiryReview: true },
      }),
    ]);

    const businessComplete = Boolean(
      branch.tenant.displayName.trim() &&
      branch.tenant.legalName.trim() &&
      branch.tenant.currency.trim() &&
      branch.tenant.timezone.trim() &&
      branch.name.trim() &&
      branch.addressLine1?.trim() &&
      branch.timezone.trim(),
    );
    const productsComplete = productCount > 0;
    const stockComplete = stockGroups.some(
      (row) => (row._sum.qtyDelta ?? 0) > 0,
    );
    const salesSettingsComplete = branch.salesSettingsReviewedAt !== null;
    // OB1 B2: sections confirmed on "Review how you sell"; a branch reviewed before it counts
    // as all of them.
    const salesReviewConfirmed = salesSettingsComplete
      ? SALES_REVIEW_SECTIONS.length
      : Object.keys(parseSalesReviewRecord(branch.salesReview)).length;
    const desktopPosLive = branch.desktopPosRollout === "live";
    // OB1 A2: the web till is gone (P7 #53), so every branch sells from enrolled counters and
    // the counter steps apply whether or not the branch has switched desktop POS live yet.
    const [enrolledCounters, counterSlots, desktopEvidence, offlineNomination] =
      await Promise.all([
        this.prisma.terminalEnrollment.count({
          where: {
            tenantId,
            branchId,
            revokedAt: null,
            terminal: { retiredAt: null },
          },
        }),
        this.prisma.terminalCounter.count({
          where: { tenantId, branchId, isActive: true },
        }),
        counterEvidence(this.prisma, tenantId, branchId),
        this.prisma.offlineTerminalNomination.findFirst({
          // A nomination only counts while the counter it names is still usable: a revoked
          // enrollment or retired terminal leaves the row behind as history.
          where: {
            tenantId,
            branchId,
            enrollment: {
              revokedAt: null,
              terminal: { retiredAt: null },
            },
          },
          select: { id: true, terminalId: true, activatedAt: true },
        }),
      ]);
    const plannedCounters = Math.max(
      branch.plannedCounterCount ?? 1,
      counterSlots,
      1,
    );
    const staffPrepared = desktopEvidence.preparedStaff > 0;
    const offlineCounterChosen = offlineNomination !== null;

    // Two different things: stock exists, and someone has agreed it is right. Only the
    // second completes the step — an import posts thousands of units in one go, and that is
    // exactly when a figure most needs checking against the shelf.
    const stockPosted = stockComplete;
    const openingStockComplete =
      stockPosted && branch.openingStockConfirmedAt !== null;

    const unitsPosted = stockGroups.reduce(
      (sum, row) => sum + Math.max(0, row._sum.qtyDelta ?? 0),
      0,
    );
    const batchesNeedingExpiry = batchStats.filter(
      (b) => b.needsExpiryReview,
    ).length;

    // The wizard asked how the pharmacy is getting started and then nothing acted on the
    // answer. These two steps are where it actually pays off: a shop moving from another
    // system should be pointed at the importer, not at an empty product form, and one opening
    // fresh should be pointed at the catalog it can build a range from.
    const migrating = branch.setupMode === "migrating";
    const hasReferenceCatalog = referenceCount > 0;

    const tasks: MutableSetupTask[] = [
      {
        key: "business_branch",
        title: "Business & branch details",
        description: "Your pharmacy and branch information is saved.",
        complete: businessComplete,
        available: true,
        href: "/settings/tenant-profile",
      },
      migrating
        ? {
            key: "products",
            title: "Import your product list",
            description:
              "Upload the export from your old system — products and opening stock in one file.",
            complete: productsComplete,
            available: true,
            href: "/products/import",
          }
        : hasReferenceCatalog
          ? {
              key: "products",
              title: "Build your product range",
              description:
                "Search the catalog for what you stock and add it to your products.",
              complete: productsComplete,
              available: true,
              href: "/products?scope=reference",
            }
          : {
              // Nothing to search yet. Load the register first, or the step above is a
              // link to an empty page.
              key: "products",
              title: "Load the medicines catalog",
              description:
                "Import the NMRA register once — then search it and pick what you stock.",
              complete: productsComplete,
              available: true,
              href: "/products?import=nmra",
            },
      {
        key: "opening_inventory",
        title: stockPosted
          ? "Confirm your opening stock"
          : migrating
            ? "Bring in your opening stock"
            : "Add opening inventory",
        description: stockPosted
          ? "Check these figures against the shelves, then confirm them."
          : migrating
            ? "Your import can carry stock on the same rows — or add it here."
            : "Add batches, expiry dates, quantities and costs.",
        complete: openingStockComplete,
        available: productsComplete,
        href: migrating ? "/inventory/batches" : "/inventory/adjustments",
        facts: stockPosted
          ? [
              {
                label: "Batches on the shelf",
                value: batchStats.length.toLocaleString(),
                ok: true,
              },
              {
                label: "Units counted",
                value: unitsPosted.toLocaleString(),
                ok: true,
              },
              {
                label: "Missing an expiry date",
                value: batchesNeedingExpiry.toLocaleString(),
                ok: batchesNeedingExpiry === 0,
              },
            ]
          : undefined,
      },
      {
        key: "sales_settings",
        title: "Review how you sell",
        description:
          "Approvals, receipts, ways to pay and offline selling. Confirm each one or change it.",
        complete: salesSettingsComplete,
        available: true,
        href: "/get-started/how-you-sell",
        facts: [
          {
            label: "Confirmed",
            value: `${salesReviewConfirmed} of ${SALES_REVIEW_SECTIONS.length}`,
            ok: salesSettingsComplete,
          },
          {
            label: "New sales start as",
            value:
              PAYMENT_LABELS[settings?.posDefaultPaymentMethod ?? "cash"] ??
              "Cash",
            ok: true,
          },
          {
            label: "Receipt paper",
            value: settings?.receiptPaperSize ?? "80mm",
            ok: true,
          },
        ],
      },
      {
        key: "enroll_counter" as const,
        title: SETUP_READINESS_DESKTOP_TASKS.enroll_counter.title,
        description: SETUP_READINESS_DESKTOP_TASKS.enroll_counter.description,
        complete: enrolledCounters > 0,
        available: salesSettingsComplete,
        href: SETUP_READINESS_DESKTOP_TASKS.enroll_counter.href,
        facts: [
          {
            label: "Counters enrolled",
            value: `${enrolledCounters} of ${plannedCounters}`,
            ok: enrolledCounters > 0,
          },
        ],
      },
      {
        key: "prepare_staff" as const,
        title: SETUP_READINESS_DESKTOP_TASKS.prepare_staff.title,
        description: SETUP_READINESS_DESKTOP_TASKS.prepare_staff.description,
        complete: staffPrepared,
        available: enrolledCounters > 0,
        href: SETUP_READINESS_DESKTOP_TASKS.prepare_staff.href,
        optional: true,
        facts: [
          {
            label: "Staff prepared at a counter",
            value: staffPrepared
              ? String(desktopEvidence.preparedStaff)
              : "Not yet",
            ok: staffPrepared,
          },
          {
            label: "Printed test receipt",
            value:
              desktopEvidence.testReceipts > 0
                ? String(desktopEvidence.testReceipts)
                : "Not yet",
            ok: desktopEvidence.testReceipts > 0,
          },
        ],
      },
      {
        key: "choose_offline_counter" as const,
        title: SETUP_READINESS_DESKTOP_TASKS.choose_offline_counter.title,
        description:
          SETUP_READINESS_DESKTOP_TASKS.choose_offline_counter.description,
        complete: offlineCounterChosen,
        available: enrolledCounters > 0,
        href: SETUP_READINESS_DESKTOP_TASKS.choose_offline_counter.href,
        optional: true,
        facts: [
          {
            label: "Offline counter nominated",
            value: offlineCounterChosen ? "Yes" : "Not yet",
            ok: offlineCounterChosen,
          },
        ],
      },
    ];

    if (desktopPosLive && !stockPosted) {
      const stockTask = tasks.find((task) => task.key === "opening_inventory")!;
      stockTask.title = "Stage and post opening stock";
      stockTask.description =
        "Import or edit a draft on the web without changing stock, then post it at the counter in one action or by category.";
      stockTask.href = "/products/import?mode=stage";
    }

    // OB1 A3: tasks other modules add (licence and pharmacist first; MC1 and N1 next).
    const sourced = (
      await Promise.all(
        (this.sources ?? []).map((source) =>
          source.tasks({ tenantId, branchId }),
        ),
      )
    ).flat();
    for (const task of sourced) {
      if (!tasks.some((existing) => existing.key === task.key))
        tasks.push(task);
    }
    const ordered = orderReadinessTasks(tasks).map((task) => {
      const meta = READINESS_TASKS[task.key];
      return meta
        ? { ...task, stage: meta.stage, roles: meta.roles, gates: meta.gates }
        : task;
    });
    tasks.splice(0, tasks.length, ...ordered);

    // Optional, so it is computed after the gating tasks and never affects readyForSales.
    const catalogCoverage = await this.organize.coverage(tenantId);

    const required = tasks.filter((task) => !task.optional);
    const completedCount = required.filter((task) => task.complete).length;
    const readyForSales =
      required.every((task) => task.complete) && enrolledCounters > 0;

    return {
      journeyEnabled: branch.setupRequired,
      readyForSales,
      completedCount,
      totalCount: required.length,
      percent:
        required.length > 0
          ? Math.round((completedCount / required.length) * 100)
          : 0,
      tenant: {
        id: branch.tenant.id,
        name: branch.tenant.displayName,
        hasLogo: Boolean(branch.tenant.logoUrl),
      },
      branch: {
        id: branch.id,
        name: branch.name,
        code: branch.code,
        setupMode: branch.setupMode,
        desktopPosLive,
        plannedCounterCount: branch.plannedCounterCount ?? 1,
      },
      desktopSetup: {
        enrolledCounters,
        staffPrepared,
        testReceipt: desktopEvidence.testReceipts > 0,
        offlineCounterChosen,
      },
      tasks,
      stages: readinessStageProgress(tasks),
      optional: {
        teamInvited: team.length > 1,
        logoAdded: Boolean(branch.tenant.logoUrl),
        catalogOrganized: catalogCoverage.unplaced === 0,
        catalogCoverage,
      },
      nextTask:
        required.find((task) => !task.complete && task.available)?.key ?? null,
    };
  }

  /**
   * OB1 B1: every branch still in setup, with its progress, for the branch picker on Get
   * started. Branches that finished setup, or never needed it, are left out.
   */
  async branches(tenantId: string): Promise<SetupBranchProgress[]> {
    const rows = await this.prisma.branch.findMany({
      where: {
        tenantId,
        isActive: true,
        setupRequired: true,
        setupCompletedAt: null,
      },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true, createdAt: true },
    });
    const first = await this.prisma.branch.findFirst({
      where: { tenantId },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });
    const result: SetupBranchProgress[] = [];
    for (const row of rows) {
      const readiness = await this.get(tenantId, row.id);
      result.push({
        branchId: row.id,
        name: row.name,
        completedCount: readiness.completedCount,
        totalCount: readiness.totalCount,
        readyForSales: readiness.readyForSales,
        isNew: row.id !== first?.id,
      });
    }
    return result;
  }

  /** Side-effect-free readiness reads pair with this explicit, retry-safe finish command. */
  async complete(
    tenantId: string,
    branchId: string,
    userId: string,
  ): Promise<SetupCompletion> {
    const readiness = await this.get(tenantId, branchId);
    if (!readiness.journeyEnabled) {
      const branch = await this.prisma.branch.findFirst({
        where: { id: branchId, tenantId },
        select: { setupCompletedAt: true },
      });
      if (branch?.setupCompletedAt) {
        return {
          completed: true,
          completedAt: branch.setupCompletedAt.toISOString(),
          nextPath: "/dashboard?setup=complete",
        };
      }
      throw new ConflictException(
        "Setup journey is not enabled for this branch",
      );
    }

    if (!readiness.readyForSales) {
      const remaining = readiness.tasks
        .filter((task) => !task.complete && !task.optional)
        .map((task) => ({ key: task.key, title: task.title }));
      throw new ConflictException({
        statusCode: 409,
        code: "BRANCH_SETUP_INCOMPLETE",
        message:
          "Complete every required setup step before finishing the journey.",
        remaining,
      });
    }

    const completedAt = new Date();
    const updated = await this.prisma.branch.updateMany({
      where: {
        id: branchId,
        tenantId,
        setupRequired: true,
        setupCompletedAt: null,
      },
      data: { setupRequired: false, setupCompletedAt: completedAt },
    });

    if (updated.count > 0) {
      await this.audit.log({
        tenantId,
        branchId,
        actorUserId: userId,
        eventName: "onboarding.branch_setup_completed",
        entityName: "branch",
        entityId: branchId,
        payload: { completedTasks: readiness.tasks.map((task) => task.key) },
      });
    }

    const branch = await this.prisma.branch.findFirstOrThrow({
      where: { id: branchId, tenantId },
      select: { setupCompletedAt: true },
    });
    return {
      completed: true,
      completedAt: (branch.setupCompletedAt ?? completedAt).toISOString(),
      nextPath: "/dashboard?setup=complete",
    };
  }

  async confirm(
    tenantId: string,
    branchId: string,
    userId: string,
    task: ConfirmableTaskKey,
  ): Promise<SetupReadiness> {
    const current = await this.get(tenantId, branchId);
    if (!current.journeyEnabled) {
      throw new ConflictException(
        "Setup journey is not enabled for this branch",
      );
    }
    if (task === "checkout") {
      // OB1 A2: the web checkout step is gone. A branch is ready to sell once a counter is
      // enrolled, which is a record, not something to confirm on the web.
      throw new ConflictException(
        "Counter steps complete from enrollment and staff preparation records; they cannot be confirmed on the web.",
      );
    }

    if (task === "opening_inventory") {
      const current = await this.get(tenantId, branchId);
      const posted = current.tasks.find(
        (t) => t.key === "opening_inventory",
      )?.facts;
      if (!posted) {
        throw new ConflictException(
          "Add opening stock before confirming it — there is nothing to check yet.",
        );
      }
    }

    const changedAt = new Date();
    await this.prisma.branch.updateMany({
      where: { id: branchId, tenantId },
      data:
        task === "sales_settings"
          ? { salesSettingsReviewedAt: changedAt }
          : { openingStockConfirmedAt: changedAt },
    });
    await this.audit.log({
      tenantId,
      branchId,
      actorUserId: userId,
      eventName: `onboarding.${task}_confirmed`,
      entityName: "branch",
      entityId: branchId,
    });
    return this.get(tenantId, branchId);
  }

  async assertCanSell(tenantId: string, branchId: string): Promise<void> {
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, tenantId },
      select: { setupRequired: true, setupCompletedAt: true },
    });
    if (!branch?.setupRequired || branch.setupCompletedAt) return;
    const readiness = await this.get(tenantId, branchId);
    if (!readiness.readyForSales) {
      const remaining = readiness.tasks
        .filter((task) => !task.complete && !task.optional)
        .map((task) => task.title);
      throw new ConflictException({
        statusCode: 409,
        code: "BRANCH_SETUP_INCOMPLETE",
        message:
          "Finish the required branch setup before completing a real sale.",
        remaining,
        nextPath: "/get-started",
      });
    }
  }
}
