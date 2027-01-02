-- PD1 #559: how many tablets, capsules or millilitres one sellable unit holds ("strip of 10").
ALTER TABLE "product" ADD COLUMN "unit_holds" INTEGER;
ALTER TABLE "product" ADD CONSTRAINT "product_unit_holds_check" CHECK ("unit_holds" IS NULL OR "unit_holds" > 0);
