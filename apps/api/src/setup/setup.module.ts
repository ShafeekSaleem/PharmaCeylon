import { Module } from "@nestjs/common";
import { ProductsModule } from "../products/products.module";
import { GoLiveService } from "./go-live.service";
import { SetupController } from "./setup.controller";
import { FirstStepsController } from "./first-steps.controller";
import { FirstStepsService } from "./first-steps.service";
import { SetupReadinessService } from "./setup-readiness.service";
import { SalesReviewService } from "./sales-review.service";
import { LicenceTaskSource } from "./licence-task.source";
import { TeamSetupService } from "./team.service";
import { TeamTaskSource } from "./team-task.source";
import { ImportTaskSource } from "./import-task.source";
import { QuickKeysTaskSource } from "./quick-keys-task.source";
import { READINESS_TASK_SOURCES } from "./readiness-task-source";

@Module({
  imports: [ProductsModule],
  controllers: [SetupController, FirstStepsController],
  providers: [
    SetupReadinessService,
    GoLiveService,
    SalesReviewService,
    FirstStepsService,
    LicenceTaskSource,
    TeamSetupService,
    TeamTaskSource,
    ImportTaskSource,
    QuickKeysTaskSource,
    // OB1 A3: every task source, in one list. Add a module's source here.
    {
      provide: READINESS_TASK_SOURCES,
      useFactory: (
        ...sources: Array<
          | LicenceTaskSource
          | TeamTaskSource
          | ImportTaskSource
          | QuickKeysTaskSource
        >
      ) => sources,
      inject: [
        LicenceTaskSource,
        TeamTaskSource,
        ImportTaskSource,
        QuickKeysTaskSource,
      ],
    },
  ],
  exports: [SetupReadinessService],
})
export class SetupModule {}
