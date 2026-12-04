-- W11 #145 follow-up: tenant-scoped user FKs on daily_work_item_state assignee columns.
CREATE UNIQUE INDEX "app_user_tenant_id_id_key" ON "app_user"("tenant_id", "id");

ALTER TABLE "daily_work_item_state" DROP CONSTRAINT "daily_work_item_state_assignee_user_id_fkey";
ALTER TABLE "daily_work_item_state" DROP CONSTRAINT "daily_work_item_state_assigned_by_user_id_fkey";
ALTER TABLE "daily_work_item_state" DROP CONSTRAINT "daily_work_item_state_priority_set_by_fkey";

ALTER TABLE "daily_work_item_state" ADD CONSTRAINT "daily_work_item_state_tenant_assignee_fkey"
  FOREIGN KEY ("tenant_id", "assignee_user_id") REFERENCES "app_user"("tenant_id", "id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "daily_work_item_state" ADD CONSTRAINT "daily_work_item_state_tenant_assigned_by_fkey"
  FOREIGN KEY ("tenant_id", "assigned_by_user_id") REFERENCES "app_user"("tenant_id", "id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "daily_work_item_state" ADD CONSTRAINT "daily_work_item_state_tenant_priority_set_by_fkey"
  FOREIGN KEY ("tenant_id", "priority_set_by") REFERENCES "app_user"("tenant_id", "id") ON DELETE SET NULL ON UPDATE CASCADE;