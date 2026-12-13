-- M2 #398 (Phase 3 part 2): push alerts to the PharmaCeylon phone app.

-- A person can turn pushes to their phones off. On by default, like the in-app categories.
ALTER TABLE "notification_preference" ADD COLUMN "push_enabled" BOOLEAN NOT NULL DEFAULT true;

-- Each notification is pushed at most once, claimed through push_status so several API servers
-- never send it twice. Existing notifications are marked skipped so nothing old is pushed.
ALTER TABLE "notification" ADD COLUMN "push_status" VARCHAR(16),
ADD COLUMN "pushed_at" TIMESTAMP(3);
UPDATE "notification" SET "push_status" = 'skipped';

CREATE INDEX "notification_push_status_created_at_idx" ON "notification"("push_status", "created_at");

-- The phones that receive them: one row per Expo push token.
CREATE TABLE "push_device" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token" VARCHAR(255) NOT NULL,
    "platform" VARCHAR(16) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "push_device_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "push_device_token_key" ON "push_device"("token");
CREATE INDEX "push_device_tenant_id_user_id_idx" ON "push_device"("tenant_id", "user_id");

ALTER TABLE "push_device" ADD CONSTRAINT "push_device_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "push_device" ADD CONSTRAINT "push_device_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Staged tenant policy, like every tenant table (RLS is activated separately).
CREATE POLICY pc_tenant_isolation ON push_device
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
