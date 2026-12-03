import { Module } from "@nestjs/common";
import { ClinicalModule } from "../clinical/clinical.module";
import { SalesModule } from "../sales/sales.module";
import { CustomersController } from "./customers.controller";
import { CustomersService } from "./customers.service";
import { PrescriptionsController } from "./prescriptions.controller";
import { PrescriptionsService } from "./prescriptions.service";

@Module({
  imports: [SalesModule, ClinicalModule],
  controllers: [CustomersController, PrescriptionsController],
  providers: [CustomersService, PrescriptionsService],
  exports: [CustomersService, PrescriptionsService],
})
export class CustomersModule {}
