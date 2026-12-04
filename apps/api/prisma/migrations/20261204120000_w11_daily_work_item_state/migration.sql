-- W11 #145: assignment and manual priority overrides for Daily work rows (derived item ids).
CREATE TABLE "daily_work_item_state" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "item_id" VARCHAR(128) NOT NULL,
    "assignee_user_id" UUID,
    "assigned_by_user_id" UUID,
    "assigned_at" TIMESTAMP(3),
    "priority_override" INTEGER,
    "priority_reason" VARCHAR(500),
    "priority_set_by" UUID,
    "priority_set_at" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "daily_work_item_state_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "daily_work_item_state_tenant_branch_item_key"
  ON "daily_work_item_state"("tenant_id", "branch_id", "item_id");

CREATE INDEX "daily_work_item_state_tenant_branch_idx"
  ON "daily_work_item_state"("tenant_id", "branch_id");

ALTER TABLE "daily_work_item_state" ADD CONSTRAINT "daily_work_item_state_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "daily_work_item_state" ADD CONSTRAINT "daily_work_item_state_branch_id_fkey"
  FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "daily_work_item_state" ADD CONSTRAINT "daily_work_item_state_assignee_user_id_fkey"
  FOREIGN KEY ("assignee_user_id") REFERENCES "app_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "daily_work_item_state" ADD CONSTRAINT "daily_work_item_state_assigned_by_user_id_fkey"
  FOREIGN KEY ("assigned_by_user_id") REFERENCES "app_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "daily_work_item_state" ADD CONSTRAINT "daily_work_item_state_priority_set_by_fkey"
  FOREIGN KEY ("priority_set_by") REFERENCES "app_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "daily_work_item_state" ADD CONSTRAINT "daily_work_item_state_priority_override_check"
  CHECK ("priority_override" IS NULL OR "priority_override" IN (0, 1, 2));

CREATE POLICY pc_tenant_isolation ON daily_work_item_state
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);