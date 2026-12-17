-- Phone Work phase 4 (Daily work plan, 17 Dec 2026): to-dos and routines, the only rows Daily
-- work stores itself. Everything else in the list is still read from its document.

-- A routine is a to-do that comes back on a schedule: on some days of the week, or on one day of
-- the month. Its runs are not stored ahead: Daily work shows the latest run that is due and not
-- done, and a run that is marked done is kept as a finished work_todo row.
CREATE TABLE "work_routine" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "note" VARCHAR(200),
    "assignee_user_id" UUID,
    -- ISO days of the week, 1 = Monday to 7 = Sunday; empty for a monthly routine.
    "weekdays" SMALLINT[] NOT NULL DEFAULT ARRAY[]::SMALLINT[],
    -- Day of the month, 1 to 28 so every month has it; null for a weekly routine.
    "month_day" SMALLINT,
    -- The first business date a run can fall on (the day it was set up).
    "starts_on" DATE NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "stopped_by" UUID,
    "stopped_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "work_routine_pkey" PRIMARY KEY ("id"),
    -- Exactly one kind of schedule.
    CONSTRAINT "work_routine_schedule_check" CHECK ((cardinality("weekdays") > 0) <> ("month_day" IS NOT NULL)),
    CONSTRAINT "work_routine_weekdays_check" CHECK ("weekdays" <@ ARRAY[1, 2, 3, 4, 5, 6, 7]::SMALLINT[]),
    CONSTRAINT "work_routine_month_day_check" CHECK ("month_day" IS NULL OR "month_day" BETWEEN 1 AND 28)
);

CREATE INDEX "work_routine_tenant_branch_active_idx" ON "work_routine"("tenant_id", "branch_id", "active");

ALTER TABLE "work_routine" ADD CONSTRAINT "work_routine_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "work_routine" ADD CONSTRAINT "work_routine_branch_id_fkey"
  FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "work_routine" ADD CONSTRAINT "work_routine_assignee_user_id_fkey"
  FOREIGN KEY ("tenant_id", "assignee_user_id") REFERENCES "app_user"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "work_routine" ADD CONSTRAINT "work_routine_created_by_fkey"
  FOREIGN KEY ("tenant_id", "created_by") REFERENCES "app_user"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "work_routine" ADD CONSTRAINT "work_routine_stopped_by_fkey"
  FOREIGN KEY ("tenant_id", "stopped_by") REFERENCES "app_user"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A to-do: "Call Hemas about the short delivery". Who has it is the ordinary Daily work
-- assignment (daily_work_item_state, item `todo:<id>`), like every other task. A routine's run
-- that was marked done is a row here too, with its routine and the date it was due.
CREATE TABLE "work_todo" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "note" VARCHAR(200),
    "due_at" TIMESTAMP(3),
    "routine_id" UUID,
    "run_date" DATE,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "done_by" UUID,
    "done_at" TIMESTAMP(3),
    "cancelled_by" UUID,
    "cancelled_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "work_todo_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "work_todo_done_check" CHECK (("done_at" IS NULL) = ("done_by" IS NULL)),
    CONSTRAINT "work_todo_cancelled_check" CHECK (("cancelled_at" IS NULL) = ("cancelled_by" IS NULL)),
    -- A routine's run carries its date, and only a finished run is stored.
    CONSTRAINT "work_todo_routine_check" CHECK (("routine_id" IS NULL) = ("run_date" IS NULL)
      AND ("routine_id" IS NULL OR "done_at" IS NOT NULL))
);

CREATE INDEX "work_todo_tenant_branch_done_idx" ON "work_todo"("tenant_id", "branch_id", "done_at");
-- One finished row per run of a routine.
CREATE UNIQUE INDEX "work_todo_routine_run_key" ON "work_todo"("routine_id", "run_date");

ALTER TABLE "work_todo" ADD CONSTRAINT "work_todo_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "work_todo" ADD CONSTRAINT "work_todo_branch_id_fkey"
  FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "work_todo" ADD CONSTRAINT "work_todo_routine_id_fkey"
  FOREIGN KEY ("routine_id") REFERENCES "work_routine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "work_todo" ADD CONSTRAINT "work_todo_created_by_fkey"
  FOREIGN KEY ("tenant_id", "created_by") REFERENCES "app_user"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "work_todo" ADD CONSTRAINT "work_todo_done_by_fkey"
  FOREIGN KEY ("tenant_id", "done_by") REFERENCES "app_user"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "work_todo" ADD CONSTRAINT "work_todo_cancelled_by_fkey"
  FOREIGN KEY ("tenant_id", "cancelled_by") REFERENCES "app_user"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Staged tenant policies, like every tenant table (RLS is activated separately).
CREATE POLICY pc_tenant_isolation ON work_routine
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY pc_tenant_isolation ON work_todo
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
