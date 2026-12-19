import { Module } from "@nestjs/common";
import { OwnerDigestController } from "./digest.controller";
import { OwnerDigestSchedulerService } from "./digest-scheduler.service";
import { OwnerDigestService } from "./digest.service";

@Module({
  controllers: [OwnerDigestController],
  providers: [OwnerDigestService, OwnerDigestSchedulerService],
})
export class OwnerDigestModule {}
