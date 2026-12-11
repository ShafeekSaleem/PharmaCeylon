import { Module } from "@nestjs/common";
import { CustomerLoyaltyController } from "./customer-loyalty.controller";
import { LoyaltyEarningService } from "./loyalty-earning.service";
import { LoyaltyJobsService } from "./loyalty-jobs.service";
import { LoyaltyMembersService } from "./loyalty-members.service";
import { LoyaltyController } from "./loyalty.controller";
import { LoyaltyService } from "./loyalty.service";

/**
 * C1 #397: customer loyalty. The ledger (`LoyaltyService`), points on sales and the tier rules
 * (`LoyaltyEarningService`), membership, settings and the report (`LoyaltyMembersService`), and
 * the scheduled housekeeping.
 */
@Module({
  controllers: [CustomerLoyaltyController, LoyaltyController],
  providers: [LoyaltyService, LoyaltyEarningService, LoyaltyMembersService, LoyaltyJobsService],
  exports: [LoyaltyService, LoyaltyEarningService],
})
export class LoyaltyModule {}
