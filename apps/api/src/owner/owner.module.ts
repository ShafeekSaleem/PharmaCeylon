import { Module } from "@nestjs/common";
import { ApprovalCoverModule } from "./cover/cover.module";
import { OwnerCashModule } from "./cash/cash.module";
import { OwnerDigestModule } from "./digest/digest.module";
import { OwnerExpiryModule } from "./expiry/expiry.module";
import { OwnerPaymentsModule } from "./payments/payments.module";
import { OwnerTargetsModule } from "./targets/targets.module";
import { OwnerTeamModule } from "./team/team.module";
import { OwnerWeeklyModule } from "./weekly/weekly.module";

/**
 * Phone app plan, Phase 3 (Dec 19): the owner features the phone reaches from "For owners" on
 * Today. Each feature is its own module, listed here in one slot each so they can be added in
 * any order. None of them sells, dispenses, receives or moves stock (D6), and nothing they push
 * names an amount (D5).
 */
@Module({
  imports: [
    OwnerDigestModule,

    OwnerPaymentsModule,

    OwnerCashModule,

    OwnerTeamModule,

    // sales

    OwnerTargetsModule,

    OwnerWeeklyModule,

    OwnerExpiryModule,

    ApprovalCoverModule,

  ],
})
export class OwnerModule {}
