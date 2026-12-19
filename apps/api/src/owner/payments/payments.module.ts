import { Module } from "@nestjs/common";
import { OwnerPaymentsController } from "./payments.controller";
import { OwnerPaymentsService } from "./payments.service";

@Module({
  controllers: [OwnerPaymentsController],
  providers: [OwnerPaymentsService],
})
export class OwnerPaymentsModule {}
