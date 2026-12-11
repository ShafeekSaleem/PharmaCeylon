import { BadRequestException, Body, Controller, Delete, Get, Headers, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Put, Query } from "@nestjs/common";
import { ApiHeader, ApiOperation, ApiTags } from "@nestjs/swagger";
import { CounterRoute } from "../security/decorators/counter-route.decorator";
import { CurrentUser } from "../security/decorators/current-user.decorator";
import { RequireBranchId } from "../security/decorators/require-branch.decorator";
import { RequirePermission } from "../security/decorators/require-permission.decorator";
import { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { AdjustPointsDto, EnrolMemberDto, LeaveProgrammeDto, SetTierOverrideDto } from "./dto/loyalty-member.dto";
import { RequestRedemptionCodeDto, VerifyRedemptionCodeDto } from "./dto/loyalty-redemption.dto";
import { LoyaltyMembersService } from "./loyalty-members.service";
import { LoyaltyRedemptionService } from "./loyalty-redemption.service";

/** C1 #397: one customer's membership, from the customer page and the counter. */
@ApiTags("loyalty")
@Controller("customers/:customerId/loyalty")
export class CustomerLoyaltyController {
  constructor(
    private readonly members: LoyaltyMembersService,
    private readonly redemption: LoyaltyRedemptionService,
  ) {}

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

  @ApiOperation({ summary: "The member's tier changes, newest first" })
  @RequirePermission("loyalty.view")
  @Get("tier-history")
  tierHistory(@CurrentUser() user: RequestUser, @Param("customerId", ParseUUIDPipe) customerId: string) {
    return this.members.tierHistory(user.tenantId, customerId);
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

  @ApiOperation({ summary: "Text the member a one-time code to spend points at this counter" })
  @ApiHeader({ name: "x-terminal-session", required: false, description: "The caller's open staff session at the counter" })
  @RequirePermission("loyalty.redeem")
  @CounterRoute()
  @Post("redemption-codes")
  requestCode(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("customerId", ParseUUIDPipe) customerId: string,
    @Headers("x-terminal-session") terminalSession: string | undefined,
    @Body() dto: RequestRedemptionCodeDto,
  ) {
    return this.redemption.requestCode(user, branchId, customerId, {
      points: dto.points,
      terminalSession: validSession(terminalSession),
    });
  }

  @ApiOperation({ summary: "Check the code the customer reads out; wrong tries count toward the lock" })
  @ApiHeader({ name: "x-terminal-session", required: false, description: "The caller's open staff session at the counter" })
  @RequirePermission("loyalty.redeem")
  @CounterRoute()
  @HttpCode(HttpStatus.OK)
  @Post("redemption-codes/:codeId/verify")
  verifyCode(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("customerId", ParseUUIDPipe) customerId: string,
    @Param("codeId", ParseUUIDPipe) codeId: string,
    @Headers("x-terminal-session") terminalSession: string | undefined,
    @Body() dto: VerifyRedemptionCodeDto,
  ) {
    return this.redemption.verifyCode(user, branchId, customerId, codeId, {
      code: dto.code,
      terminalSession: validSession(terminalSession),
    });
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function validSession(value: string | undefined) {
  if (value === undefined) return undefined;
  if (!UUID.test(value)) throw new BadRequestException("x-terminal-session must be a staff session id");
  return value;
}
