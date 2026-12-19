import { Module } from "@nestjs/common";
import { ApprovalCoverController } from "./cover.controller";
import { ApprovalCoverService } from "./cover.service";

@Module({
  controllers: [ApprovalCoverController],
  providers: [ApprovalCoverService],
})
export class ApprovalCoverModule {}
