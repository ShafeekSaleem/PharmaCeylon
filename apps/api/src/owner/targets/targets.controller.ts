import { Controller, Get } from "@nestjs/common";
import type { OwnerTargets } from "@pharmaceylon/shared";
import { CurrentUser } from "../../security/decorators/current-user.decorator";
import { RequirePermission } from "../../security/decorators/require-permission.decorator";
import type { RequestUser } from "../../security/interfaces/authenticated-request.interface";
import { PickedBranchId } from "../picked-branch.decorator";
import { OwnerTargetsService } from "./targets.service";

/** Phone plan Phase 3 item 5: monthly targets. `sales.view`, checked again at each branch. */
@Controller("owner")
export class OwnerTargetsController {
  constructor(private readonly targets: OwnerTargetsService) {}

  @RequirePermission("sales.view")
  @Get("targets")
  read(
    @CurrentUser() user: RequestUser,
    @PickedBranchId() branchId: string | null,
  ): Promise<OwnerTargets> {
    return this.targets.read(user, branchId);
  }
}
