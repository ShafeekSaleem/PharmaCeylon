import { Module } from "@nestjs/common";
import { MobileReleaseController } from "./mobile-release.controller";

/** M2 #398: server pieces that exist only for the owner and manager phone app. */
@Module({
  controllers: [MobileReleaseController],
})
export class MobileModule {}
