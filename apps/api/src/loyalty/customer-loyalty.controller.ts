import { Body, Controller, Delete, Get, Headers, Param, ParseUUIDPipe, Post, Put, Query } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { CounterRoute } from "../security/decorators/counter-route.decorator";
import { CurrentUser } from "../security/decorators/current-user.decorator";
import { RequirePermission } from "../security/decorators/require-permission.decorator";
import { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { AdjustPointsDto, EnrolMemberDto, LeaveProgrammeDto, SetTierOverrideDto } from "./dto/loyalty-member.dto";
import { LoyaltyMembersService } from "./loyalty-members.service";

/** C1 #397: one customer's membership, from the customer page and the counter. */
@ApiTags("loyalty")
@Controller("customers/:customerId/loyalty")
export class CustomerLoyaltyController {
  constructor(private readonly members: LoyaltyMembersService) {}

  @ApiOperation({ summary: "Tier, points, expiring points, perks and progress to the next tier" })
  @RequirePermission("loyalty.view")
  @CounterRoute()
  @Get()
  get(@CurrentUser() user: RequestUser, @Param("customerId", ParseUUIDPipe) customerId: string) {
    return this.members.forCustomer(user.tenantId, customerId);
  }

  @ApiOperation({ summary: "The member's points history, newest first" })
  @RequirePermission("loyalty.view")
  @Get("ledger")
  ledger(
    @CurrentUser() user: RequestUser,
    @Param("customerId", ParseUUIDPipe) customerId: string,
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
  ) {
    return this.members.ledger(user.tenantId, customerId, {
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
    });
  }

  @ApiOperation({ summary: "Sign the customer up, with their mobile number and consent" })
  @RequirePermission("loyalty.enrol")
  @CounterRoute()
  @Post("enrol")
  enrol(
    @CurrentUser() user: RequestUser,
    @Param("customerId", ParseUUIDPipe) customerId: string,
    @Body() dto: EnrolMemberDto,
  ) {
    return this.members.enrol(user, customerId, dto);
  }

  @ApiOperation({ summary: "The customer leaves: points and tier end, purchase history stays" })
  @RequirePermission("loyalty.enrol")
  @Post("leave")
  leave(
    @CurrentUser() user: RequestUser,
    @Param("customerId", ParseUUIDPipe) customerId: string,
    @Body() dto: LeaveProgrammeDto,
  ) {
    return this.members.leave(user, customerId, dto);
  }

  @ApiOperation({
    summary: "Add or remove points with a reason",
    description:
      "Needs a requestId in the body or an Idempotency-Key header: a retry with the same key returns the first result, and the same key with other points or another reason is refused.",
  })
  @RequirePermission("loyalty.adjust")
  @Post("adjustments")
  adjust(
    @CurrentUser() user: RequestUser,
    @Param("customerId", ParseUUIDPipe) customerId: string,
    @Body() dto: AdjustPointsDto,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
  ) {
    return this.members.adjust(user, customerId, dto, new Date(), idempotencyKey);
  }

  @ApiOperation({ summary: "Owner only: set the member's tier by hand, with a reason and end date" })
  @RequirePermission("loyalty.configure")
  @Put("tier-override")
  setOverride(
    @CurrentUser() user: RequestUser,
    @Param("customerId", ParseUUIDPipe) customerId: string,
    @Body() dto: SetTierOverrideDto,
  ) {
    return this.members.setOverride(user, customerId, dto);
  }

  @ApiOperation({ summary: "Owner only: end a hand-set tier early" })
  @RequirePermission("loyalty.configure")
  @Delete("tier-override")
  clearOverride(@CurrentUser() user: RequestUser, @Param("customerId", ParseUUIDPipe) customerId: string) {
    return this.members.clearOverride(user, customerId);
  }
}
