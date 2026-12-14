import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { CatalogModule } from "../catalog/catalog.module";
import { StockModule } from "../inventory/stock/stock.module";
import { PracticeController } from "./practice.controller";
import { PracticeService } from "./practice.service";

/** OB1 D2: the practice pharmacy, a sample workspace for trying things safely. */
@Module({
  imports: [AuthModule, CatalogModule, StockModule],
  controllers: [PracticeController],
  providers: [PracticeService],
})
export class PracticeModule {}
