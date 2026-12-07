import { Body, Controller, Get, Param, ParseUUIDPipe, Put } from "@nestjs/common";
import { CurrentUser } from "../security/decorators/current-user.decorator";
import { RequirePermission } from "../security/decorators/require-permission.decorator";
import { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { UpdateQuickKeysDto } from "./dto/quick-keys.dto";
import { QuickKeysService } from "./quick-keys.service";

/** Settings → Quick keys (UI1 #205, decision 2). Reads follow the branch list; writes follow
 *  PATCH /tenant/branches/:branchId, with the per-branch manager rule in QuickKeysService.
 *  Counters receive the list with GET /sales/pos/catalog. */
@Controller("tenant/branches/:branchId/quick-keys")
export class QuickKeysController {
  constructor(private readonly quickKeys: QuickKeysService) {}

  @RequirePermission("tenant.branches_view")
  @Get()
  get(@CurrentUser() user: RequestUser, @Param("branchId", ParseUUIDPipe) branchId: string) {
    return this.quickKeys.get(user.tenantId, branchId);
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
