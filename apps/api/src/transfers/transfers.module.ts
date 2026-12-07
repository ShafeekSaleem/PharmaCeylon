import { Module } from "@nestjs/common";
import { NotificationsModule } from "../notifications/notifications.module";
import { OperationalAuthorizationModule } from "../security/operational-authorization.module";
import { StockRequestsController } from "./stock-requests/stock-requests.controller";
import { StockRequestsService } from "./stock-requests/stock-requests.service";
import { TransfersController } from "./transfers.controller";
import { TransfersService } from "./transfers.service";

@Module({
  imports: [OperationalAuthorizationModule, NotificationsModule],
  controllers: [TransfersController, StockRequestsController],
  providers: [TransfersService, StockRequestsService],
  exports: [TransfersService],
})
export class TransfersModule {}
