-- N1 review (12 Dec 2026): critical emails follow when a notification *became* critical, so an
-- alert that returns or worsens is emailed again; failed and interrupted sends are retried.

ALTER TABLE "notification"
  ADD COLUMN "critical_since" TIMESTAMP(3),
  ADD COLUMN "email_attempts" INTEGER NOT NULL DEFAULT 0;

UPDATE "notification" SET "critical_since" = "created_at" WHERE "severity" = 'critical';

-- The sender looks at critical notifications it has not finished with: new, interrupted
-- ("sending") or failed and due a retry.
DROP INDEX IF EXISTS "notification_email_pending_idx";
CREATE INDEX "notification_email_pending_idx"
  ON "notification"("critical_since")
  WHERE "severity" = 'critical'
    AND ("email_status" IS NULL OR "email_status" IN ('sending', 'failed'));

-- Request notices (stock requests, escalations, held approvals) are closed by their document.
CREATE INDEX "notification_tenant_id_entity_type_entity_id_idx"
  ON "notification"("tenant_id", "entity_type", "entity_id");

-- A weekly summary (Mondays 07:00) as well as the daily one; weekly ones are keyed "w<Monday>".
ALTER TABLE "notification_preference"
  ADD COLUMN "email_digest_frequency" VARCHAR(8) NOT NULL DEFAULT 'daily';
ALTER TABLE "notification_digest" ALTER COLUMN "digest_date" TYPE VARCHAR(12);
