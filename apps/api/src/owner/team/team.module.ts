import { Module } from "@nestjs/common";
import { OwnerTeamController } from "./team.controller";
import { OwnerTeamService } from "./team.service";

@Module({
  controllers: [OwnerTeamController],
  providers: [OwnerTeamService],
})
export class OwnerTeamModule {}
