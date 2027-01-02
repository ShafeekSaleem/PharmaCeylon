import { BadRequestException, Injectable } from "@nestjs/common";
import { NotificationCategory, Prisma, TenantSettings } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { AuditService } from "../audit/audit.service";
import { NotificationsService } from "../notifications/notifications.service";
import {
  UpdateAlertsSettingsDto,
  UpdateApprovalsSettingsDto,
  UpdateDashboardSettingsDto,
  UpdateInsightsSettingsDto,
  UpdateInventorySettingsDto,
  UpdatePosSettingsDto,
  UpdatePrescriptionSettingsDto,
  UpdateProductDisplaySettingsDto,
  UpdatePurchasingSettingsDto,
  UpdateReceiptSettingsDto,
  UpdateSecuritySettingsDto,
  UpdateStocktakeSettingsDto,
  UpdateTaxSettingsDto,
  UpdateTransfersReturnsSettingsDto,
} from "./dto/update-tenant-settings.dto";

/** Owner/manager get a "Branch & Tenant" notification for these — gated on `tenant.management`,
 *  same as every Settings page's own edit check. Human-readable label per `patchDomain` event,
 *  keyed by the exact `eventName` each `update*` method below already passes for the audit log. */
const SETTINGS_SECTION_LABELS: Record<string, string> = {
  "tenant_settings.dashboard_updated": "Dashboard",
  "tenant_settings.pos_updated": "Point of Sale",
  "tenant_settings.receipt_updated": "Receipts",
  "tenant_settings.product_display_updated": "Product display",
  "tenant_settings.tax_updated": "Tax & VAT",
  "tenant_settings.inventory_updated": "Inventory",
  "tenant_settings.prescriptions_updated": "Prescription",
  "tenant_settings.purchasing_updated": "Purchasing",
  "tenant_settings.transfers_returns_updated": "Transfers & returns",
  "tenant_settings.stocktake_updated": "Stocktakes",
  "tenant_settings.alerts_updated": "Alerts & notifications",
  "tenant_settings.approvals_updated": "Approval rules",
  "tenant_settings.insights_updated": "Insights & reports",
  "tenant_settings.security_updated": "Password & security",
};
const TENANT_NOTIFICATION_PERMISSION = "tenant.management";

@Injectable()
export class TenantSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Lazily creates the tenant's settings row on first access — every column has a schema
   *  default, so a fresh row (or a tenant with none yet) always resolves to sane behavior.
   *  `upsert` on the unique tenantId is a single atomic INSERT ... ON CONFLICT DO UPDATE, so
   *  concurrent first-reads for the same tenant can't race into a duplicate-row error. */
  async getSettings(tenantId: string) {
    const settings = await this.prisma.tenantSettings.upsert({
      where: { tenantId },
      create: { tenantId },
      update: {},
    });
    return serializeSettings(settings);
  }

  private async patchDomain(
    tenantId: string,
    actorUserId: string,
    eventName: string,
    data: Prisma.TenantSettingsUncheckedUpdateInput,
  ) {
    const settings = await this.prisma.tenantSettings.upsert({
      where: { tenantId },
      create: { ...data, tenantId } as Prisma.TenantSettingsUncheckedCreateInput,
      update: data,
    });

    await this.audit.log({
      tenantId,
      actorUserId,
      eventName,
      entityName: "tenant_settings",
      entityId: settings.id,
      payload: data as Prisma.InputJsonValue,
    });

    await this.notifications.notifyByPermission(
      tenantId,
      TENANT_NOTIFICATION_PERMISSION,
      NotificationCategory.system,
      {
        title: `${SETTINGS_SECTION_LABELS[eventName] ?? "Tenant"} settings were updated`,
        actionHref: "/settings",
      },
      actorUserId,
    );

    return serializeSettings(settings);
  }

  updateDashboard(tenantId: string, actorUserId: string, dto: UpdateDashboardSettingsDto) {
    return this.patchDomain(tenantId, actorUserId, "tenant_settings.dashboard_updated", dto);
  }

  updatePos(tenantId: string, actorUserId: string, dto: UpdatePosSettingsDto) {
    return this.patchDomain(tenantId, actorUserId, "tenant_settings.pos_updated", dto);
  }

  updateReceipt(tenantId: string, actorUserId: string, dto: UpdateReceiptSettingsDto) {
    return this.patchDomain(tenantId, actorUserId, "tenant_settings.receipt_updated", dto);
  }

  updateProductDisplay(
    tenantId: string,
    actorUserId: string,
    dto: UpdateProductDisplaySettingsDto,
  ) {
    return this.patchDomain(tenantId, actorUserId, "tenant_settings.product_display_updated", dto);
  }

  updateTax(tenantId: string, actorUserId: string, dto: UpdateTaxSettingsDto) {
    return this.patchDomain(tenantId, actorUserId, "tenant_settings.tax_updated", dto);
  }

  updateInventory(tenantId: string, actorUserId: string, dto: UpdateInventorySettingsDto) {
    return this.patchDomain(tenantId, actorUserId, "tenant_settings.inventory_updated", {
      ...dto,
      // Regulatory/stock-integrity invariants are policy, not tenant preferences.
      blockExpiredBatchSalesAtPos: true,
      allowNegativeStock: false,
    });
  }

  updatePrescriptions(tenantId: string, actorUserId: string, dto: UpdatePrescriptionSettingsDto) {
    return this.patchDomain(tenantId, actorUserId, "tenant_settings.prescriptions_updated", dto);
  }

  updatePurchasing(tenantId: string, actorUserId: string, dto: UpdatePurchasingSettingsDto) {
    return this.patchDomain(tenantId, actorUserId, "tenant_settings.purchasing_updated", dto);
  }

  updateTransfersReturns(
    tenantId: string,
    actorUserId: string,
    dto: UpdateTransfersReturnsSettingsDto,
  ) {
    return this.patchDomain(
      tenantId,
      actorUserId,
      "tenant_settings.transfers_returns_updated",
      dto,
    );
  }

  updateStocktake(tenantId: string, actorUserId: string, dto: UpdateStocktakeSettingsDto) {
    return this.patchDomain(tenantId, actorUserId, "tenant_settings.stocktake_updated", dto);
  }

  updateAlerts(tenantId: string, actorUserId: string, dto: UpdateAlertsSettingsDto) {
    return this.patchDomain(tenantId, actorUserId, "tenant_settings.alerts_updated", dto);
  }

  async updateApprovals(tenantId: string, actorUserId: string, dto: UpdateApprovalsSettingsDto) {
    if (dto.selfApprovalRoleKeys !== undefined) {
      const keys = [...new Set(dto.selfApprovalRoleKeys.map((key) => key.trim()).filter(Boolean))];
      const roles = await this.prisma.role.findMany({
        where: { tenantId, key: { in: keys } },
        select: { key: true },
      });
      const known = new Set(roles.map((role) => role.key));
      const unknown = keys.filter((key) => !known.has(key));
      if (unknown.length > 0) {
        throw new BadRequestException(`Unknown role: ${unknown.join(", ")}`);
      }
      dto = { ...dto, selfApprovalRoleKeys: keys };
    }
    return this.patchDomain(tenantId, actorUserId, "tenant_settings.approvals_updated", dto);
  }

  /** Every role in the tenant, for choosing who may approve their own requests. */
  async approvalRoleOptions(tenantId: string) {
    const roles = await this.prisma.role.findMany({
      where: { tenantId },
      select: { key: true, name: true, isSystem: true },
      orderBy: [{ isSystem: "desc" }, { name: "asc" }],
    });
    const builtInOrder = ["owner", "manager", "pharmacist", "inventory_clerk", "cashier"];
    return roles.sort((a, b) => {
      const ai = builtInOrder.indexOf(a.key);
      const bi = builtInOrder.indexOf(b.key);
      if (ai !== -1 || bi !== -1) return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
      return a.name.localeCompare(b.name);
    });
  }

  updateInsights(tenantId: string, actorUserId: string, dto: UpdateInsightsSettingsDto) {
    return this.patchDomain(tenantId, actorUserId, "tenant_settings.insights_updated", dto);
  }

  updateSecurity(tenantId: string, actorUserId: string, dto: UpdateSecuritySettingsDto) {
    return this.patchDomain(tenantId, actorUserId, "tenant_settings.security_updated", {
      ...dto,
      passwordRequireNumberOrSymbol: false,
      passwordExpiryDays: 0,
    });
  }
}

/** Prisma's Decimal doesn't serialize to a plain JSON number on its own — convert every
 *  Decimal column explicitly, same as `tenant.controller.ts`'s profitability-target routes do. */
function serializeSettings(settings: TenantSettings) {
  // Counter alert recipients have their own endpoint and permission check; this read is open.
  const { counterAlertPolicy: _alerts, counterAlertPolicyVersion: _alertsVersion, ...rest } =
    settings;
  return {
    ...rest,
    posMaxDiscountPercent: Number(settings.posMaxDiscountPercent),
    vatRatePercent: settings.vatRatePercent == null ? null : Number(settings.vatRatePercent),
    stocktakeVarianceTolerancePercent: Number(settings.stocktakeVarianceTolerancePercent),
    goodsReceiptOverTolerancePercent: Number(settings.goodsReceiptOverTolerancePercent),
    purchasePriceVarianceTolerancePercent: Number(settings.purchasePriceVarianceTolerancePercent),
    approvalRequiredPurchaseOrderThreshold:
      settings.approvalRequiredPurchaseOrderThreshold == null
        ? null
        : Number(settings.approvalRequiredPurchaseOrderThreshold),
    approvalRequiredReturnThreshold:
      settings.approvalRequiredReturnThreshold == null
        ? null
        : Number(settings.approvalRequiredReturnThreshold),
    approvalRequiredWriteOffThreshold:
      settings.approvalRequiredWriteOffThreshold == null
        ? null
        : Number(settings.approvalRequiredWriteOffThreshold),
  };
}
