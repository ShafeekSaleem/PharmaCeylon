import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import {
  isWorkTodoKind,
  latestRoutineRun,
  nextRoutineRun,
  normalizeRoutineSchedule,
  parseWorkTodoItemId,
  WORK_TODO_DUE_MAX_MS,
  workTodoItemId,
  type DailyWorkItem,
  type DailyWorkKind,
  type WorkRoutineCreated,
  type WorkTodoCreated,
  type WorkTodoDoneResult,
} from "@pharmaceylon/shared";
import { AuditService } from "../audit/audit.service";
import { businessDateKey, dateKeyToUtc, safeTimeZone } from "../common/business-date.util";
import { PrismaService } from "../prisma/prisma.service";
import { AccessService } from "../security/access.service";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { canManageDailyWorkAssignment } from "./daily-work-access";
import { DailyWorkAssignmentService } from "./daily-work-assignment.service";
import { DailyWorkService } from "./daily-work.service";
import type { CreateWorkRoutineDto, CreateWorkTodoDto } from "./dto/work-todo.dto";

/**
 * Phone Work phase 4 (Daily work plan, 17 Dec 2026): to-dos and routines.
 *
 * - Anyone at the branch may add a to-do for themselves; owners and managers may give one to
 *   someone else, which is the ordinary Daily work assignment (so it shows as theirs, and they get
 *   a "New task" alert).
 * - Routines are a manager's. Their runs are not stored ahead (see `work-todo-sources.ts`); marking
 *   a run done stores a finished `work_todo` row for that day.
 * - Mark done works on any to-do or run the person can see in their own Work list, and can be
 *   undone by whoever marked it, or a manager.
 */
@Injectable()
export class WorkTodoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly work: DailyWorkService,
    private readonly workAssignment: DailyWorkAssignmentService,
    private readonly audit: AuditService,
  ) {}

  async createTodo(
    user: RequestUser,
    branchId: string,
    dto: CreateWorkTodoDto,
  ): Promise<WorkTodoCreated & { item: DailyWorkItem | null }> {
    const title = cleanTitle(dto.title);
    const note = cleanNote(dto.note);
    const dueAt = dto.dueAt ? futureDue(dto.dueAt) : null;
    const assigneeId = dto.assigneeId && dto.assigneeId !== user.userId ? dto.assigneeId : null;
    await this.requireBranch(user, branchId);
    if (assigneeId) {
      await this.assertManager(user, branchId);
      await this.assertEligible(user, branchId, "todo.do", assigneeId);
    }
    const todo = await this.prisma.$transaction(async (tx) => {
      const row = await tx.workTodo.create({
        data: { tenantId: user.tenantId, branchId, title, note, dueAt, createdBy: user.userId },
        select: { id: true },
      });
      await this.audit.log(
        {
          tenantId: user.tenantId,
          branchId,
          actorUserId: user.userId,
          eventName: "work_todo.created",
          entityName: "work_todo",
          entityId: row.id,
          payload: { title, due: dueAt?.toISOString() ?? null, for: assigneeId },
        },
        tx,
      );
      return row;
    });
    const itemId = workTodoItemId(todo.id);
    if (!assigneeId) return { id: todo.id, itemId, item: null };
    try {
      const { item } = await this.workAssignment.assign(user, branchId, itemId, {
        assigneeId,
        expectedVersion: 0,
      });
      return { id: todo.id, itemId, item };
    } catch (error) {
      // Nobody should find a to-do that was meant for someone else sitting with its creator.
      await this.prisma.workTodo.updateMany({
        where: { tenantId: user.tenantId, branchId, id: todo.id, doneAt: null, cancelledAt: null },
        data: { cancelledAt: new Date(), cancelledBy: user.userId },
      });
      throw error;
    }
  }

  /** Takes a to-do off the list for good (whoever added it, or a manager). */
  async cancelTodo(user: RequestUser, branchId: string, todoId: string): Promise<{ id: string }> {
    const todo = await this.prisma.workTodo.findFirst({
      where: { tenantId: user.tenantId, branchId, id: todoId, routineId: null },
      select: { id: true, createdBy: true, doneAt: true, cancelledAt: true, title: true },
    });
    if (!todo || todo.cancelledAt) throw new NotFoundException("To-do not found.");
    if (todo.createdBy !== user.userId) await this.assertManager(user, branchId);
    if (todo.doneAt) throw new ConflictException({ code: "already_done" });
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.workTodo.updateMany({
        where: { tenantId: user.tenantId, branchId, id: todo.id, doneAt: null, cancelledAt: null },
        data: { cancelledAt: new Date(), cancelledBy: user.userId },
      });
      if (count === 0) throw new ConflictException({ code: "already_done" });
      await this.audit.log(
        {
          tenantId: user.tenantId,
          branchId,
          actorUserId: user.userId,
          eventName: "work_todo.cancelled",
          entityName: "work_todo",
          entityId: todo.id,
          payload: { title: todo.title },
        },
        tx,
      );
    });
    return { id: todo.id };
  }

  async createRoutine(
    user: RequestUser,
    branchId: string,
    dto: CreateWorkRoutineDto,
  ): Promise<WorkRoutineCreated> {
    await this.assertManager(user, branchId);
    const title = cleanTitle(dto.title);
    const note = cleanNote(dto.note);
    const schedule = normalizeRoutineSchedule(dto);
    if ("error" in schedule) throw new BadRequestException(schedule.error);
    const assigneeId = dto.assigneeId && dto.assigneeId !== user.userId ? dto.assigneeId : null;
    if (assigneeId) await this.assertEligible(user, branchId, "routine.check", assigneeId);
    const timezone = await this.requireBranch(user, branchId);
    const today = businessDateKey(timezone, new Date());
    const routine = await this.prisma.$transaction(async (tx) => {
      const row = await tx.workRoutine.create({
        data: {
          tenantId: user.tenantId,
          branchId,
          title,
          note,
          assigneeUserId: assigneeId,
          weekdays: schedule.weekdays,
          monthDay: schedule.monthDay,
          startsOn: dateKeyToUtc(today),
          createdBy: user.userId,
        },
        select: { id: true },
      });
      await this.audit.log(
        {
          tenantId: user.tenantId,
          branchId,
          actorUserId: user.userId,
          eventName: "work_routine.created",
          entityName: "work_routine",
          entityId: row.id,
          payload: {
            title,
            weekdays: schedule.weekdays,
            monthDay: schedule.monthDay,
            for: assigneeId,
          },
        },
        tx,
      );
      return row;
    });
    return {
      id: routine.id,
      firstRun: latestRoutineRun(today, schedule, today) ?? nextRoutineRun(today, schedule),
    };
  }

  /** Stops a routine: no more runs show. Runs already marked done stay in the record. */
  async stopRoutine(
    user: RequestUser,
    branchId: string,
    routineId: string,
  ): Promise<{ id: string }> {
    await this.assertManager(user, branchId);
    const routine = await this.prisma.workRoutine.findFirst({
      where: { tenantId: user.tenantId, branchId, id: routineId, active: true },
      select: { id: true, title: true },
    });
    if (!routine) throw new NotFoundException("Routine not found.");
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.workRoutine.updateMany({
        where: { tenantId: user.tenantId, branchId, id: routine.id, active: true },
        data: { active: false, stoppedBy: user.userId, stoppedAt: new Date() },
      });
      if (count === 0) throw new NotFoundException("Routine not found.");
      await this.audit.log(
        {
          tenantId: user.tenantId,
          branchId,
          actorUserId: user.userId,
          eventName: "work_routine.stopped",
          entityName: "work_routine",
          entityId: routine.id,
          payload: { title: routine.title },
        },
        tx,
      );
    });
    return { id: routine.id };
  }

  /** Mark done: a to-do, or the run of a routine Work shows now. */
  async markDone(user: RequestUser, branchId: string, itemId: string): Promise<WorkTodoDoneResult> {
    const ref = parseWorkTodoItemId(itemId);
    if (!ref) throw new BadRequestException("Only to-dos and routines are marked done here.");
    // The person's own list decides what they may mark done.
    const item = await this.work.findItem(user, branchId, itemId);
    if (!item || !isWorkTodoKind(item.kind)) throw new NotFoundException("Task not found.");
    const now = new Date();
    if (ref.type === "todo") {
      await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.workTodo.updateMany({
          where: {
            tenantId: user.tenantId,
            branchId,
            id: ref.todoId,
            doneAt: null,
            cancelledAt: null,
          },
          data: { doneAt: now, doneBy: user.userId },
        });
        if (count === 0) throw new ConflictException({ code: "already_done" });
        await this.audit.log(
          {
            tenantId: user.tenantId,
            branchId,
            actorUserId: user.userId,
            eventName: "work_todo.done",
            entityName: "work_todo",
            entityId: ref.todoId,
            payload: { title: item.title },
          },
          tx,
        );
      });
      return { itemId, done: true };
    }
    const routine = await this.prisma.workRoutine.findFirst({
      where: { tenantId: user.tenantId, branchId, id: ref.routineId },
      select: { id: true, title: true, note: true },
    });
    if (!routine) throw new NotFoundException("Routine not found.");
    try {
      await this.prisma.$transaction(async (tx) => {
        const run = await tx.workTodo.create({
          data: {
            tenantId: user.tenantId,
            branchId,
            title: routine.title,
            note: routine.note,
            routineId: routine.id,
            runDate: dateKeyToUtc(ref.runDate),
            createdBy: user.userId,
            doneBy: user.userId,
            doneAt: now,
          },
          select: { id: true },
        });
        await this.audit.log(
          {
            tenantId: user.tenantId,
            branchId,
            actorUserId: user.userId,
            eventName: "work_routine.run_done",
            entityName: "work_routine",
            entityId: routine.id,
            payload: { title: routine.title, runDate: ref.runDate, todoId: run.id },
          },
          tx,
        );
      });
    } catch (error) {
      if ((error as { code?: unknown }).code === "P2002") {
        throw new ConflictException({ code: "already_done" });
      }
      throw error;
    }
    return { itemId, done: true };
  }

  /** Undo for Mark done (the phone's 5-second Undo): whoever marked it, or a manager. */
  async undoDone(user: RequestUser, branchId: string, itemId: string): Promise<WorkTodoDoneResult> {
    const ref = parseWorkTodoItemId(itemId);
    if (!ref) throw new BadRequestException("Only to-dos and routines are marked done here.");
    const row = await this.prisma.workTodo.findFirst({
      where:
        ref.type === "todo"
          ? {
              tenantId: user.tenantId,
              branchId,
              id: ref.todoId,
              routineId: null,
              cancelledAt: null,
            }
          : {
              tenantId: user.tenantId,
              branchId,
              routineId: ref.routineId,
              runDate: dateKeyToUtc(ref.runDate),
            },
      select: { id: true, doneBy: true, doneAt: true, title: true },
    });
    if (!row?.doneAt) throw new NotFoundException("Nothing to undo.");
    if (row.doneBy !== user.userId) await this.assertManager(user, branchId);
    await this.prisma.$transaction(async (tx) => {
      if (ref.type === "todo") {
        await tx.workTodo.updateMany({
          where: { tenantId: user.tenantId, branchId, id: row.id },
          data: { doneAt: null, doneBy: null },
        });
      } else {
        await tx.workTodo.deleteMany({ where: { tenantId: user.tenantId, branchId, id: row.id } });
      }
      await this.audit.log(
        {
          tenantId: user.tenantId,
          branchId,
          actorUserId: user.userId,
          eventName: ref.type === "todo" ? "work_todo.reopened" : "work_routine.run_reopened",
          entityName: ref.type === "todo" ? "work_todo" : "work_routine",
          entityId: ref.type === "todo" ? ref.todoId : ref.routineId,
          payload:
            ref.type === "todo" ? { title: row.title } : { title: row.title, runDate: ref.runDate },
        },
        tx,
      );
    });
    return { itemId, done: false };
  }

  private async requireBranch(user: RequestUser, branchId: string): Promise<string> {
    const branch = await this.prisma.branch.findFirst({
      where: { tenantId: user.tenantId, id: branchId },
      select: { timezone: true },
    });
    if (!branch) throw new NotFoundException("Branch not found");
    return safeTimeZone(branch.timezone);
  }

  private async assertManager(user: RequestUser, branchId: string): Promise<void> {
    const actor = await this.access.resolve(user, branchId);
    if (!canManageDailyWorkAssignment(user, branchId, actor)) {
      throw new ForbiddenException({ code: "managers_only" });
    }
  }

  private async assertEligible(
    user: RequestUser,
    branchId: string,
    kind: DailyWorkKind,
    assigneeId: string,
  ): Promise<void> {
    const people = await this.workAssignment.pickPeopleForKind(user, branchId, kind);
    const pick = people.find((row) => row.id === assigneeId);
    if (!pick?.eligible) {
      throw new UnprocessableEntityException({
        code: "not_eligible",
        reason: pick?.reason ?? "missing_permission",
      });
    }
  }
}

function cleanTitle(value: string): string {
  const title = value.replace(/\s+/g, " ").trim();
  if (!title) throw new BadRequestException("Write what needs doing.");
  return title;
}

function cleanNote(value: string | undefined): string | null {
  const note = value?.replace(/\s+/g, " ").trim() ?? "";
  return note ? note : null;
}

function futureDue(value: string): Date {
  const due = new Date(value);
  const ahead = due.getTime() - Date.now();
  if (!Number.isFinite(ahead) || ahead <= 0 || ahead > WORK_TODO_DUE_MAX_MS) {
    throw new BadRequestException("Pick a due time in the next 60 days.");
  }
  return due;
}
