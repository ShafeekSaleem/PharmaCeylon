import { BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Put, Query } from "@nestjs/common";
import { CurrentUser } from "../security/decorators/current-user.decorator";
import { RequirePermission } from "../security/decorators/require-permission.decorator";
import { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { UpdateQuickKeysDto } from "./dto/quick-keys.dto";
import { QuickKeysService } from "./quick-keys.service";

/** Settings → Quick keys (UI1 #205, decision 2). Reads follow the branch list; writes follow
 *  PATCH /tenant/branches/:branchId, with the per-branch manager rule in QuickKeysService.
 *  Counters receive the list with GET /sales/pos/catalog. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Controller("tenant/branches/:branchId/quick-keys")
export class QuickKeysController {
  constructor(private readonly quickKeys: QuickKeysService) {}

  @RequirePermission("tenant.branches_view")
  @Get()
  get(
    @CurrentUser() user: RequestUser,
    @Param("branchId", ParseUUIDPipe) branchId: string,
    /** Comma-separated product ids: describe this unsaved list instead of the saved one. */
    @Query("draft") draft?: string,
  ) {
    const ids = draft === undefined ? undefined : draft.split(",").filter(Boolean);
    if (ids?.some((id) => !UUID.test(id))) throw new BadRequestException("draft must list product ids");
    return this.quickKeys.get(user.tenantId, branchId, ids);
  }

  /** OB1 C4: starter keys for a branch that has none yet (or room for more). Nothing is saved. */
  @RequirePermission("tenant.branches_view")
  @Get("suggested")
  suggested(
    @CurrentUser() user: RequestUser,
    @Param("branchId", ParseUUIDPipe) branchId: string,
  ) {
    return this.quickKeys.suggest(user.tenantId, branchId);
  }

  @RequirePermission("tenant.branches_manage")
  @Put()
  update(
    @CurrentUser() user: RequestUser,
    @Param("branchId", ParseUUIDPipe) branchId: string,
    @Body() dto: UpdateQuickKeysDto,
  ) {
    return this.quickKeys.update(user, branchId, dto);
  }
}
