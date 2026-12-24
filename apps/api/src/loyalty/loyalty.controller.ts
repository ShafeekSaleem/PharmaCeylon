import { Body, Controller, Get, Put, Query } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { CounterRoute } from "../security/decorators/counter-route.decorator";
import { CurrentUser } from "../security/decorators/current-user.decorator";
import { RequirePermission } from "../security/decorators/require-permission.decorator";
import { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { LoyaltySettingsDto } from "./dto/loyalty-settings.dto";
import { LoyaltyMembersService } from "./loyalty-members.service";

/** C1 #397: Settings › Rewards, the directory's tier badges and the loyalty report. */
@ApiTags("loyalty")
@Controller("loyalty")
export class LoyaltyController {
  constructor(private readonly members: LoyaltyMembersService) {}

  @ApiOperation({ summary: "The programme and its tiers, as Settings › Rewards shows them" })
  @RequirePermission("loyalty.view")
  @Get("settings")
  getSettings(@CurrentUser() user: RequestUser) {
    return this.members.getSettings(user.tenantId);
  }

  @ApiOperation({ summary: "Save the programme and its tiers" })
  @RequirePermission("loyalty.configure")
  @Put("settings")
  saveSettings(@CurrentUser() user: RequestUser, @Body() dto: LoyaltySettingsDto) {
    return this.members.saveSettings(user, dto);
  }

  @ApiOperation({ summary: "Tier badge and balance for up to 100 customers (comma-separated ids)" })
  @RequirePermission("loyalty.view")
  @CounterRoute()
  @Get("members")
  badges(@CurrentUser() user: RequestUser, @Query("customerIds") customerIds?: string) {
    const ids = (customerIds ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter((id) => /^[0-9a-f-]{36}$/i.test(id));
    return this.members.badges(user.tenantId, ids);
  }

  @ApiOperation({ summary: "How many active members there are, and how many in each tier" })
  @RequirePermission("loyalty.view")
  @Get("members/counts")
  memberCounts(@CurrentUser() user: RequestUser) {
    return this.members.memberCounts(user.tenantId);
  }

  @ApiOperation({ summary: "Members, points and member sales for a period (default the last 30 days)" })
  @RequirePermission("reports.view", "loyalty.configure")
  @Get("report")
  report(@CurrentUser() user: RequestUser, @Query("from") from?: string, @Query("to") to?: string) {
    return this.members.report(user.tenantId, { from, to });
  }
}
