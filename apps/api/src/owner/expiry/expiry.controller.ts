import { Controller, Get } from "@nestjs/common";
import type { OwnerExpiryRisk } from "@pharmaceylon/shared";
import { CurrentUser } from "../../security/decorators/current-user.decorator";
import { RequirePermission } from "../../security/decorators/require-permission.decorator";
import type { RequestUser } from "../../security/interfaces/authenticated-request.interface";
import { PickedBranchId } from "../picked-branch.decorator";
import { OwnerExpiryService } from "./expiry.service";

/** Phone plan Phase 3 item 5: expiry money at risk. `inventory.view`, checked per branch too. */
@Controller("owner")
export class OwnerExpiryController {
  constructor(private readonly expiry: OwnerExpiryService) {}

  @RequirePermission("inventory.view")
  @Get("expiry-risk")
  read(
    @CurrentUser() user: RequestUser,
    @PickedBranchId() branchId: string | null,
  ): Promise<OwnerExpiryRisk> {
    return this.expiry.read(user, branchId);
  }
}
