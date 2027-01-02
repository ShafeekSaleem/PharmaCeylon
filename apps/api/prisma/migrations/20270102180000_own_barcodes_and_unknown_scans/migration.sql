-- PD1 #559: codes the pharmacy makes itself, and codes a counter scanned that no product has.
-- AlterTable
ALTER TABLE "tenant_settings" ADD COLUMN     "own_barcode_serial" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "unknown_barcode" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "scans" INTEGER NOT NULL DEFAULT 1,
    "last_branch_id" UUID,
    "last_scanned_by" UUID,
    "first_scanned_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_scanned_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ignored_at" TIMESTAMP(3),
    "ignored_by" UUID,

    CONSTRAINT "unknown_barcode_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "unknown_barcode_tenant_id_code_key" ON "unknown_barcode"("tenant_id", "code");

-- CreateIndex
CREATE INDEX "unknown_barcode_tenant_id_ignored_at_last_scanned_at_idx" ON "unknown_barcode"("tenant_id", "ignored_at", "last_scanned_at");

-- AddForeignKey
ALTER TABLE "unknown_barcode" ADD CONSTRAINT "unknown_barcode_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unknown_barcode" ADD CONSTRAINT "unknown_barcode_last_branch_id_fkey" FOREIGN KEY ("last_branch_id") REFERENCES "branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unknown_barcode" ADD CONSTRAINT "unknown_barcode_last_scanned_by_fkey" FOREIGN KEY ("last_scanned_by") REFERENCES "app_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Tenant isolation, staged like every other tenant table (policies stay disabled until RLS is switched on).
CREATE POLICY pc_tenant_isolation ON unknown_barcode
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
