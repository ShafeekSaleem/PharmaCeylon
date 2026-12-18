import { Controller, Get, Query } from "@nestjs/common";
import type { DashboardTodayBranches } from "@pharmaceylon/shared";
import { CurrentUser } from "../security/decorators/current-user.decorator";
import { RequireBranchId } from "../security/decorators/require-branch.decorator";
import { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { TodayBranchesService } from "./today-branches.service";

/** Turns `?branchIds=a,b` (or repeated `branchIds`) into a list; none means every branch. */
export function parseBranchIds(raw: string | string[] | undefined): string[] | undefined {
  if (raw === undefined) return undefined;
  const ids = (Array.isArray(raw) ? raw : [raw])
    .flatMap((value) => value.split(","))
    .map((value) => value.trim())
    .filter(Boolean);
  return ids.length ? ids : undefined;
}

/**
 * Phone app review, Phase 1 item 1. A separate controller and module because it reads counters
 * from TerminalsModule, which (through NotificationsModule) already imports DashboardModule.
 *
 * `x-branch-id` must still be one of the caller's branches, as for `GET /dashboard/work` with
 * `scope=branches`; which parts each branch returns is checked per branch in the service.
 */
@Controller("dashboard")
export class TodayBranchesController {
  constructor(private readonly today: TodayBranchesService) {}

  @Get("today/branches")
  getTodayBranches(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() _branchId: string,
    @Query("branchIds") branchIds?: string | string[],
  ): Promise<DashboardTodayBranches> {
    return this.today.read(user, parseBranchIds(branchIds));
  }
}
