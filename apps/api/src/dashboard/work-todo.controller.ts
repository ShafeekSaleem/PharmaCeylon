import { Body, Controller, Delete, Param, ParseUUIDPipe, Post } from "@nestjs/common";
import type { WorkRoutineCreated, WorkTodoCreated, WorkTodoDoneResult } from "@pharmaceylon/shared";
import { NotificationsService } from "../notifications/notifications.service";
import { CurrentUser } from "../security/decorators/current-user.decorator";
import { RequireBranchId } from "../security/decorators/require-branch.decorator";
import { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { CreateWorkRoutineDto, CreateWorkTodoDto } from "./dto/work-todo.dto";
import { WorkTodoService } from "./work-todo.service";

/**
 * Phone Work phase 4: to-dos, routines and Mark done. Access is checked in
 * {@link WorkTodoService} (anyone for their own to-do; owners and managers for someone else's and
 * for routines; Mark done for what the caller's own Work list shows). In this module because a
 * to-do given to someone tells them ("New task: ..."), like an assignment.
 */
@Controller("dashboard")
export class WorkTodoController {
  constructor(
    private readonly todos: WorkTodoService,
    private readonly notifications: NotificationsService,
  ) {}

  @Post("work/todos")
  async createTodo(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Body() dto: CreateWorkTodoDto,
  ): Promise<WorkTodoCreated> {
    const { id, itemId, item } = await this.todos.createTodo(user, branchId, dto);
    const to = item?.assignee?.id ?? null;
    // After the write commits; a failed notice never undoes the to-do.
    if (item && to && to !== user.userId) {
      await this.notifications
        .notifyAssigned(user.tenantId, branchId, to, item, user.fullName)
        .catch(() => undefined);
    }
    return { id, itemId };
  }

  @Delete("work/todos/:id")
  cancelTodo(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", new ParseUUIDPipe()) id: string,
  ) {
    return this.todos.cancelTodo(user, branchId, id);
  }

  @Post("work/routines")
  createRoutine(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Body() dto: CreateWorkRoutineDto,
  ): Promise<WorkRoutineCreated> {
    return this.todos.createRoutine(user, branchId, dto);
  }

  @Delete("work/routines/:id")
  stopRoutine(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", new ParseUUIDPipe()) id: string,
  ) {
    return this.todos.stopRoutine(user, branchId, id);
  }

  @Post("work/:itemId/done")
  markDone(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("itemId") itemId: string,
  ): Promise<WorkTodoDoneResult> {
    return this.todos.markDone(user, branchId, itemId);
  }

  /** The phone's Undo after Mark done. */
  @Delete("work/:itemId/done")
  undoDone(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("itemId") itemId: string,
  ): Promise<WorkTodoDoneResult> {
    return this.todos.undoDone(user, branchId, itemId);
  }
}
