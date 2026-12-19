import { Module } from "@nestjs/common";
import { OwnerTargetsController } from "./targets.controller";
import { OwnerTargetsService } from "./targets.service";

@Module({
  controllers: [OwnerTargetsController],
  providers: [OwnerTargetsService],
})
export class OwnerTargetsModule {}
