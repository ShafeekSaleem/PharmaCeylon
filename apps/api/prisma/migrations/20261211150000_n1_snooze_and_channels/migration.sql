-- N1 #391 (PR 3): snooze on a notification, and per-channel notification settings.
ALTER TABLE "notification" ADD COLUMN "snoozed_until" TIMESTAMP(3);

-- The person's list skips snoozed rows; this keeps "what is snoozed for me" cheap.
CREATE INDEX "notification_tenant_id_recipient_user_id_snoozed_until_idx"
  ON "notification"("tenant_id", "recipient_user_id", "snoozed_until")
  WHERE "snoozed_until" IS NOT NULL;

ALTER TABLE "notification_preference"
  ADD COLUMN "desktop_banner_enabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "email_critical_enabled" BOOLEAN,
  ADD COLUMN "email_digest_enabled" BOOLEAN NOT NULL DEFAULT false;
