import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { Prisma, RoleName, StockMovementType } from "@prisma/client";
import * as bcrypt from "bcrypt";
import { randomBytes, randomUUID } from "crypto";
import { AuditService } from "../audit/audit.service";
import { AuthService, LoginResult, RequestMeta } from "../auth/auth.service";
import { UserContextService } from "../auth/user-context.service";
import { CategoryTaxonomyService } from "../catalog/category-taxonomy.service";
import { StockService } from "../inventory/stock/stock.service";
import { PrismaService } from "../prisma/prisma.service";
import {
  BUILT_IN_ROLES,
  BUILT_IN_ROLE_LABELS,
  PERMISSION_CATALOG,
  defaultPermissionsForRole,
} from "../security/permission-catalog";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import {
  PRACTICE_CUSTOMERS,
  PRACTICE_PRODUCTS,
  PRACTICE_SUPPLIERS,
} from "./practice-sample";

export const PRACTICE_BRANCH_NAME = "Practice";
const DAY_MS = 86_400_000;
/**
 * Filling runs inside the request, so a "seeding" practice older than this was left behind by a
 * crash or restart: it is treated as failed, so an owner can reset it.
 */
export const PRACTICE_SEED_STALE_MS = 5 * 60_000;

/** Most senior role wins when a person has different roles at different real branches. */
const ROLE_RANK: RoleName[] = [
  RoleName.owner,
  RoleName.manager,
  RoleName.pharmacist,
  RoleName.inventory_clerk,
  RoleName.cashier,
];

export type PracticeView = {
  /** True when the caller is inside the practice pharmacy right now. */
  inPractice: boolean;
  /** The real pharmacy's name, for "never reach X's records". */
  pharmacyName: string;
  /** Owners create, reset and delete it; everyone else can only open it. */
  canManage: boolean;
  practice: null | {
    id: string;
    name: string;
    status: "seeding" | "ready" | "failed";
    createdAt: string;
    createdByName: string | null;
    usedBy: number;
    products: number;
    customers: number;
  };
};

type RealContext = {
  realTenantId: string;
  realUserId: string;
  inPractice: boolean;
};

/**
 * OB1 D2: a practice pharmacy. It is a separate workspace (its own tenant) filled with sample
 * stock and customers, so nothing done there can reach the real pharmacy's records. Each real
 * staff member gets a stand-in user there the first time they open it; that user has an
 * unusable password and is reached only through "Open practice pharmacy", which swaps the
 * session, and "Back to my pharmacy", which swaps it back.
 */
@Injectable()
export class PracticeService {
  private readonly logger = new Logger(PracticeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly audit: AuditService,
    private readonly taxonomy: CategoryTaxonomyService,
    private readonly stock: StockService,
    private readonly userContext: UserContextService,
  ) {}

  async view(user: RequestUser): Promise<PracticeView> {
    const ctx = await this.realContext(user);
    const [real, practice, canManage] = await Promise.all([
      this.prisma.tenant.findUniqueOrThrow({
        where: { id: ctx.realTenantId },
        select: { displayName: true },
      }),
      this.activePractice(ctx.realTenantId),
      this.isOwner(ctx.realTenantId, ctx.realUserId),
    ]);
    return {
      inPractice: ctx.inPractice,
      pharmacyName: real.displayName,
      canManage,
      practice: practice ? await this.describe(practice.id) : null,
    };
  }

  async create(user: RequestUser): Promise<PracticeView> {
    const ctx = await this.realContext(user);
    if (ctx.inPractice)
      throw new ConflictException("Go back to your pharmacy to do this.");
    await this.assertOwner(ctx);
    if (await this.activePractice(ctx.realTenantId))
      throw new ConflictException("Your practice pharmacy is already set up.");
    const practiceId = await this.provision(ctx);
    await this.audit.log({
      tenantId: ctx.realTenantId,
      actorUserId: ctx.realUserId,
      eventName: "practice.created",
      entityName: "tenant",
      entityId: practiceId,
    });
    return this.view(user);
  }

  /** Swaps the caller's session into the practice pharmacy. */
  async enter(user: RequestUser, meta: RequestMeta): Promise<LoginResult> {
    const ctx = await this.realContext(user);
    if (ctx.inPractice)
      throw new ConflictException("You are already in the practice pharmacy.");
    const practice = await this.activePractice(ctx.realTenantId);
    if (!practice)
      throw new NotFoundException("There is no practice pharmacy yet.");
    const status = seedStatus(practice);
    if (status === "seeding")
      throw new ConflictException(
        "The practice pharmacy is still being filled with sample data. Try again in a moment.",
      );
    if (status === "failed")
      throw new ConflictException(
        "The practice pharmacy could not be filled with sample data. An owner can reset it to try again.",
      );
    const standInId = await this.ensureStandIn(practice.id, ctx);
    await this.audit.log({
      tenantId: ctx.realTenantId,
      actorUserId: ctx.realUserId,
      eventName: "practice.entered",
      entityName: "tenant",
      entityId: practice.id,
    });
    return this.auth.issueTenantSession(standInId, practice.id, meta);
  }

  /** Swaps a practice session back to the real person in the real pharmacy. */
  async leave(user: RequestUser, meta: RequestMeta): Promise<LoginResult> {
    const ctx = await this.realContext(user);
    if (!ctx.inPractice)
      throw new ConflictException("You are not in the practice pharmacy.");
    await this.audit.log({
      tenantId: ctx.realTenantId,
      actorUserId: ctx.realUserId,
      eventName: "practice.left",
      entityName: "tenant",
      entityId: user.tenantId,
    });
    return this.auth.issueTenantSession(ctx.realUserId, ctx.realTenantId, meta);
  }

  /**
   * Starts again from fresh sample data: the old practice is retired and a new one made. From
   * inside the practice, the caller lands in the new one.
   */
  async reset(
    user: RequestUser,
    meta: RequestMeta,
  ): Promise<{ view: PracticeView; session: LoginResult | null }> {
    const ctx = await this.realContext(user);
    await this.assertOwner(ctx);
    const old = await this.activePractice(ctx.realTenantId);
    if (!old) throw new NotFoundException("There is no practice pharmacy yet.");
    if (seedStatus(old) === "seeding")
      throw new ConflictException(
        "The practice pharmacy is still being filled with sample data. Try again in a moment.",
      );
    await this.retire(old.id);
    const practiceId = await this.provision(ctx);
    await this.audit.log({
      tenantId: ctx.realTenantId,
      actorUserId: ctx.realUserId,
      eventName: "practice.reset",
      entityName: "tenant",
      entityId: practiceId,
      payload: { previousPracticeId: old.id },
    });
    if (!ctx.inPractice) return { view: await this.view(user), session: null };
    const standInId = await this.ensureStandIn(practiceId, ctx);
    const session = await this.auth.issueTenantSession(
      standInId,
      practiceId,
      meta,
    );
    return {
      view: await this.view({
        ...user,
        tenantId: practiceId,
        userId: standInId,
      }),
      session,
    };
  }

  /** Deletes the practice pharmacy. From inside it, the caller goes back to the real one. */
  async remove(
    user: RequestUser,
    meta: RequestMeta,
  ): Promise<{ session: LoginResult | null }> {
    const ctx = await this.realContext(user);
    await this.assertOwner(ctx);
    const practice = await this.activePractice(ctx.realTenantId);
    if (!practice)
      throw new NotFoundException("There is no practice pharmacy yet.");
    await this.retire(practice.id);
    await this.audit.log({
      tenantId: ctx.realTenantId,
      actorUserId: ctx.realUserId,
      eventName: "practice.deleted",
      entityName: "tenant",
      entityId: practice.id,
    });
    if (!ctx.inPractice) return { session: null };
    return {
      session: await this.auth.issueTenantSession(
        ctx.realUserId,
        ctx.realTenantId,
        meta,
      ),
    };
  }

  // ---------------------------------------------------------------------------

  /** Who the caller really is, whether they are in the real pharmacy or the practice one. */
  private async realContext(user: RequestUser): Promise<RealContext> {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: user.tenantId },
      select: { practiceOfTenantId: true, isActive: true },
    });
    if (!tenant?.isActive) throw new NotFoundException("Pharmacy not found");
    if (!tenant.practiceOfTenantId)
      return {
        realTenantId: user.tenantId,
        realUserId: user.userId,
        inPractice: false,
      };
    const standIn = await this.prisma.appUser.findFirst({
      where: { id: user.userId, tenantId: user.tenantId },
      select: { practiceOfUserId: true },
    });
    if (!standIn?.practiceOfUserId)
      throw new ForbiddenException(
        "This sign-in has no pharmacy to go back to.",
      );
    const membership = await this.prisma.tenantMembership.findFirst({
      where: {
        tenantId: tenant.practiceOfTenantId,
        userId: standIn.practiceOfUserId,
        isActive: true,
        user: { isActive: true },
      },
      select: { userId: true },
    });
    if (!membership)
      throw new ForbiddenException(
        "You are no longer a member of this pharmacy.",
      );
    return {
      realTenantId: tenant.practiceOfTenantId,
      realUserId: standIn.practiceOfUserId,
      inPractice: true,
    };
  }

  private async isOwner(tenantId: string, userId: string): Promise<boolean> {
    const owner = await this.prisma.userBranchRole.findFirst({
      where: { tenantId, userId, role: RoleName.owner },
      select: { id: true },
    });
    return !!owner;
  }

  private async assertOwner(ctx: RealContext): Promise<void> {
    if (!(await this.isOwner(ctx.realTenantId, ctx.realUserId)))
      throw new ForbiddenException(
        "Only an owner can set up, reset or delete the practice pharmacy.",
      );
  }

  private activePractice(realTenantId: string) {
    return this.prisma.tenant.findFirst({
      where: { practiceOfTenantId: realTenantId, isActive: true },
      select: { id: true, practiceSeedStatus: true, createdAt: true },
    });
  }

  private async describe(
    practiceId: string,
  ): Promise<NonNullable<PracticeView["practice"]>> {
    const tenant = await this.prisma.tenant.findUniqueOrThrow({
      where: { id: practiceId },
      select: {
        id: true,
        displayName: true,
        practiceSeedStatus: true,
        practiceCreatedBy: true,
        createdAt: true,
      },
    });
    const [creator, usedBy, products, customers] = await Promise.all([
      tenant.practiceCreatedBy
        ? this.prisma.appUser.findUnique({
            where: { id: tenant.practiceCreatedBy },
            select: { fullName: true },
          })
        : null,
      this.prisma.appUser.count({ where: { tenantId: practiceId } }),
      this.prisma.product.count({ where: { tenantId: practiceId } }),
      this.prisma.customer.count({ where: { tenantId: practiceId } }),
    ]);
    return {
      id: tenant.id,
      name: tenant.displayName,
      status: seedStatus(tenant),
      createdAt: tenant.createdAt.toISOString(),
      createdByName: creator?.fullName ?? null,
      usedBy,
      products,
      customers,
    };
  }

  /** The real pharmacy's details the practice copies. */
  private realForPractice(realTenantId: string) {
    return this.prisma.tenant.findUniqueOrThrow({
      where: { id: realTenantId },
      select: {
        displayName: true,
        legalName: true,
        complianceRegion: true,
        timezone: true,
        currency: true,
        dateFormat: true,
        settings: {
          select: { posDefaultPaymentMethod: true, receiptHeaderText: true },
        },
        branches: {
          where: { isActive: true },
          orderBy: { createdAt: "asc" },
          take: 1,
          select: {
            timezone: true,
            addressLine1: true,
            city: true,
            district: true,
            counterPolicy: true,
            operatingHours: true,
          },
        },
      },
    });
  }

  /** Makes the practice workspace and fills it. Returns its tenant id. */
  private async provision(ctx: RealContext): Promise<string> {
    const real = await this.realForPractice(ctx.realTenantId);
    const practiceId = randomUUID();
    try {
      await this.createWorkspace(practiceId, ctx, real);
    } catch (error) {
      // Two "Set up" taps at once: the second loses on the one-active-practice index.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      )
        throw new ConflictException(
          "Your practice pharmacy is already set up.",
        );
      throw error;
    }
    try {
      // The owner's stand-in posts the opening stock, so the ledger names a person.
      const standInId = await this.ensureStandIn(practiceId, ctx);
      await this.fill(practiceId, standInId);
      await this.prisma.tenant.update({
        where: { id: practiceId },
        data: { practiceSeedStatus: "ready" },
      });
    } catch (error) {
      this.logger.error(
        `Practice pharmacy ${practiceId} could not be filled: ${String(error)}`,
      );
      await this.prisma.tenant.updateMany({
        where: { id: practiceId },
        data: { practiceSeedStatus: "failed" },
      });
    }
    return practiceId;
  }

  /** The practice tenant, its one branch, settings and built-in roles, in one transaction. */
  private async createWorkspace(
    practiceId: string,
    ctx: RealContext,
    real: Awaited<ReturnType<PracticeService["realForPractice"]>>,
  ): Promise<void> {
    const home = real.branches[0];
    await this.prisma.$transaction(async (tx) => {
      await tx.tenant.create({
        data: {
          id: practiceId,
          code: `practice-${practiceId.replace(/-/g, "").slice(0, 12)}`,
          displayName: `${real.displayName} (practice)`,
          legalName: `${real.legalName} (practice)`,
          complianceRegion: real.complianceRegion,
          timezone: real.timezone,
          currency: real.currency,
          dateFormat: real.dateFormat,
          practiceOfTenantId: ctx.realTenantId,
          practiceCreatedBy: ctx.realUserId,
          practiceSeedStatus: "seeding",
        },
      });
      await tx.branch.create({
        data: {
          tenantId: practiceId,
          code: "PRAC-01",
          name: PRACTICE_BRANCH_NAME,
          timezone: home?.timezone ?? real.timezone,
          addressLine1: home?.addressLine1 ?? "Practice pharmacy",
          city: home?.city ?? null,
          district: home?.district ?? null,
          // Nothing to set up: the practice exists to try things, not to configure them.
          setupRequired: false,
          ...(home?.counterPolicy
            ? { counterPolicy: home.counterPolicy as Prisma.InputJsonValue }
            : {}),
          ...(home?.operatingHours
            ? {
                operatingHours: home.operatingHours as Prisma.InputJsonValue,
                operatingHoursOrigin: "editor",
                operatingHoursUpdatedAt: new Date(),
              }
            : {}),
        },
      });
      await tx.tenantSettings.create({
        data: {
          tenantId: practiceId,
          posDefaultPaymentMethod:
            real.settings?.posDefaultPaymentMethod ?? undefined,
          receiptHeaderText: `PRACTICE - ${
            real.settings?.receiptHeaderText ?? real.displayName
          }`,
        },
      });
      // Same as a new pharmacy: the shared permission list is made sure of first.
      for (const permission of PERMISSION_CATALOG) {
        const { key, module, label, description } = permission;
        await tx.permission.upsert({
          where: { key },
          update: {},
          create: { key, module, label, description },
        });
      }
      for (const role of BUILT_IN_ROLES) {
        const row = await tx.role.create({
          data: {
            tenantId: practiceId,
            key: role,
            name: BUILT_IN_ROLE_LABELS[role],
            backOfficeAccess: role !== RoleName.cashier,
            isSystem: true,
            isLocked: role === RoleName.owner,
          },
        });
        await tx.rolePermission.createMany({
          data: defaultPermissionsForRole(role).map((permissionKey) => ({
            tenantId: practiceId,
            roleId: row.id,
            permissionKey,
          })),
        });
      }
    });
  }

  /** Sample products with stock, sample suppliers, and sample customers who owe a little. */
  private async fill(practiceId: string, actorId: string): Promise<void> {
    await this.taxonomy.ensureCommercialTemplate(practiceId);
    const branch = await this.prisma.branch.findFirstOrThrow({
      where: { tenantId: practiceId },
      select: { id: true },
    });
    const now = Date.now();
    await this.prisma.$transaction(
      async (tx) => {
        const lines = [];
        for (const item of PRACTICE_PRODUCTS) {
          const product = await tx.product.create({
            data: {
              tenantId: practiceId,
              sku: item.sku,
              name: item.name,
              genericName: item.genericName ?? null,
              dosageForm: item.dosageForm ?? null,
              strength: item.strength ?? null,
              unit: item.unit,
              unitsPerPack: item.unitsPerPack,
              packLabel: item.packLabel ?? null,
              taxCategory: "Standard rate",
              source: "MANUAL",
              rangeStatus: "RANGED",
              reorderLevel: item.reorderLevel,
              requiresPrescription: item.requiresPrescription ?? false,
            },
            select: { id: true },
          });
          const batch = await tx.batch.create({
            data: {
              tenantId: practiceId,
              branchId: branch.id,
              productId: product.id,
              batchNo: `SAMPLE-${item.sku.slice(-3)}`,
              expiryDate: new Date(now + item.expiresInDays * DAY_MS),
              costPrice: new Prisma.Decimal(item.cost),
              sellingPrice: new Prisma.Decimal(item.price),
            },
            select: { id: true },
          });
          lines.push({
            productId: product.id,
            batchId: batch.id,
            qty: item.qty,
            movementType: StockMovementType.opening_stock,
            reason: "Practice pharmacy sample stock",
          });
        }
        await this.stock.receive(
          tx,
          {
            tenantId: practiceId,
            branchId: branch.id,
            userId: actorId,
            referenceType: "practice_sample",
            referenceId: practiceId,
          },
          lines,
        );
        for (const supplier of PRACTICE_SUPPLIERS) {
          await tx.supplier.create({
            data: { tenantId: practiceId, ...supplier },
          });
        }
        for (const sample of PRACTICE_CUSTOMERS) {
          const customer = await tx.customer.create({
            data: {
              tenantId: practiceId,
              fullName: sample.fullName,
              phone: sample.phone,
              creditAllowed: sample.creditLimit != null,
              creditLimit:
                sample.creditLimit != null
                  ? new Prisma.Decimal(sample.creditLimit)
                  : null,
            },
            select: { id: true },
          });
          if (sample.owes) {
            await tx.customerOpeningBalance.create({
              data: {
                tenantId: practiceId,
                customerId: customer.id,
                branchId: branch.id,
                amount: new Prisma.Decimal(sample.owes),
                owedSince: new Date(now - (sample.owedDaysAgo ?? 0) * DAY_MS),
                createdBy: actorId,
              },
            });
          }
        }
      },
      { timeout: 60_000 },
    );
  }

  /**
   * The caller's stand-in inside the practice pharmacy, made on first use with their most
   * senior real role. Its password is random and never shown, so it cannot sign in directly.
   */
  private async ensureStandIn(
    practiceId: string,
    ctx: RealContext,
  ): Promise<string> {
    const existing = await this.prisma.appUser.findFirst({
      where: { tenantId: practiceId, practiceOfUserId: ctx.realUserId },
      select: { id: true },
    });
    if (existing) return existing.id;

    const [person, roles, branch] = await Promise.all([
      this.prisma.appUser.findUniqueOrThrow({
        where: { id: ctx.realUserId },
        select: { fullName: true, phone: true },
      }),
      this.prisma.userBranchRole.findMany({
        where: { tenantId: ctx.realTenantId, userId: ctx.realUserId },
        select: { role: true },
      }),
      this.prisma.branch.findFirstOrThrow({
        where: { tenantId: practiceId },
        select: { id: true },
      }),
    ]);
    const role =
      ROLE_RANK.find((r) => roles.some((entry) => entry.role === r)) ??
      RoleName.cashier;
    const roleRow = await this.prisma.role.findFirstOrThrow({
      where: { tenantId: practiceId, key: role },
      select: { id: true },
    });
    const id = randomUUID();
    const passwordHash = await bcrypt.hash(randomBytes(32).toString("hex"), 10);
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.appUser.create({
          data: {
            id,
            tenantId: practiceId,
            email: `practice-${id}@practice.pharmaceylon.invalid`,
            fullName: person.fullName,
            phone: person.phone,
            passwordHash,
            practiceOfUserId: ctx.realUserId,
            lastTenantId: practiceId,
          },
        });
        await tx.tenantMembership.create({
          data: { tenantId: practiceId, userId: id },
        });
        await tx.userBranchRole.create({
          data: {
            tenantId: practiceId,
            branchId: branch.id,
            userId: id,
            role,
            roleId: roleRow.id,
          },
        });
        await tx.notificationPreference.create({
          data: { tenantId: practiceId, userId: id },
        });
      });
    } catch (error) {
      // Two tabs opening it at once: the other one made it.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        const made = await this.prisma.appUser.findFirst({
          where: { tenantId: practiceId, practiceOfUserId: ctx.realUserId },
          select: { id: true },
        });
        if (made) return made.id;
      }
      throw error;
    }
    return id;
  }

  /** Switches the practice off and signs every stand-in out. Its rows stay for the audit trail. */
  private async retire(practiceId: string): Promise<void> {
    const standIns = await this.prisma.appUser.findMany({
      where: { tenantId: practiceId },
      select: { id: true },
    });
    await this.prisma.$transaction([
      this.prisma.tenant.update({
        where: { id: practiceId },
        data: { isActive: false },
      }),
      this.prisma.appUser.updateMany({
        where: { tenantId: practiceId },
        data: { isActive: false },
      }),
    ]);
    for (const { id } of standIns) {
      await this.auth.logoutAll(id);
      this.userContext.invalidate(id);
    }
  }
}

/** "seeding" left behind by a crash counts as failed once it is older than the stale limit. */
export function seedStatus(
  tenant: { practiceSeedStatus: string | null; createdAt: Date },
  now = Date.now(),
): "seeding" | "ready" | "failed" {
  const status = tenant.practiceSeedStatus;
  if (status === "failed") return "failed";
  if (status === "seeding")
    return now - tenant.createdAt.getTime() > PRACTICE_SEED_STALE_MS
      ? "failed"
      : "seeding";
  return "ready";
}
