import { Module } from "@nestjs/common";
import { LoyaltyService } from "./loyalty.service";

/** C1 #397: customer loyalty. Endpoints arrive with the API phase; this holds the ledger. */
@Module({
  providers: [LoyaltyService],
  exports: [LoyaltyService],
})
export class LoyaltyModule {}
