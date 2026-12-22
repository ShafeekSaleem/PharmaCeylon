-- SH1 #530: Sales search (product, batch) and the batch trace find sales by their lines.
CREATE INDEX "sale_item_tenant_id_sale_id_idx" ON "sale_item"("tenant_id", "sale_id");
CREATE INDEX "sale_item_tenant_id_product_id_idx" ON "sale_item"("tenant_id", "product_id");
CREATE INDEX "sale_item_tenant_id_batch_id_idx" ON "sale_item"("tenant_id", "batch_id");
