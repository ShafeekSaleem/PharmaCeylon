import { Module } from "@nestjs/common";
import { LoyaltyModule } from "../loyalty/loyalty.module";
import { OperationalAuthorizationModule } from "../security/operational-authorization.module";
import { TerminalsModule } from "../terminals/terminals.module";
import { JournalReviewsController } from "./journal-reviews.controller";
import { JournalReviewsService } from "./journal-reviews.service";

/** P5 #51 slice 4: review and settlement of refused offline journal entries (remote). */
@Module({
  // C1 #397 phase 5b: settling an offline sale gives the member's points.
  imports: [OperationalAuthorizationModule, TerminalsModule, LoyaltyModule],
  controllers: [JournalReviewsController],
  providers: [JournalReviewsService],
})
export class JournalReviewsModule {}
