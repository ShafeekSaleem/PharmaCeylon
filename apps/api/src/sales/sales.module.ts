import { TerminalsModule } from "../terminals/terminals.module";
import { Module } from "@nestjs/common";
import { CatalogModule } from "../catalog/catalog.module";
import { HeldSalesService } from "./held-sales.service";
import { ApproverCoSignService } from "./approver-cosign.service";
import { PharmacistApprovalService } from "./pharmacist-approval.service";
import { PosService } from "./pos.service";
import { RefundRequestsController } from "./refund-requests.controller";
import { SalesQueuesController } from "./sales-queues.controller";
import { RefundRequestsService } from "./refund-requests.service";
import { SalesQueuesService } from "./sales-queues.service";
import { SalesRecoveryResolutionService } from "./sales-recovery-resolution.service";
import { SaleReadService } from "./sale-read.service";
import { SaleActivityService } from "./sale-activity.service";
import { SaleBatchTraceService } from "./sale-batch-trace.service";
import { SaleVoidService } from "./sale-void.service";
import { SalesController } from "./sales.controller";
import { SalesService } from "./sales.service";
import { CheckoutResolutionService } from "./checkout-resolution.service";
import { SetupModule } from "../setup/setup.module";
import { OperationalAuthorizationModule } from "../security/operational-authorization.module";
import { ClinicalModule } from "../clinical/clinical.module";
import { LoyaltyModule } from "../loyalty/loyalty.module";

@Module({
  imports: [CatalogModule, SetupModule, OperationalAuthorizationModule, TerminalsModule, ClinicalModule, LoyaltyModule],
  // Refund requests first: `/sales/refund-requests` must not reach `GET /sales/:id`.
  controllers: [RefundRequestsController, SalesQueuesController, SalesController],
  providers: [
    SalesService,
    CheckoutResolutionService,
    PosService,
    SaleReadService,
    SaleActivityService,
    SaleBatchTraceService,
    SaleVoidService,
    HeldSalesService,
    PharmacistApprovalService,
    ApproverCoSignService,
    RefundRequestsService,
    SalesQueuesService,
    SalesRecoveryResolutionService,
  ],
  exports: [SaleReadService, RefundRequestsService, SaleVoidService, PharmacistApprovalService],
})
export class SalesModule {}
