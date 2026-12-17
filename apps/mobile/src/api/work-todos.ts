import type {
  CreateWorkRoutineInput,
  CreateWorkTodoInput,
  WorkRoutineCreated,
  WorkTodoCreated,
  WorkTodoDoneResult,
} from "@pharmaceylon/shared";
import type { ApiClient } from "./client";

/**
 * Phone Work phase 4: to-dos, routines and Mark done. Each call names the branch in
 * `x-branch-id`; the API decides who may do what (managers give to-dos to others and set up
 * routines).
 */

/** `POST /dashboard/work/todos`. Empty note and due are left out. */
export function createTodo(
  client: ApiClient,
  branchId: string,
  input: CreateWorkTodoInput,
): Promise<WorkTodoCreated> {
  return client.post<WorkTodoCreated>(
    "/dashboard/work/todos",
    {
      title: input.title.trim(),
      ...(input.note?.trim() ? { note: input.note.trim() } : {}),
      ...(input.dueAt ? { dueAt: input.dueAt } : {}),
      ...(input.assigneeId ? { assigneeId: input.assigneeId } : {}),
    },
    { branchId },
  );
}

/** `POST /dashboard/work/routines`: days of the week or a day of the month. */
export function createRoutine(
  client: ApiClient,
  branchId: string,
  input: CreateWorkRoutineInput,
): Promise<WorkRoutineCreated> {
  return client.post<WorkRoutineCreated>(
    "/dashboard/work/routines",
    {
      title: input.title.trim(),
      ...(input.note?.trim() ? { note: input.note.trim() } : {}),
      ...(input.assigneeId ? { assigneeId: input.assigneeId } : {}),
      ...(input.monthDay ? { monthDay: input.monthDay } : { weekdays: input.weekdays ?? [] }),
    },
    { branchId },
  );
}

/** `POST /dashboard/work/:itemId/done`. */
export function markWorkDone(
  client: ApiClient,
  branchId: string,
  itemId: string,
): Promise<WorkTodoDoneResult> {
  return client.post<WorkTodoDoneResult>(
    `/dashboard/work/${encodeURIComponent(itemId)}/done`,
    {},
    { branchId },
  );
}

/** `DELETE /dashboard/work/:itemId/done`: the Undo after Mark done. */
export function undoWorkDone(
  client: ApiClient,
  branchId: string,
  itemId: string,
): Promise<WorkTodoDoneResult> {
  return client.delete<WorkTodoDoneResult>(`/dashboard/work/${encodeURIComponent(itemId)}/done`, {
    branchId,
  });
}

/** `DELETE /dashboard/work/todos/:id`. */
export function deleteTodo(client: ApiClient, branchId: string, todoId: string) {
  return client.delete<{ id: string }>(`/dashboard/work/todos/${encodeURIComponent(todoId)}`, {
    branchId,
  });
}

/** `DELETE /dashboard/work/routines/:id`: no more runs. */
export function stopRoutine(client: ApiClient, branchId: string, routineId: string) {
  return client.delete<{ id: string }>(
    `/dashboard/work/routines/${encodeURIComponent(routineId)}`,
    { branchId },
  );
}
