-- Email outbox: queued emails with retries, and a record of emails sent straight away.

CREATE TABLE "email_outbox" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "kind" VARCHAR(40) NOT NULL,
  "to_address" VARCHAR(254) NOT NULL,
  "subject" VARCHAR(300) NOT NULL,
  "text_body" TEXT,
  "html_body" TEXT,
  "headers" JSONB,
  "status" VARCHAR(16) NOT NULL DEFAULT 'pending',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "next_attempt_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "provider_message_id" VARCHAR(120),
  "last_error" VARCHAR(300),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "sent_at" TIMESTAMP(3),
  CONSTRAINT "email_outbox_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "email_outbox_status_next_attempt_at_idx" ON "email_outbox"("status", "next_attempt_at");
CREATE INDEX "email_outbox_tenant_id_created_at_idx" ON "email_outbox"("tenant_id", "created_at");

ALTER TABLE "email_outbox"
  ADD CONSTRAINT "email_outbox_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Staged tenant policy, like every tenant table (RLS is activated separately).
CREATE POLICY pc_tenant_isolation ON email_outbox
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
