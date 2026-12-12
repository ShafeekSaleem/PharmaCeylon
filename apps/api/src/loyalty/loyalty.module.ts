import { Module } from "@nestjs/common";
import { CustomerLoyaltyController } from "./customer-loyalty.controller";
import { LoyaltyEarningService } from "./loyalty-earning.service";
import { LoyaltyJobsService } from "./loyalty-jobs.service";
import { LoyaltyMembersService } from "./loyalty-members.service";
import { LoyaltyRedemptionService } from "./loyalty-redemption.service";
import { LoyaltyController } from "./loyalty.controller";
import { LoyaltyService } from "./loyalty.service";
import { LOYALTY_SMS_SENDERS } from "./sms/loyalty-sms";

/**
 * C1 #397: customer loyalty. The ledger (`LoyaltyService`), points on sales and the tier rules
 * (`LoyaltyEarningService`), membership, settings and the report (`LoyaltyMembersService`), and
 * the scheduled housekeeping. Spending points (`LoyaltyRedemptionService`) needs an SMS provider
 * listed under `LOYALTY_SMS_SENDERS`; none is until the pharmacy picks one.
 */
@Module({
  controllers: [CustomerLoyaltyController, LoyaltyController],
  providers: [
    LoyaltyService,
    LoyaltyEarningService,
    LoyaltyMembersService,
    LoyaltyRedemptionService,
    LoyaltyJobsService,
    { provide: LOYALTY_SMS_SENDERS, useValue: [] },
  ],
  exports: [LoyaltyService, LoyaltyEarningService, LoyaltyRedemptionService],
})
export class LoyaltyModule {}
