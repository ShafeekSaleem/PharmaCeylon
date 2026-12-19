import { Module } from "@nestjs/common";
import { TerminalsModule } from "../../terminals/terminals.module";
import { OwnerCashController } from "./cash.controller";
import { OwnerCashService } from "./cash.service";

@Module({
  imports: [TerminalsModule],
  controllers: [OwnerCashController],
  providers: [OwnerCashService],
})
export class OwnerCashModule {}
