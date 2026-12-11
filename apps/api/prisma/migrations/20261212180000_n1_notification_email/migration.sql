-- N1 #391 (PR 6): critical emails chosen per category, a daily summary time, and a record of
-- which notifications were emailed and which summaries were sent.

ALTER TABLE "notification_preference"
  ADD COLUMN "email_categories" JSONB,
  ADD COLUMN "email_digest_time" VARCHAR(5) NOT NULL DEFAULT '20:00';

-- Carry over the single switch from PR 3: off means no category, on means every category,
-- unset stays the role default.
UPDATE "notification_preference" SET "email_categories" = '[]'::jsonb
  WHERE "email_critical_enabled" = false;
UPDATE "notification_preference"
  SET "email_categories" = '["inventory","expiry","purchasing","transfers","stocktakes","sales","compliance","system"]'::jsonb
  WHERE "email_critical_enabled" = true;

ALTER TABLE "notification_preference" DROP COLUMN "email_critical_enabled";

ALTER TABLE "notification"
  ADD COLUMN "email_status" VARCHAR(16),
  ADD COLUMN "emailed_at" TIMESTAMP(3);

-- The email sender only looks at new critical notifications it has not decided on yet.
CREATE INDEX "notification_email_pending_idx"
  ON "notification"("created_at")
  WHERE "severity" = 'critical' AND "email_status" IS NULL;

CREATE TABLE "notification_digest" (
  "tenant_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "digest_date" VARCHAR(10) NOT NULL,
  "status" VARCHAR(16) NOT NULL DEFAULT 'sending',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "notification_digest_pkey" PRIMARY KEY ("user_id", "tenant_id", "digest_date")
);

CREATE INDEX "notification_digest_tenant_id_idx" ON "notification_digest"("tenant_id");

ALTER TABLE "notification_digest"
  ADD CONSTRAINT "notification_digest_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "notification_digest"
  ADD CONSTRAINT "notification_digest_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Staged tenant policy, like every tenant table (RLS is activated separately).
CREATE POLICY pc_tenant_isolation ON notification_digest
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
