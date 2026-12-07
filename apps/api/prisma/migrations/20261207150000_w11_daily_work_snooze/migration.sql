-- W11 #145 (decision 7 Dec 2026): a person hides a Daily work task from their own list until a
-- time they pick (at most 3 days ahead). Personal: nobody else's list, and never the document.
CREATE TABLE "daily_work_snooze" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "item_id" VARCHAR(128) NOT NULL,
    "user_id" UUID NOT NULL,
    "until" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "daily_work_snooze_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "daily_work_snooze_tenant_branch_item_user_key"
  ON "daily_work_snooze"("tenant_id", "branch_id", "item_id", "user_id");

CREATE INDEX "daily_work_snooze_tenant_branch_user_idx"
  ON "daily_work_snooze"("tenant_id", "branch_id", "user_id");

ALTER TABLE "daily_work_snooze" ADD CONSTRAINT "daily_work_snooze_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "daily_work_snooze" ADD CONSTRAINT "daily_work_snooze_branch_id_fkey"
  FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "daily_work_snooze" ADD CONSTRAINT "daily_work_snooze_user_id_fkey"
  FOREIGN KEY ("tenant_id", "user_id") REFERENCES "app_user"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Staged tenant policy, like every tenant table (RLS is activated separately).
CREATE POLICY pc_tenant_isolation ON daily_work_snooze
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
