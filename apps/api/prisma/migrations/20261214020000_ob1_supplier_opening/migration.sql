-- OB1 C2: what the pharmacy owed a supplier when it moved to PharmaCeylon. Brought across on the
-- supplier import as one audited `opening` invoice per supplier, paid like any other invoice.
ALTER TYPE "SupplierInvoiceSource" ADD VALUE IF NOT EXISTS 'opening';

ALTER TABLE "supplier_invoice" ADD COLUMN "import_id" UUID;
CREATE INDEX "supplier_invoice_tenant_id_import_id_idx" ON "supplier_invoice"("tenant_id", "import_id");
ALTER TABLE "supplier_invoice" ADD CONSTRAINT "supplier_invoice_import_id_fkey" FOREIGN KEY ("import_id") REFERENCES "data_import"("id") ON DELETE SET NULL ON UPDATE CASCADE;
