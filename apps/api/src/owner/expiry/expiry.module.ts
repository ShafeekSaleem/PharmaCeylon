import { Module } from "@nestjs/common";
import { OwnerExpiryController } from "./expiry.controller";
import { OwnerExpiryService } from "./expiry.service";

@Module({
  controllers: [OwnerExpiryController],
  providers: [OwnerExpiryService],
})
export class OwnerExpiryModule {}
