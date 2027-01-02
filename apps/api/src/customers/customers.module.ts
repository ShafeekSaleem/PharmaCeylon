import { Module } from "@nestjs/common";
import { ClinicalModule } from "../clinical/clinical.module";
import { LoyaltyModule } from "../loyalty/loyalty.module";
import { SalesModule } from "../sales/sales.module";
import { TerminalsModule } from "../terminals/terminals.module";
import { CustomersController } from "./customers.controller";
import { CustomerPaymentsService } from "./customer-payments.service";
import { CustomersService } from "./customers.service";
import { PrescriptionsController } from "./prescriptions.controller";
import { PrescriptionLifecycleService } from "./prescription-lifecycle.service";
import { PrescriptionRecordService } from "./prescription-record.service";
import { PrescriptionsService } from "./prescriptions.service";

@Module({
  imports: [SalesModule, ClinicalModule, TerminalsModule, LoyaltyModule],
  controllers: [CustomersController, PrescriptionsController],
  providers: [
    CustomersService,
    CustomerPaymentsService,
    PrescriptionsService,
    PrescriptionRecordService,
    PrescriptionLifecycleService,
  ],
  exports: [CustomersService, CustomerPaymentsService, PrescriptionsService, PrescriptionLifecycleService],
})
export class CustomersModule {}
