-- OB1 D2: practice pharmacy. A practice workspace is an ordinary tenant that points at the
-- real pharmacy it belongs to; its users stand in for the real pharmacy's staff.
ALTER TABLE "tenant" ADD COLUMN "practice_of_tenant_id" UUID,
ADD COLUMN "practice_created_by" UUID,
ADD COLUMN "practice_seed_status" TEXT;

ALTER TABLE "tenant" ADD CONSTRAINT "tenant_practice_of_tenant_id_fkey"
  FOREIGN KEY ("practice_of_tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "tenant" ADD CONSTRAINT "tenant_practice_seed_status_check"
  CHECK ("practice_seed_status" IS NULL OR "practice_seed_status" IN ('seeding', 'ready', 'failed'));

-- A practice never has a practice of its own.
ALTER TABLE "tenant" ADD CONSTRAINT "tenant_practice_not_self_check"
  CHECK ("practice_of_tenant_id" IS NULL OR "practice_of_tenant_id" <> "id");

CREATE INDEX "tenant_practice_of_tenant_id_idx" ON "tenant"("practice_of_tenant_id");

-- One live practice per pharmacy. Deleted (inactive) ones stay for the audit trail.
CREATE UNIQUE INDEX "tenant_one_active_practice_key" ON "tenant"("practice_of_tenant_id")
  WHERE "practice_of_tenant_id" IS NOT NULL AND "is_active";

ALTER TABLE "app_user" ADD COLUMN "practice_of_user_id" UUID;

CREATE UNIQUE INDEX "app_user_tenant_id_practice_of_user_id_key" ON "app_user"("tenant_id", "practice_of_user_id");
