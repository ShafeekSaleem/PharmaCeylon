import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from "@nestjs/common";
import type { ApprovalCoverList, ApprovalCoverView } from "@pharmaceylon/shared";
import { CurrentUser } from "../../security/decorators/current-user.decorator";
import { RequirePermission } from "../../security/decorators/require-permission.decorator";
import type { RequestUser } from "../../security/interfaces/authenticated-request.interface";
import { AccessService } from "../../security/access.service";
import { CreateApprovalCoverDto } from "./cover.dto";
import { ApprovalCoverService } from "./cover.service";

/**
 * Phone plan Phase 3 item 6. Reading needs no permission beyond signing in: anyone sees covers
 * they gave or were given. Giving and ending cover need `tenant.approval_rules`, as changing who
 * may approve their own requests does; the service also asks for an owner.
 */
@Controller("owner/approval-cover")
export class ApprovalCoverController {
  constructor(
    private readonly covers: ApprovalCoverService,
    private readonly access: AccessService,
  ) {}

  @Get()
  async list(@CurrentUser() user: RequestUser): Promise<ApprovalCoverList> {
    const actor = await this.access.resolve(user, undefined);
    return this.covers.list(user, actor.has("tenant.approval_rules"));
  }

  @RequirePermission("tenant.approval_rules")
  @Post()
  create(
    @CurrentUser() user: RequestUser,
    @Body() dto: CreateApprovalCoverDto,
  ): Promise<ApprovalCoverView> {
    return this.covers.create(user, dto);
  }

  @RequirePermission("tenant.approval_rules")
  @Post(":id/end")
  end(
    @CurrentUser() user: RequestUser,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<ApprovalCoverView> {
    return this.covers.end(user, id);
  }
}
