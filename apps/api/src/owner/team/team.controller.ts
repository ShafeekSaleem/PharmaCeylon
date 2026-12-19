import { Controller, Get } from "@nestjs/common";
import type { OwnerTeam } from "@pharmaceylon/shared";
import { CurrentUser } from "../../security/decorators/current-user.decorator";
import { RequirePermission } from "../../security/decorators/require-permission.decorator";
import type { RequestUser } from "../../security/interfaces/authenticated-request.interface";
import { PickedBranchId } from "../picked-branch.decorator";
import { OwnerTeamService } from "./team.service";

/** Phone plan Phase 3 item 3. `users.view` as the web's Users page; checked per branch too. */
@Controller("owner")
export class OwnerTeamController {
  constructor(private readonly team: OwnerTeamService) {}

  @RequirePermission("users.view")
  @Get("team")
  read(
    @CurrentUser() user: RequestUser,
    @PickedBranchId() branchId: string | null,
  ): Promise<OwnerTeam> {
    return this.team.read(user, branchId);
  }
}
