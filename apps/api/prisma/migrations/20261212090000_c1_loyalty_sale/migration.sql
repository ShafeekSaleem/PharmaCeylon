-- C1 #397 phase 2: what each member's sale counted for, so voids and refunds take back points in
-- proportion to the eligible value returned, and tiers read 12-month spend and visits from one
-- place. Written only by LoyaltyService (scripts/check-loyalty-writes.mjs).

CREATE TABLE "loyalty_sale" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "sold_at" TIMESTAMP(3) NOT NULL,
    "eligible_amount" DECIMAL(12,2) NOT NULL,
    "earning_amount" DECIMAL(12,2) NOT NULL,
    "earn_multiplier" DECIMAL(4,2) NOT NULL,
    "earned_points" INTEGER NOT NULL DEFAULT 0,
    "refunded_eligible_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "reversed_points" INTEGER NOT NULL DEFAULT 0,
    "lines" JSONB NOT NULL,
    "counted" BOOLEAN NOT NULL DEFAULT true,
    "voided_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "loyalty_sale_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "loyalty_sale_amounts_check" CHECK (
        "eligible_amount" >= 0
        AND "earning_amount" >= 0 AND "earning_amount" <= "eligible_amount"
        AND "refunded_eligible_amount" >= 0 AND "refunded_eligible_amount" <= "eligible_amount"
    ),
    CONSTRAINT "loyalty_sale_points_check" CHECK (
        "earned_points" >= 0 AND "reversed_points" >= 0 AND "reversed_points" <= "earned_points"
    ),
    CONSTRAINT "loyalty_sale_multiplier_check" CHECK ("earn_multiplier" > 0),
    CONSTRAINT "loyalty_sale_lines_check" CHECK (jsonb_typeof("lines") = 'array')
);

CREATE INDEX "loyalty_sale_tenant_id_member_id_sold_at_idx" ON "loyalty_sale"("tenant_id", "member_id", "sold_at" DESC);
CREATE UNIQUE INDEX "loyalty_sale_tenant_id_id_key" ON "loyalty_sale"("tenant_id", "id");
CREATE UNIQUE INDEX "loyalty_sale_sale_id_key" ON "loyalty_sale"("sale_id");

ALTER TABLE "loyalty_sale" ADD CONSTRAINT "loyalty_sale_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "loyalty_sale" ADD CONSTRAINT "loyalty_sale_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "loyalty_sale" ADD CONSTRAINT "loyalty_sale_tenant_id_member_id_fkey" FOREIGN KEY ("tenant_id", "member_id") REFERENCES "customer_loyalty"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "loyalty_sale" ADD CONSTRAINT "loyalty_sale_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Staged tenant policy, like every tenant table (RLS is activated separately).
CREATE POLICY pc_tenant_isolation ON loyalty_sale
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
