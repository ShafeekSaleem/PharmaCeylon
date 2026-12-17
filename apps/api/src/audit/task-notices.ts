import type { Prisma } from "@prisma/client";
import { DAILY_WORK_DONE_EVENTS, WORK_TODO_CLOSING_EVENTS } from "../dashboard/daily-work-done";

/**
 * Phone Work phase 2 (plan 17 Dec 2026): task alerts clear themselves. When a step on a document
 * is finished (any event "Done today" lists, such as `purchase_order.approved`), every open task
 * notice about that document is closed and marked read for everyone, in the same transaction as
 * the event. Nobody then reads "PO 0142 needs approval" after someone approved it. The
 * notification scan closes the rest on its next pass.
 *
 * Task notices are the scan's `operational:<branch>:work:<item>:<kind>` rows and the
 * "New task" notices sent with an assignment (`event:work-assigned:<item>:...`) and escalations
 * (`event:escalation:...`), and the owner's "Still waiting" reminder (`...:work-late:...`), all filed under the document's id.
 */
export async function closeTaskNotices(
  client: Prisma.TransactionClient,
  input: { tenantId: string; eventName: string; entityId: string },
  now: Date = new Date(),
): Promise<void> {
  if (
    !Object.prototype.hasOwnProperty.call(DAILY_WORK_DONE_EVENTS, input.eventName) &&
    !WORK_TODO_CLOSING_EVENTS.includes(input.eventName)
  )
    return;
  // Unit tests pass stub clients that only know the audit table.
  const notifications = (client as Partial<Prisma.TransactionClient>).notification;
  if (typeof notifications?.updateMany !== "function") return;
  await notifications.updateMany({
    where: {
      tenantId: input.tenantId,
      entityId: input.entityId,
      resolvedAt: null,
      OR: [
        { dedupeKey: { contains: ":work:" } },
        { dedupeKey: { contains: ":work-assigned:" } },
        { dedupeKey: { contains: ":work-late:" } },
        { dedupeKey: { startsWith: "event:escalation:" } },
      ],
    },
    data: { resolvedAt: now, readAt: now },
  });
}
