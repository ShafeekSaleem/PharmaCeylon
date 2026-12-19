import { Controller, Get, Query } from "@nestjs/common";
import type { OwnerCashByCounter } from "@pharmaceylon/shared";
import { CurrentUser } from "../../security/decorators/current-user.decorator";
import { RequirePermission } from "../../security/decorators/require-permission.decorator";
import type { RequestUser } from "../../security/interfaces/authenticated-request.interface";
import { PickedBranchId } from "../picked-branch.decorator";
import { OwnerCashService } from "./cash.service";

/** Phone plan Phase 3 item 2: cash by counter. `tenant.management` as the web's Counters page
 *  asks; the service checks it again at each branch. */
@Controller("owner")
export class OwnerCashController {
  constructor(private readonly cash: OwnerCashService) {}

  @RequirePermission("tenant.management")
  @Get("cash")
  read(
    @CurrentUser() user: RequestUser,
    @PickedBranchId() branchId: string | null,
    @Query("date") date?: string,
  ): Promise<OwnerCashByCounter> {
    return this.cash.read(user, branchId, date || undefined);
  }
}
