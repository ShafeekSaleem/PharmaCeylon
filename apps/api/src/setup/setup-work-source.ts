import { Prisma, RoleName } from "@prisma/client";
import {
  SETUP_DAILY_WORK_KINDS,
  SETUP_TASK_DAILY_WORK_KIND,
  type DailyWorkKind,
  type SetupReadiness,
} from "@pharmaceylon/shared";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";

/**
 * W8 #70 / W11 #145: get-started steps as Daily work rows.
 *
 * Setup readiness stays the one owner of what is done: these rows are derived from its output on
 * every read, so there is no completion flag or task store to drift from it. A row exists while a
 * required step is incomplete and available. Optional steps gate nothing, so they are not work;
 * steps that are not available yet wait behind the step before them; and there is no row for the
 * installer link or a first sale, which no record backs yet.
 */
export type SetupWorkRow = Readonly<{
  id: string;
  kind: DailyWorkKind;
  title: string;
  detail: string;
  href: string;
  action: string;
}>;

/** Steps a person agrees to on the get-started page rather than somewhere else. */
const CONFIRMED_ON_GET_STARTED = new Set([
  "sales_settings",
  "opening_inventory",
  "checkout",
]);

/** Same rule as the readiness endpoint: the journey is the workspace owner's, at any branch. */
export function isWorkspaceOwner(user: Pick<RequestUser, "branchRoles">): boolean {
  return user.branchRoles.some((entry) => entry.role === RoleName.owner);
}

/** Whether a read can include setup rows at all, so a scan for other kinds skips the readiness read. */
export function wantsSetupKinds(
  kinds: readonly DailyWorkKind[] | undefined,
  kind: string | undefined,
): boolean {
  const setup = SETUP_DAILY_WORK_KINDS as readonly string[];
  if (kind && !setup.includes(kind)) return false;
  return !kinds || kinds.some((k) => setup.includes(k));
}

export function setupWorkRows(
  readiness: SetupReadiness,
  branchId: string,
): SetupWorkRow[] {
  if (!readiness.journeyEnabled) return [];
  const rows: SetupWorkRow[] = [];
  for (const task of readiness.tasks) {
    const kind = SETUP_TASK_DAILY_WORK_KIND[task.key];
    if (!kind || task.optional || task.complete || !task.available) continue;
    const onGetStarted = CONFIRMED_ON_GET_STARTED.has(task.key);
    rows.push({
      id: `setup:${branchId}:${task.key}`,
      kind,
      title: task.title,
      detail: task.description,
      href: onGetStarted ? "/get-started" : task.href,
      action: onGetStarted ? "Open setup" : "Continue setup",
    });
  }
  return rows;
}

/** One SELECT per row, in the shape every other daily-work source returns. */
export function setupWorkSource(
  rows: readonly SetupWorkRow[],
  createdAt: Date,
): Prisma.Sql | null {
  if (rows.length === 0) return null;
  return Prisma.join(
    rows.map(
      (row) => Prisma.sql`
      SELECT ${row.id}::text, ${row.kind}::text, 'setup'::text, ${row.title}::text, ${row.detail}::text,
        'Get started'::text, 'to_do'::text, ${row.href}::text, ${row.action}::text,
        ${createdAt}::timestamp, NULL::timestamp, 'Workspace owner'::text,
        false, false, false, 2`,
    ),
    " UNION ALL ",
  );
}
