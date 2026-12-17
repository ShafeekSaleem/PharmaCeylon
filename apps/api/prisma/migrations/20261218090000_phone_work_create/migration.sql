-- Phone Work phase 3: what a purchase order is for. Required on new orders from the phone (and,
-- later, the web); orders raised before this have none.
CREATE TYPE "PoPurpose" AS ENUM (
  'restock_low_stock',
  'customer_order',
  'replace_expired_damaged',
  'new_product',
  'seasonal_demand',
  'other'
);

ALTER TABLE "purchase_order"
  ADD COLUMN "purpose" "PoPurpose",
  ADD COLUMN "purpose_note" VARCHAR(200);
