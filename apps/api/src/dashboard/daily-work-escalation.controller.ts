import { Body, Controller, Param, Post } from "@nestjs/common";
import { NotificationSeverity } from "@prisma/client";
import type { DailyWorkItem } from "@pharmaceylon/shared";
import {
  escalationEventKey,
  NotificationsService,
  workNotificationCategory,
} from "../notifications/notifications.service";
import { CurrentUser } from "../security/decorators/current-user.decorator";
import { RequireBranchId } from "../security/decorators/require-branch.decorator";
import { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { DailyWorkAssignmentService } from "./daily-work-assignment.service";
import { DailyWorkEscalateDto } from "./dto/daily-work-assignment.dto";

/**
 * W11 #145: Escalate. A separate controller (and module) because it both writes Daily work
 * state and notifies, and NotificationsModule already imports DashboardModule. Like
 * `GET /dashboard/work`, the item lookup applies the caller's own permissions: you can escalate
 * only a task you can see at your active branch.
 */
@Controller("dashboard")
export class DailyWorkEscalationController {
  constructor(
    private readonly workAssignment: DailyWorkAssignmentService,
    private readonly notifications: NotificationsService,
  ) {}

  @Post("work/:itemId/escalate")
  async escalate(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("itemId") itemId: string,
    @Body() dto: DailyWorkEscalateDto,
  ): Promise<DailyWorkItem> {
    const item = await this.workAssignment.escalate(user, branchId, itemId, dto);
    // After the write commits: a failed notice must not undo the escalation, which stays visible
    // in Daily work as an urgent task with its reason.
    await this.notifications
      .notifyByPermission(
        user.tenantId,
        "tenant.management",
        workNotificationCategory(item.category),
        {
          severity: NotificationSeverity.warning,
          title: `Escalated: ${item.title} ${item.reference}`,
          message: `${user.fullName}: ${(item.priorityOverride?.reason ?? dto.reason).trim()}`,
          actionLabel: item.action,
          actionHref: item.href,
          // Same entity as the task's other notices: the document, not the queue row.
          entityType: item.kind.slice(0, item.kind.indexOf(".")),
          entityId: itemId.slice(itemId.indexOf(":") + 1),
          requiresAction: true,
          // N1 review S2: names the task and its stage, so the scan closes this notice once the
          // task is done or moves on (`escalationTask`). The time keeps a later escalation new.
          eventKey: escalationEventKey(item.kind, itemId),
        },
        user.userId,
        { branchId },
      )
      .catch(() => 0);
    return item;
  }
}
