-- SH1 #530: notes on a finished sale, shown in its Activity tab. Append-only.
CREATE TABLE "sale_note" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "body" VARCHAR(1000) NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "sale_note_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "sale_note_tenant_id_sale_id_created_at_idx" ON "sale_note"("tenant_id", "sale_id", "created_at");

-- Tenant isolation, staged like every other tenant table (policies stay disabled until RLS is switched on).
CREATE POLICY pc_tenant_isolation ON sale_note
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE "sale_note" ADD CONSTRAINT "sale_note_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sale_note" ADD CONSTRAINT "sale_note_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sale"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sale_note" ADD CONSTRAINT "sale_note_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
