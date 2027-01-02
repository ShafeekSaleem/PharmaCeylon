-- How long a prescription lasts when the doctor wrote no end date: 3 months from its issue date
-- unless the pharmacy changes it. 0 = it never ends.
ALTER TABLE "tenant_settings" ADD COLUMN "prescription_validity_months" INTEGER NOT NULL DEFAULT 3;
ALTER TABLE "tenant_settings" ADD CONSTRAINT tenant_settings_prescription_validity_months
  CHECK (prescription_validity_months BETWEEN 0 AND 24);

-- Prescriptions recorded before this keep their empty end date; the rule is worked out on reading.
ALTER TABLE "prescription"
  ADD COLUMN "valid_until_by_rule" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "cancelled_at" TIMESTAMP(3),
  ADD COLUMN "cancelled_by" UUID,
  ADD COLUMN "cancel_reason" VARCHAR(300);
ALTER TABLE "prescription" ADD CONSTRAINT "prescription_cancelled_by_fkey"
  FOREIGN KEY ("cancelled_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prescription" ADD CONSTRAINT prescription_cancelled_complete CHECK (
  (cancelled_at IS NULL) = (cancelled_by IS NULL) AND (cancelled_at IS NULL) = (cancel_reason IS NULL)
);

-- Corrections, checks, cancellations and customer links, shown in the Activity tab. Append-only.
CREATE TABLE "prescription_event" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "prescription_id" UUID NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "details" JSONB NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "prescription_event_pkey" PRIMARY KEY ("id"),
    CONSTRAINT prescription_event_kind CHECK (kind IN ('corrected', 'checked', 'cancelled', 'linked'))
);

CREATE INDEX "prescription_event_tenant_id_prescription_id_created_at_idx" ON "prescription_event"("tenant_id", "prescription_id", "created_at");

-- Tenant isolation, staged like every other tenant table (policies stay disabled until RLS is switched on).
CREATE POLICY pc_tenant_isolation ON prescription_event
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE "prescription_event" ADD CONSTRAINT "prescription_event_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "prescription_event" ADD CONSTRAINT "prescription_event_prescription_id_fkey" FOREIGN KEY ("prescription_id") REFERENCES "prescription"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "prescription_event" ADD CONSTRAINT "prescription_event_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Correcting, cancelling and linking a recorded prescription: owners, managers and pharmacists.
WITH added AS (
  INSERT INTO "permission" ("key", "module", "label", "description") VALUES
    ('prescriptions.manage', 'prescriptions', 'Correct or cancel prescriptions',
     'Correct a prescription that has not been dispensed yet, cancel one, or link it to a customer.')
  ON CONFLICT ("key") DO NOTHING
  RETURNING "key"
)
INSERT INTO "role_permission" ("id", "tenant_id", "role_id", "permission_key")
SELECT gen_random_uuid(), r."tenant_id", r."id", added."key"
FROM "role" r CROSS JOIN added
WHERE r."is_system" = true AND r."key" IN ('owner', 'manager', 'pharmacist')
ON CONFLICT ("role_id", "permission_key") DO NOTHING;
