-- OB1 C3: opening balances (what a customer owed, and their loyalty points, when the pharmacy
-- moved to PharmaCeylon), recorded as their own audited entries and settled like credit sales.
CREATE TABLE "customer_opening_balance" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "branch_id" UUID,
    "amount" DECIMAL(12,2) NOT NULL,
    "points" INTEGER NOT NULL DEFAULT 0,
    "owed_since" TIMESTAMP(3) NOT NULL,
    "points_posted_at" TIMESTAMP(3),
    "import_id" UUID,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_opening_balance_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "customer_opening_balance_amount_check" CHECK ("amount" >= 0),
    CONSTRAINT "customer_opening_balance_points_check" CHECK ("points" >= 0)
);

CREATE UNIQUE INDEX "customer_opening_balance_customer_id_key" ON "customer_opening_balance"("customer_id");
CREATE INDEX "customer_opening_balance_tenant_id_import_id_idx" ON "customer_opening_balance"("tenant_id", "import_id");

ALTER TABLE "customer_opening_balance" ADD CONSTRAINT "customer_opening_balance_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "customer_opening_balance" ADD CONSTRAINT "customer_opening_balance_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "customer_opening_balance" ADD CONSTRAINT "customer_opening_balance_import_id_fkey" FOREIGN KEY ("import_id") REFERENCES "data_import"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "customer_opening_balance" ADD CONSTRAINT "customer_opening_balance_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A payment now settles a credit sale or an opening balance, never both on one line.
ALTER TABLE "customer_payment_allocation" ALTER COLUMN "sale_id" DROP NOT NULL;
ALTER TABLE "customer_payment_allocation" ADD COLUMN "opening_balance_id" UUID;
ALTER TABLE "customer_payment_allocation" ADD CONSTRAINT "customer_payment_allocation_target_check"
  CHECK (num_nonnulls("sale_id", "opening_balance_id") = 1);
CREATE UNIQUE INDEX "customer_payment_allocation_payment_id_opening_balance_id_key" ON "customer_payment_allocation"("payment_id", "opening_balance_id");
CREATE INDEX "customer_payment_allocation_tenant_id_opening_balance_id_idx" ON "customer_payment_allocation"("tenant_id", "opening_balance_id");
ALTER TABLE "customer_payment_allocation" ADD CONSTRAINT "customer_payment_allocation_opening_balance_id_fkey" FOREIGN KEY ("opening_balance_id") REFERENCES "customer_opening_balance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Staged tenant policy, like every tenant table (RLS is activated separately).
CREATE POLICY pc_tenant_isolation ON customer_opening_balance
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
