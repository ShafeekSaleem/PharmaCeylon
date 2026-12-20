import { Module } from "@nestjs/common";
import { OwnerWeeklyController } from "./weekly.controller";
import { OwnerWeeklyService } from "./weekly.service";

@Module({
  controllers: [OwnerWeeklyController],
  providers: [OwnerWeeklyService],
})
export class OwnerWeeklyModule {}
