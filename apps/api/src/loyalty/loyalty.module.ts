import { Module } from "@nestjs/common";
import { LoyaltyEarningService } from "./loyalty-earning.service";
import { LoyaltyJobsService } from "./loyalty-jobs.service";
import { LoyaltyService } from "./loyalty.service";

/**
 * C1 #397: customer loyalty. The ledger (`LoyaltyService`), points on sales and the tier rules
 * (`LoyaltyEarningService`) and the scheduled housekeeping. Endpoints arrive with the API phase.
 */
@Module({
  providers: [LoyaltyService, LoyaltyEarningService, LoyaltyJobsService],
  exports: [LoyaltyService, LoyaltyEarningService],
})
export class LoyaltyModule {}
