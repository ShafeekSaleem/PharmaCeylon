-- OB1 C: supplier and customer imports, listed and undoable for 7 days.
CREATE TABLE "data_import" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "kind" VARCHAR(20) NOT NULL,
    "file_name" VARCHAR(255) NOT NULL,
    "created" INTEGER NOT NULL,
    "merged" INTEGER NOT NULL,
    "skipped" INTEGER NOT NULL,
    "created_ids" JSONB NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "undone_at" TIMESTAMP(3),
    "undone_by" UUID,

    CONSTRAINT "data_import_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "data_import_kind_check" CHECK ("kind" IN ('suppliers', 'customers'))
);

CREATE INDEX "data_import_tenant_id_kind_created_at_idx" ON "data_import"("tenant_id", "kind", "created_at" DESC);

ALTER TABLE "data_import" ADD CONSTRAINT "data_import_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "data_import" ADD CONSTRAINT "data_import_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Staged tenant policy, like every tenant table (RLS is activated separately).
CREATE POLICY pc_tenant_isolation ON data_import
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
