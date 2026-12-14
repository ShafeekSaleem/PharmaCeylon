import { Module } from "@nestjs/common";
import { LoyaltyModule } from "../loyalty/loyalty.module";
import { CustomerImportController } from "./customer-import.controller";
import { DataImportService } from "./data-import.service";
import { SupplierImportController } from "./supplier-import.controller";

@Module({
  imports: [LoyaltyModule],
  controllers: [SupplierImportController, CustomerImportController],
  providers: [DataImportService],
})
export class DataImportModule {}
