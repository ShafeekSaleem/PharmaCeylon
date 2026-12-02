-- W6 #68 Phase B: when each enrolled computer last checked in and the app version it reported.
-- One row per enrollment, overwritten by each check-in. `terminal_enrollment` is immutable (see
-- pc_preserve_terminal_identity), so this lives beside it rather than on it.
CREATE TABLE "terminal_check_in" (
    "tenant_id" UUID NOT NULL,
    "enrollment_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "terminal_id" UUID NOT NULL,
    "key_id" VARCHAR(128) NOT NULL,
    "last_seen_at" TIMESTAMP(3) NOT NULL,
    "app_version" VARCHAR(64) NOT NULL,
    "staff_user_id" UUID NOT NULL,

    CONSTRAINT "terminal_check_in_pkey" PRIMARY KEY ("tenant_id","enrollment_id")
);

CREATE UNIQUE INDEX "terminal_check_in_tenant_id_branch_id_terminal_id_enrollmen_key" ON "terminal_check_in"("tenant_id", "branch_id", "terminal_id", "enrollment_id", "key_id");
CREATE INDEX "terminal_check_in_tenant_id_branch_id_idx" ON "terminal_check_in"("tenant_id", "branch_id");

ALTER TABLE "terminal_check_in" ADD CONSTRAINT "terminal_check_in_tenant_id_branch_id_terminal_id_enrollme_fkey" FOREIGN KEY ("tenant_id", "branch_id", "terminal_id", "enrollment_id", "key_id") REFERENCES "terminal_enrollment"("tenant_id", "branch_id", "terminal_id", "id", "key_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE terminal_check_in ADD CONSTRAINT terminal_check_in_app_version_check
  CHECK (length(btrim(app_version)) > 0);

CREATE POLICY pc_tenant_isolation ON terminal_check_in
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
-- RLS remains disabled, consistent with the staged inventory.
