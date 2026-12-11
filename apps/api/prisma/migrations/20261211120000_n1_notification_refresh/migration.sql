-- N1 #391: when one person's condition alerts at one branch were last rebuilt. Replaces a map in
-- API memory, so every API server shares the 20-second refresh limit.
CREATE TABLE "notification_refresh" (
  "tenant_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "branch_id" UUID NOT NULL,
  "refreshed_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "notification_refresh_pkey" PRIMARY KEY ("user_id", "branch_id")
);

CREATE INDEX "notification_refresh_tenant_id_user_id_idx"
  ON "notification_refresh"("tenant_id", "user_id");

ALTER TABLE "notification_refresh"
  ADD CONSTRAINT "notification_refresh_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "notification_refresh"
  ADD CONSTRAINT "notification_refresh_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "notification_refresh"
  ADD CONSTRAINT "notification_refresh_branch_id_fkey"
  FOREIGN KEY ("branch_id") REFERENCES "branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Staged tenant policy, like every tenant table (RLS is activated separately).
CREATE POLICY pc_tenant_isolation ON notification_refresh
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
