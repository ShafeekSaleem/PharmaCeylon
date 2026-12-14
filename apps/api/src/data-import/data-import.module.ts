import { Module } from "@nestjs/common";
import { CustomerImportController } from "./customer-import.controller";
import { DataImportService } from "./data-import.service";
import { SupplierImportController } from "./supplier-import.controller";

@Module({
  controllers: [SupplierImportController, CustomerImportController],
  providers: [DataImportService],
})
export class DataImportModule {}
