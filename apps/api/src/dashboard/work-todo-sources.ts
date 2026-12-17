import { Prisma } from "@prisma/client";

/**
 * Phone Work phase 4 (Daily work plan, 17 Dec 2026): to-dos and routine runs in Daily work. Each
 * source returns the sixteen `work` columns, like every other source.
 *
 * Routine runs are not stored ahead by a job: the branch's free server sleeps, so a job could miss
 * its hour. The run shown is read each time instead: the routine's latest scheduled day up to
 * today (looking back at most 31 days, never before the routine started), unless someone already
 * marked that day done, which stores a finished `work_todo` row for it.
 */

type Deadline = (date: Prisma.Sql) => Prisma.Sql;

/** The first word of a name, for "Added by Nimal". */
const firstName = (column: Prisma.Sql) => Prisma.sql`split_part(${column}, ' ', 1)`;

/**
 * `todo.do`: open to-dos at the branch. Managers see them all; anyone else sees the ones they
 * added or were given (the ordinary Daily work assignment).
 */
export function todoWorkSource(
  tenant: string,
  branchId: string,
  uid: string,
  manager: boolean,
): Prisma.Sql {
  return Prisma.sql`
      SELECT 'todo:' || t.id, 'todo.do', 'todos', t.title::text,
        NULLIF(concat_ws(' · ', t.note,
          CASE WHEN t.created_by <> ${uid}::uuid THEN 'Added by ' || ${firstName(Prisma.sql`cu.full_name`)} END), ''),
        NULL::text, 'open', '/dashboard', 'Mark done',
        t.created_at, t.due_at, 'Branch managers', (t.created_by = ${uid}::uuid), false, false, 2
      FROM work_todo t JOIN app_user cu ON cu.id = t.created_by AND cu.tenant_id = t.tenant_id
      WHERE t.tenant_id = ${tenant}::uuid AND t.branch_id = ${branchId}::uuid
        AND t.routine_id IS NULL AND t.done_at IS NULL AND t.cancelled_at IS NULL
        AND (${manager} OR t.created_by = ${uid}::uuid OR EXISTS(
          SELECT 1 FROM daily_work_item_state s WHERE s.tenant_id = t.tenant_id AND s.branch_id = t.branch_id
            AND s.item_id = 'todo:' || t.id AND s.assignee_user_id = ${uid}::uuid))`;
}

/**
 * The schedule in words, as the shared `routineScheduleText` writes it: "Every Monday", "Every Mon
 * and Thu", "Every weekday", "Every day" or "On the 1st of each month".
 */
export function routineScheduleSql(r: Prisma.Sql): Prisma.Sql {
  const short = Prisma.sql`ARRAY['Mon','Tue','Wed','Thu','Fri','Sat','Sun']`;
  const full = Prisma.sql`ARRAY['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday']`;
  return Prisma.sql`CASE WHEN ${r}.month_day IS NOT NULL THEN 'On the ' || ${r}.month_day ||
        CASE WHEN ${r}.month_day IN (11, 12, 13) THEN 'th' WHEN ${r}.month_day % 10 = 1 THEN 'st'
          WHEN ${r}.month_day % 10 = 2 THEN 'nd' WHEN ${r}.month_day % 10 = 3 THEN 'rd' ELSE 'th' END || ' of each month'
      WHEN cardinality(${r}.weekdays) = 7 THEN 'Every day'
      WHEN ${r}.weekdays = '{1,2,3,4,5}'::smallint[] THEN 'Every weekday'
      WHEN cardinality(${r}.weekdays) = 1 THEN 'Every ' || (${full})[${r}.weekdays[1]]
      ELSE 'Every ' || array_to_string(ARRAY(
          SELECT (${short})[d] FROM unnest(${r}.weekdays[1:cardinality(${r}.weekdays) - 1]) d ORDER BY d), ', ')
        || ' and ' || (${short})[${r}.weekdays[cardinality(${r}.weekdays)]] END`;
}

/** The latest scheduled day of routine `r` up to `today`, or NULL (a lateral subquery body). */
export function routineLatestRunSql(r: Prisma.Sql, today: Date): Prisma.Sql {
  return Prisma.sql`SELECT max(g.d)::date AS d
      FROM generate_series(GREATEST(${today}::date - 31, ${r}.starts_on)::timestamp, ${today}::date::timestamp, interval '1 day') g(d)
      WHERE extract(isodow FROM g.d)::smallint = ANY(${r}.weekdays) OR extract(day FROM g.d)::smallint = ${r}.month_day`;
}

/**
 * `routine.check`: each active routine's latest due run that nobody has marked done. Managers see
 * them all; anyone else sees the routines they set up or that are theirs.
 */
export function routineWorkSource(
  tenant: string,
  branchId: string,
  uid: string,
  manager: boolean,
  today: Date,
  timezone: string,
  deadline: Deadline,
): Prisma.Sql {
  return Prisma.sql`
      SELECT 'routine:' || r.id || ':' || to_char(run.d, 'YYYY-MM-DD'), 'routine.check', 'todos', r.title::text,
        concat_ws(' · ', ${routineScheduleSql(Prisma.sql`r`)}, r.note,
          CASE WHEN r.assignee_user_id IS NOT NULL AND r.assignee_user_id <> ${uid}::uuid
            THEN 'For ' || ${firstName(Prisma.sql`au.full_name`)} END),
        NULL::text, 'due', '/dashboard', 'Mark done',
        (run.d::timestamp AT TIME ZONE ${timezone}) AT TIME ZONE 'UTC', ${deadline(Prisma.sql`run.d`)},
        'Branch managers', (COALESCE(r.assignee_user_id, r.created_by) = ${uid}::uuid), false, false, 2
      FROM work_routine r
        LEFT JOIN app_user au ON au.id = r.assignee_user_id AND au.tenant_id = r.tenant_id
        CROSS JOIN LATERAL (${routineLatestRunSql(Prisma.sql`r`, today)}) run
      WHERE r.tenant_id = ${tenant}::uuid AND r.branch_id = ${branchId}::uuid AND r.active AND run.d IS NOT NULL
        AND NOT EXISTS(SELECT 1 FROM work_todo t WHERE t.tenant_id = r.tenant_id AND t.routine_id = r.id AND t.run_date = run.d)
        AND (${manager} OR r.created_by = ${uid}::uuid OR r.assignee_user_id = ${uid}::uuid)`;
}
