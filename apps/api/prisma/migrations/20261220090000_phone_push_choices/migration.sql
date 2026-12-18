-- Phone app review, Phase 1 item 4: push quiet hours, branch choice and delivery receipts.

-- Quiet hours, pharmacy time ("22:00" to "07:00"): alerts still arrive, with no sound or buzz.
-- Both null = no quiet hours. The branches whose alerts are pushed: null = every branch.
ALTER TABLE "notification_preference" ADD COLUMN "push_quiet_from" VARCHAR(5),
ADD COLUMN "push_quiet_to" VARCHAR(5),
ADD COLUMN "push_branch_ids" JSONB;

-- A push Expo accepted, kept until its delivery receipt is read (about 15 minutes later).
CREATE TABLE "push_ticket" (
    "id" VARCHAR(64) NOT NULL,
    "tenant_id" UUID NOT NULL,
    "token" VARCHAR(255) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "push_ticket_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "push_ticket_created_at_idx" ON "push_ticket"("created_at");

ALTER TABLE "push_ticket" ADD CONSTRAINT "push_ticket_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Staged tenant policy, like every tenant table (RLS is activated separately).
CREATE POLICY pc_tenant_isolation ON push_ticket
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
