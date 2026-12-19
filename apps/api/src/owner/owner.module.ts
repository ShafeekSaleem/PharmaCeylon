import { Module } from "@nestjs/common";
import { ApprovalCoverModule } from "./cover/cover.module";

/**
 * Phone app plan, Phase 3 (Dec 19): the owner features the phone reaches from "For owners" on
 * Today. Each feature is its own module, listed here in one slot each so they can be added in
 * any order. None of them sells, dispenses, receives or moves stock (D6), and nothing they push
 * names an amount (D5).
 */
@Module({
  imports: [
    // digest

    // payments

    // cash

    // team

    // sales

    // targets

    // expiry

    ApprovalCoverModule,

  ],
})
export class OwnerModule {}
