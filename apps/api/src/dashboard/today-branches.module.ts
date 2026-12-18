import { Module } from "@nestjs/common";
import { TerminalsModule } from "../terminals/terminals.module";
import { DashboardModule } from "./dashboard.module";
import { TodayBranchesController } from "./today-branches.controller";
import { TodayBranchesService } from "./today-branches.service";

@Module({
  imports: [DashboardModule, TerminalsModule],
  controllers: [TodayBranchesController],
  providers: [TodayBranchesService],
})
export class TodayBranchesModule {}
