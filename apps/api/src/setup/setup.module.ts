import { Module } from "@nestjs/common";
import { ProductsModule } from "../products/products.module";
import { SetupController } from "./setup.controller";
import { SetupReadinessService } from "./setup-readiness.service";
import { SalesReviewService } from "./sales-review.service";
import { LicenceTaskSource } from "./licence-task.source";
import { READINESS_TASK_SOURCES } from "./readiness-task-source";

@Module({
  imports: [ProductsModule],
  controllers: [SetupController],
  providers: [
    SetupReadinessService,
    SalesReviewService,
    LicenceTaskSource,
    // OB1 A3: every task source, in one list. Add a module's source here.
    {
      provide: READINESS_TASK_SOURCES,
      useFactory: (...sources: LicenceTaskSource[]) => sources,
      inject: [LicenceTaskSource],
    },
  ],
  exports: [SetupReadinessService],
})
export class SetupModule {}
