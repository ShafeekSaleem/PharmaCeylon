-- Widget insights (Dec 20, 2026): a daily count of the overdue Daily work tasks each person sees at
-- a branch, so the dashboard can say whether their overdue work went up or down over the week.
-- Per person, because Daily work shows each person only the tasks their permissions cover.
CREATE TABLE "daily_work_overdue_count" (
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "day" DATE NOT NULL,
    "overdue" INTEGER NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "daily_work_overdue_count_pkey" PRIMARY KEY ("tenant_id","branch_id","user_id","day")
);

-- Tenant isolation, staged like every other tenant table (policies stay disabled until RLS is switched on).
CREATE POLICY pc_tenant_isolation ON daily_work_overdue_count
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE "daily_work_overdue_count" ADD CONSTRAINT "daily_work_overdue_count_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
