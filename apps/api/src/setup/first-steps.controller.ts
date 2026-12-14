import { Body, Controller, Get, Post } from "@nestjs/common";
import { CurrentUser } from "../security/decorators/current-user.decorator";
import { RequireBranchId } from "../security/decorators/require-branch.decorator";
import { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { FirstStepSeenDto, FirstStepsHiddenDto } from "./dto/first-steps.dto";
import { FirstStepsService } from "./first-steps.service";

/**
 * OB1 B5: everyone's own first steps at the selected branch. Only the caller's own list, so no
 * permission beyond being signed in; owners get `null` and keep Get started.
 */
@Controller("setup/first-steps")
export class FirstStepsController {
  constructor(private readonly steps: FirstStepsService) {}

  @Get()
  async get(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
  ) {
    return {
      steps: await this.steps.get(user.tenantId, branchId, user.userId),
    };
  }

  @Post("seen")
  async seen(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Body() dto: FirstStepSeenDto,
  ) {
    return {
      steps: await this.steps.markSeen(
        user.tenantId,
        branchId,
        user.userId,
        dto.key,
      ),
    };
  }

  @Post("hidden")
  async hidden(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Body() dto: FirstStepsHiddenDto,
  ) {
    return {
      steps: await this.steps.setHidden(
        user.tenantId,
        branchId,
        user.userId,
        dto.hidden,
      ),
    };
  }
}
