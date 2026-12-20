import { Controller, Get, Query } from "@nestjs/common";
import type { OwnerWeekly } from "@pharmaceylon/shared";
import { CurrentUser } from "../../security/decorators/current-user.decorator";
import { RequirePermission } from "../../security/decorators/require-permission.decorator";
import type { RequestUser } from "../../security/interfaces/authenticated-request.interface";
import { PickedBranchId } from "../picked-branch.decorator";
import { OwnerWeeklyService } from "./weekly.service";

/** Phone plan Phase 4 item 3: the weekly report. `reports.view`, checked again at each branch. */
@Controller("owner")
export class OwnerWeeklyController {
  constructor(private readonly weekly: OwnerWeeklyService) {}

  @RequirePermission("reports.view")
  @Get("weekly")
  read(
    @CurrentUser() user: RequestUser,
    @PickedBranchId() branchId: string | null,
    @Query("week") week?: string,
  ): Promise<OwnerWeekly> {
    return this.weekly.read(user, branchId, week || undefined);
  }
}
