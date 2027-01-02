-- PD1 #559: a selling price on the product, a branch's own price, the NMRA maximum, a price
-- history, and several barcodes per product. What counters charge does not change here: they keep
-- reading the price on each batch.
-- CreateEnum
CREATE TYPE "ProductBarcodeSource" AS ENUM ('entered', 'import', 'made');

-- CreateEnum
CREATE TYPE "ProductPriceKind" AS ENUM ('selling', 'branch', 'maximum');

-- AlterTable
ALTER TABLE "product" ADD COLUMN     "max_retail_price" DECIMAL(12,2),
ADD COLUMN     "selling_price" DECIMAL(12,2);

-- AlterTable
ALTER TABLE "batch" ADD COLUMN     "max_retail_price" DECIMAL(12,2);

-- CreateTable
CREATE TABLE "product_barcode" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "label" VARCHAR(64),
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "source" "ProductBarcodeSource" NOT NULL DEFAULT 'entered',
    "created_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_barcode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_branch_price" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "selling_price" DECIMAL(12,2) NOT NULL,
    "updated_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "product_branch_price_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_price_change" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "branch_id" UUID,
    "kind" "ProductPriceKind" NOT NULL,
    "old_price" DECIMAL(12,2),
    "new_price" DECIMAL(12,2),
    "applied_to_stock" BOOLEAN NOT NULL DEFAULT true,
    "batches_changed" INTEGER NOT NULL DEFAULT 0,
    "source" VARCHAR(24) NOT NULL,
    "changed_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_price_change_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "product_barcode_tenant_id_product_id_idx" ON "product_barcode"("tenant_id", "product_id");

-- CreateIndex
CREATE UNIQUE INDEX "product_barcode_tenant_id_code_key" ON "product_barcode"("tenant_id", "code");

-- CreateIndex
CREATE INDEX "product_branch_price_tenant_id_branch_id_idx" ON "product_branch_price"("tenant_id", "branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "product_branch_price_tenant_id_product_id_branch_id_key" ON "product_branch_price"("tenant_id", "product_id", "branch_id");

-- CreateIndex
CREATE INDEX "product_price_change_tenant_id_product_id_created_at_idx" ON "product_price_change"("tenant_id", "product_id", "created_at");

-- AddForeignKey
ALTER TABLE "product_barcode" ADD CONSTRAINT "product_barcode_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_barcode" ADD CONSTRAINT "product_barcode_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_branch_price" ADD CONSTRAINT "product_branch_price_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_branch_price" ADD CONSTRAINT "product_branch_price_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_branch_price" ADD CONSTRAINT "product_branch_price_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_price_change" ADD CONSTRAINT "product_price_change_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_price_change" ADD CONSTRAINT "product_price_change_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_price_change" ADD CONSTRAINT "product_price_change_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_price_change" ADD CONSTRAINT "product_price_change_changed_by_fkey" FOREIGN KEY ("changed_by") REFERENCES "app_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "product_barcode" ADD CONSTRAINT "product_barcode_quantity_check" CHECK ("quantity" >= 1 AND (NOT "is_primary" OR "quantity" = 1));
-- At most one main barcode per product.
CREATE UNIQUE INDEX "product_barcode_one_primary_key" ON "product_barcode"("tenant_id", "product_id") WHERE "is_primary";

-- Tenant isolation, staged like every other tenant table (policies stay disabled until RLS is switched on).
CREATE POLICY pc_tenant_isolation ON product_barcode
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY pc_tenant_isolation ON product_branch_price
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY pc_tenant_isolation ON product_price_change
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

-- Each product's price starts as the one most of its held stock sells at now (then the newest
-- batch). Products whose batches have no price stay without one.
UPDATE "product" p
SET "selling_price" = pick."selling_price"
FROM (
  SELECT DISTINCT ON (t."tenant_id", t."product_id") t."tenant_id", t."product_id", t."selling_price"
  FROM (
    SELECT b."tenant_id", b."product_id", b."selling_price",
           SUM(GREATEST(COALESCE(bs."on_hand_qty", 0), 0)) AS units,
           MAX(b."received_at") AS newest
    FROM "batch" b
    LEFT JOIN "batch_stock" bs ON bs."batch_id" = b."id"
    WHERE b."selling_price" > 0
    GROUP BY b."tenant_id", b."product_id", b."selling_price"
  ) t
  ORDER BY t."tenant_id", t."product_id", t.units DESC, t.newest DESC
) pick
WHERE pick."tenant_id" = p."tenant_id" AND pick."product_id" = p."id";

-- One owner per barcode. Where two products share one today, the one being sold keeps it (then
-- active, then oldest); the other still shows its code and is listed as a clash to settle. Inner
-- spaces don't count, and a 12-digit UPC is the same code as its 13-digit EAN with a leading zero.
INSERT INTO "product_barcode" ("id", "tenant_id", "product_id", "code", "quantity", "is_primary", "source")
SELECT gen_random_uuid(), w."tenant_id", w."id", w."code", 1, true, 'import'
FROM (
  SELECT DISTINCT ON (c."tenant_id", c."same_code") c."tenant_id", c."id", c."code"
  FROM (
    SELECT p.*, n."code", CASE WHEN n."code" ~ '^[0-9]{12}$' THEN '0' || n."code" ELSE n."code" END AS "same_code"
    FROM "product" p
    CROSS JOIN LATERAL (SELECT regexp_replace(COALESCE(p."barcode", ''), '\s', '', 'g') AS "code") n
    WHERE n."code" <> '' AND LENGTH(n."code") <= 64
  ) c
  ORDER BY c."tenant_id", c."same_code", (c."range_status" = 'RANGED') DESC, c."is_active" DESC, c."created_at", c."id"
) w;

-- Changing prices is its own permission, owners and managers by default.
WITH added AS (
  INSERT INTO "permission" ("key", "module", "label", "description") VALUES
    ('products.price', 'products', 'Change prices',
     'Set what a product sells for, a branch''s own price and the NMRA maximum price.')
  ON CONFLICT ("key") DO NOTHING
  RETURNING "key"
)
INSERT INTO "role_permission" ("id", "tenant_id", "role_id", "permission_key")
SELECT gen_random_uuid(), r."tenant_id", r."id", added."key"
FROM "role" r CROSS JOIN added
WHERE r."is_system" = true AND r."key" IN ('owner', 'manager')
ON CONFLICT ("role_id", "permission_key") DO NOTHING;
