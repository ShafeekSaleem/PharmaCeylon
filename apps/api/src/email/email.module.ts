import { Global, Module } from "@nestjs/common";
import { EmailOutboxService } from "./email-outbox.service";

/** The email outbox, available to every module that sends pharmacy email. */
@Global()
@Module({
  providers: [EmailOutboxService],
  exports: [EmailOutboxService],
})
export class EmailModule {}
