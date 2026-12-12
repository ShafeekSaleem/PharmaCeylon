-- Customer payments: money a customer pays back against sales bought on credit.

-- Credit is per customer, off until an owner or manager turns it on, with an optional limit.
ALTER TABLE "customer" ADD COLUMN "credit_allowed" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "credit_limit" DECIMAL(12,2);

ALTER TABLE "customer" ADD CONSTRAINT "customer_credit_limit_check"
  CHECK ("credit_limit" IS NULL OR "credit_limit" >= 0);

-- Customers already sold to on credit keep credit, with no limit, so nothing they do today breaks.
UPDATE "customer" c SET "credit_allowed" = true
WHERE EXISTS (
  SELECT 1 FROM "sale" s JOIN "sale_payment" p ON p."sale_id" = s."id" AND p."tenant_id" = s."tenant_id"
  WHERE s."tenant_id" = c."tenant_id" AND s."customer_id" = c."id" AND p."method" = 'credit'
);

CREATE TABLE "customer_payment" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "payment_no" VARCHAR(32) NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "reference" VARCHAR(128),
    "notes" VARCHAR(500),
    "shift_id" UUID,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voided_at" TIMESTAMP(3),
    "voided_by" UUID,
    "void_reason" VARCHAR(500),
    "request_id" UUID NOT NULL,

    CONSTRAINT "customer_payment_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "customer_payment_amount_check" CHECK ("amount" > 0),
    CONSTRAINT "customer_payment_method_check" CHECK ("method" IN ('cash', 'card', 'mobile_wallet')),
    CONSTRAINT "customer_payment_void_check" CHECK (
      ("voided_at" IS NULL AND "voided_by" IS NULL AND "void_reason" IS NULL)
      OR ("voided_at" IS NOT NULL AND "voided_by" IS NOT NULL AND "void_reason" IS NOT NULL)
    )
);

CREATE TABLE "customer_payment_allocation" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_payment_allocation_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "customer_payment_allocation_amount_check" CHECK ("amount" > 0)
);

CREATE INDEX "customer_payment_tenant_id_customer_id_created_at_idx" ON "customer_payment"("tenant_id", "customer_id", "created_at" DESC);
CREATE INDEX "customer_payment_tenant_id_shift_id_idx" ON "customer_payment"("tenant_id", "shift_id");
CREATE UNIQUE INDEX "customer_payment_tenant_id_id_key" ON "customer_payment"("tenant_id", "id");
CREATE UNIQUE INDEX "customer_payment_tenant_id_payment_no_key" ON "customer_payment"("tenant_id", "payment_no");
CREATE UNIQUE INDEX "customer_payment_tenant_id_request_id_key" ON "customer_payment"("tenant_id", "request_id");
CREATE INDEX "customer_payment_allocation_tenant_id_sale_id_idx" ON "customer_payment_allocation"("tenant_id", "sale_id");
CREATE UNIQUE INDEX "customer_payment_allocation_payment_id_sale_id_key" ON "customer_payment_allocation"("payment_id", "sale_id");

ALTER TABLE "customer_payment" ADD CONSTRAINT "customer_payment_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "customer_payment" ADD CONSTRAINT "customer_payment_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "customer_payment" ADD CONSTRAINT "customer_payment_tenant_id_shift_id_fkey" FOREIGN KEY ("tenant_id", "shift_id") REFERENCES "till_shift"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "customer_payment" ADD CONSTRAINT "customer_payment_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "customer_payment_allocation" ADD CONSTRAINT "customer_payment_allocation_tenant_id_payment_id_fkey" FOREIGN KEY ("tenant_id", "payment_id") REFERENCES "customer_payment"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "customer_payment_allocation" ADD CONSTRAINT "customer_payment_allocation_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Staged tenant policies, like every tenant table (RLS is activated separately).
CREATE POLICY pc_tenant_isolation ON customer_payment
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY pc_tenant_isolation ON customer_payment_allocation
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

-- Customer payment permissions. Granted to the built-in roles only when this statement adds the
-- permission, so re-running never hands one back to a role an owner has since switched it off.
WITH added AS (
  INSERT INTO "permission" ("key", "module", "label", "description") VALUES
    ('customers.collect_payment', 'customers', 'Take customer payments',
     'Record a customer paying back what they owe on credit, by cash, card or mobile wallet.')
  ON CONFLICT ("key") DO NOTHING
  RETURNING "key"
)
INSERT INTO "role_permission" ("id", "tenant_id", "role_id", "permission_key")
SELECT gen_random_uuid(), r."tenant_id", r."id", added."key"
FROM "role" r CROSS JOIN added
WHERE r."is_system" = true AND r."key" IN ('owner', 'manager', 'pharmacist', 'cashier')
ON CONFLICT ("role_id", "permission_key") DO NOTHING;

WITH added AS (
  INSERT INTO "permission" ("key", "module", "label", "description") VALUES
    ('customers.void_payment', 'customers', 'Reverse customer payments',
     'Reverse a customer payment taken by mistake, with a reason. What it paid goes back on what the customer owes.'),
    ('customers.manage_credit', 'customers', 'Set customer credit',
     'Allow a customer to buy on credit and set the most they may owe.')
  ON CONFLICT ("key") DO NOTHING
  RETURNING "key"
)
INSERT INTO "role_permission" ("id", "tenant_id", "role_id", "permission_key")
SELECT gen_random_uuid(), r."tenant_id", r."id", added."key"
FROM "role" r CROSS JOIN added
WHERE r."is_system" = true AND r."key" IN ('owner', 'manager')
ON CONFLICT ("role_id", "permission_key") DO NOTHING;
