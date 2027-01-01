-- Notes on a recorded prescription, shown in its Activity tab. Append-only.
CREATE TABLE "prescription_note" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "prescription_id" UUID NOT NULL,
    "body" VARCHAR(1000) NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "prescription_note_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "prescription_note_tenant_id_prescription_id_created_at_idx" ON "prescription_note"("tenant_id", "prescription_id", "created_at");

-- Tenant isolation, staged like every other tenant table (policies stay disabled until RLS is switched on).
CREATE POLICY pc_tenant_isolation ON prescription_note
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE "prescription_note" ADD CONSTRAINT "prescription_note_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "prescription_note" ADD CONSTRAINT "prescription_note_prescription_id_fkey" FOREIGN KEY ("prescription_id") REFERENCES "prescription"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "prescription_note" ADD CONSTRAINT "prescription_note_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Exporting the register is its own permission, owners and managers by default: patient names
-- leave the system in the file. Other roles opt in.
WITH added AS (
  INSERT INTO "permission" ("key", "module", "label", "description") VALUES
    ('prescriptions.export', 'prescriptions', 'Export prescriptions',
     'Download the prescription register as a CSV, with patient and doctor names, for the filters shown.')
  ON CONFLICT ("key") DO NOTHING
  RETURNING "key"
)
INSERT INTO "role_permission" ("id", "tenant_id", "role_id", "permission_key")
SELECT gen_random_uuid(), r."tenant_id", r."id", added."key"
FROM "role" r CROSS JOIN added
WHERE r."is_system" = true AND r."key" IN ('owner', 'manager')
ON CONFLICT ("role_id", "permission_key") DO NOTHING;
