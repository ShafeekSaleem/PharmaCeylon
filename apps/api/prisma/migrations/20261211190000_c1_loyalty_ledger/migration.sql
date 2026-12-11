-- C1 #397 (phase 1): customer loyalty ledger and programme settings.
--
-- Points and tiers belong to the pharmacy, not a branch. A member's balance is a cache of their
-- ledger rows; only LoyaltyService writes either (scripts/check-loyalty-writes.mjs), and
-- scripts/reconcile-loyalty.mjs checks they agree. Nothing is back-filled: loyalty stays off for
-- every pharmacy until the owner or a manager turns it on, and enrolment grants no back-dated
-- points.

CREATE TYPE "LoyaltyLedgerKind" AS ENUM ('earn', 'redeem', 'earn_reversal', 'redeem_reversal', 'expire', 'adjust');

CREATE TYPE "LoyaltyMemberStatus" AS ENUM ('active', 'left');

CREATE TYPE "LoyaltyTierChangeReason" AS ENUM ('enrolled', 'upgrade', 'downgrade', 'refund_undo', 'override', 'override_ended', 'left');

CREATE TABLE "loyalty_program" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "points_per_spend_unit" INTEGER NOT NULL DEFAULT 1,
    "spend_unit" DECIMAL(12,2) NOT NULL DEFAULT 100,
    "point_value" DECIMAL(12,2) NOT NULL DEFAULT 1,
    "expiry_months" INTEGER NOT NULL DEFAULT 12,
    "min_redeem_points" INTEGER NOT NULL DEFAULT 100,
    "max_redeem_percent" INTEGER NOT NULL DEFAULT 50,
    "earn_retail" BOOLEAN NOT NULL DEFAULT true,
    "earn_otc" BOOLEAN NOT NULL DEFAULT true,
    "earn_prescription_only" BOOLEAN NOT NULL DEFAULT false,
    "earn_controlled" BOOLEAN NOT NULL DEFAULT false,
    "credit_earns_when_paid" BOOLEAN NOT NULL DEFAULT true,
    "sms_code_length" INTEGER NOT NULL DEFAULT 6,
    "sms_code_ttl_seconds" INTEGER NOT NULL DEFAULT 300,
    "sms_code_max_attempts" INTEGER NOT NULL DEFAULT 3,
    "sms_provider" VARCHAR(64),
    "updated_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

CONSTRAINT "loyalty_program_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "loyalty_tier" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "rank" INTEGER NOT NULL,
    "name" VARCHAR(40) NOT NULL,
    "qualifying_spend" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "min_visits" INTEGER NOT NULL DEFAULT 0,
    "earn_multiplier" DECIMAL(4,2) NOT NULL DEFAULT 1,
    "member_discount_percent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "free_delivery" BOOLEAN NOT NULL DEFAULT false,
    "priority" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

CONSTRAINT "loyalty_tier_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "customer_loyalty" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "status" "LoyaltyMemberStatus" NOT NULL DEFAULT 'active',
    "enrolled_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "enrolled_by" UUID NOT NULL,
    "enrolled_branch_id" UUID,
    "consent_text" VARCHAR(1000) NOT NULL,
    "consent_at" TIMESTAMP(3) NOT NULL,
    "left_at" TIMESTAMP(3),
    "left_by" UUID,
    "tier_id" UUID,
    "tier_since" TIMESTAMP(3),
    "tier_held_until" TIMESTAMP(3),
    "override_tier_id" UUID,
    "override_reason" VARCHAR(500),
    "override_until" TIMESTAMP(3),
    "override_by" UUID,
    "points_balance" INTEGER NOT NULL DEFAULT 0,
    "balance_updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "qualifying_spend" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "qualifying_visits" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

CONSTRAINT "customer_loyalty_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "loyalty_ledger_entry" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "kind" "LoyaltyLedgerKind" NOT NULL,
    "points" INTEGER NOT NULL,
    "remaining_points" INTEGER,
    "expires_at" TIMESTAMP(3),
    "sale_id" UUID,
    "source_id" UUID,
    "branch_id" UUID,
    "actor_user_id" UUID,
    "reason" VARCHAR(500),
    "dedupe_key" VARCHAR(160) NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

CONSTRAINT "loyalty_ledger_entry_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "loyalty_point_allocation" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "debit_entry_id" UUID NOT NULL,
    "lot_entry_id" UUID NOT NULL,
    "points" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

CONSTRAINT "loyalty_point_allocation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "customer_tier_change" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "from_tier_id" UUID,
    "to_tier_id" UUID,
    "reason" "LoyaltyTierChangeReason" NOT NULL,
    "note" VARCHAR(500),
    "sale_id" UUID,
    "actor_user_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

CONSTRAINT "customer_tier_change_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "loyalty_program_tenant_id_key" ON "loyalty_program"("tenant_id");

CREATE UNIQUE INDEX "loyalty_tier_tenant_id_id_key" ON "loyalty_tier"("tenant_id", "id");

CREATE UNIQUE INDEX "loyalty_tier_tenant_id_rank_key" ON "loyalty_tier"("tenant_id", "rank");

CREATE UNIQUE INDEX "customer_loyalty_customer_id_key" ON "customer_loyalty"("customer_id");

CREATE INDEX "customer_loyalty_tenant_id_status_tier_id_idx" ON "customer_loyalty"("tenant_id", "status", "tier_id");

CREATE UNIQUE INDEX "customer_loyalty_tenant_id_id_key" ON "customer_loyalty"("tenant_id", "id");

CREATE INDEX "loyalty_ledger_entry_tenant_id_member_id_occurred_at_idx" ON "loyalty_ledger_entry"("tenant_id", "member_id", "occurred_at" DESC);

CREATE INDEX "loyalty_ledger_entry_tenant_id_sale_id_idx" ON "loyalty_ledger_entry"("tenant_id", "sale_id");

CREATE UNIQUE INDEX "loyalty_ledger_entry_tenant_id_id_key" ON "loyalty_ledger_entry"("tenant_id", "id");

CREATE UNIQUE INDEX "loyalty_ledger_entry_tenant_id_dedupe_key_key" ON "loyalty_ledger_entry"("tenant_id", "dedupe_key");

CREATE INDEX "loyalty_point_allocation_tenant_id_lot_entry_id_idx" ON "loyalty_point_allocation"("tenant_id", "lot_entry_id");

CREATE UNIQUE INDEX "loyalty_point_allocation_debit_entry_id_lot_entry_id_key" ON "loyalty_point_allocation"("debit_entry_id", "lot_entry_id");

CREATE INDEX "customer_tier_change_tenant_id_member_id_created_at_idx" ON "customer_tier_change"("tenant_id", "member_id", "created_at" DESC);

ALTER TABLE "loyalty_program" ADD CONSTRAINT "loyalty_program_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "loyalty_program" ADD CONSTRAINT "loyalty_program_tenant_id_updated_by_fkey" FOREIGN KEY ("tenant_id", "updated_by") REFERENCES "app_user"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "loyalty_tier" ADD CONSTRAINT "loyalty_tier_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "customer_loyalty" ADD CONSTRAINT "customer_loyalty_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "customer_loyalty" ADD CONSTRAINT "customer_loyalty_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "customer_loyalty" ADD CONSTRAINT "customer_loyalty_tenant_id_enrolled_by_fkey" FOREIGN KEY ("tenant_id", "enrolled_by") REFERENCES "app_user"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "customer_loyalty" ADD CONSTRAINT "customer_loyalty_tenant_id_enrolled_branch_id_fkey" FOREIGN KEY ("tenant_id", "enrolled_branch_id") REFERENCES "branch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "customer_loyalty" ADD CONSTRAINT "customer_loyalty_tenant_id_left_by_fkey" FOREIGN KEY ("tenant_id", "left_by") REFERENCES "app_user"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "customer_loyalty" ADD CONSTRAINT "customer_loyalty_tenant_id_tier_id_fkey" FOREIGN KEY ("tenant_id", "tier_id") REFERENCES "loyalty_tier"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "customer_loyalty" ADD CONSTRAINT "customer_loyalty_tenant_id_override_tier_id_fkey" FOREIGN KEY ("tenant_id", "override_tier_id") REFERENCES "loyalty_tier"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "customer_loyalty" ADD CONSTRAINT "customer_loyalty_tenant_id_override_by_fkey" FOREIGN KEY ("tenant_id", "override_by") REFERENCES "app_user"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "loyalty_ledger_entry" ADD CONSTRAINT "loyalty_ledger_entry_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "loyalty_ledger_entry" ADD CONSTRAINT "loyalty_ledger_entry_tenant_id_member_id_fkey" FOREIGN KEY ("tenant_id", "member_id") REFERENCES "customer_loyalty"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "loyalty_ledger_entry" ADD CONSTRAINT "loyalty_ledger_entry_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "loyalty_ledger_entry" ADD CONSTRAINT "loyalty_ledger_entry_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "loyalty_ledger_entry" ADD CONSTRAINT "loyalty_ledger_entry_tenant_id_actor_user_id_fkey" FOREIGN KEY ("tenant_id", "actor_user_id") REFERENCES "app_user"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "loyalty_point_allocation" ADD CONSTRAINT "loyalty_point_allocation_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "loyalty_point_allocation" ADD CONSTRAINT "loyalty_point_allocation_tenant_id_member_id_fkey" FOREIGN KEY ("tenant_id", "member_id") REFERENCES "customer_loyalty"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "loyalty_point_allocation" ADD CONSTRAINT "loyalty_point_allocation_tenant_id_debit_entry_id_fkey" FOREIGN KEY ("tenant_id", "debit_entry_id") REFERENCES "loyalty_ledger_entry"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "loyalty_point_allocation" ADD CONSTRAINT "loyalty_point_allocation_tenant_id_lot_entry_id_fkey" FOREIGN KEY ("tenant_id", "lot_entry_id") REFERENCES "loyalty_ledger_entry"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "customer_tier_change" ADD CONSTRAINT "customer_tier_change_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "customer_tier_change" ADD CONSTRAINT "customer_tier_change_tenant_id_member_id_fkey" FOREIGN KEY ("tenant_id", "member_id") REFERENCES "customer_loyalty"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "customer_tier_change" ADD CONSTRAINT "customer_tier_change_tenant_id_from_tier_id_fkey" FOREIGN KEY ("tenant_id", "from_tier_id") REFERENCES "loyalty_tier"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "customer_tier_change" ADD CONSTRAINT "customer_tier_change_tenant_id_to_tier_id_fkey" FOREIGN KEY ("tenant_id", "to_tier_id") REFERENCES "loyalty_tier"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "customer_tier_change" ADD CONSTRAINT "customer_tier_change_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "customer_tier_change" ADD CONSTRAINT "customer_tier_change_tenant_id_actor_user_id_fkey" FOREIGN KEY ("tenant_id", "actor_user_id") REFERENCES "app_user"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Settings stay within what the counter and the maths can work with.
ALTER TABLE "loyalty_program"
  ADD CONSTRAINT "loyalty_program_rates_check" CHECK (
    "points_per_spend_unit" >= 0 AND "spend_unit" > 0 AND "point_value" > 0
    AND "expiry_months" BETWEEN 1 AND 120
    AND "min_redeem_points" >= 0
    AND "max_redeem_percent" BETWEEN 0 AND 100
    AND "sms_code_length" BETWEEN 4 AND 10
    AND "sms_code_ttl_seconds" BETWEEN 60 AND 3600
    AND "sms_code_max_attempts" BETWEEN 1 AND 10
  );
ALTER TABLE "loyalty_tier"
  ADD CONSTRAINT "loyalty_tier_values_check" CHECK (
    "rank" >= 0 AND "qualifying_spend" >= 0 AND "min_visits" >= 0
    AND "earn_multiplier" > 0 AND "member_discount_percent" BETWEEN 0 AND 100
  );
-- A row never records zero points. Lots (positive rows) carry what is left and an expiry; debits
-- carry neither, and what is left of a lot is never more than the lot.
ALTER TABLE "loyalty_ledger_entry"
  ADD CONSTRAINT "loyalty_ledger_entry_points_check" CHECK ("points" <> 0),
  ADD CONSTRAINT "loyalty_ledger_entry_lot_check" CHECK (
    ("points" > 0 AND "remaining_points" IS NOT NULL AND "remaining_points" BETWEEN 0 AND "points" AND "expires_at" IS NOT NULL)
    OR ("points" < 0 AND "remaining_points" IS NULL AND "expires_at" IS NULL)
  ),
  ADD CONSTRAINT "loyalty_ledger_entry_kind_sign_check" CHECK (
    ("kind" IN ('earn', 'redeem_reversal') AND "points" > 0)
    OR ("kind" IN ('redeem', 'earn_reversal', 'expire') AND "points" < 0)
    OR "kind" = 'adjust'
  );
ALTER TABLE "loyalty_point_allocation"
  ADD CONSTRAINT "loyalty_point_allocation_points_check" CHECK ("points" > 0);
-- An override always has its reason and end date.
ALTER TABLE "customer_loyalty"
  ADD CONSTRAINT "customer_loyalty_override_check" CHECK (
    ("override_tier_id" IS NULL AND "override_until" IS NULL)
    OR ("override_tier_id" IS NOT NULL AND "override_until" IS NOT NULL AND "override_reason" IS NOT NULL)
  );

-- Expiry and spend walk a member's lots that still hold points, oldest expiry first.
CREATE INDEX "loyalty_ledger_entry_open_lots_idx"
  ON "loyalty_ledger_entry"("tenant_id", "member_id", "expires_at")
  WHERE "remaining_points" > 0;
-- The nightly expiry finds due lots across the pharmacy without scanning every member.
CREATE INDEX "loyalty_ledger_entry_due_lots_idx"
  ON "loyalty_ledger_entry"("tenant_id", "expires_at")
  WHERE "remaining_points" > 0;

-- Staged tenant policies, like every tenant table (RLS is activated separately).
CREATE POLICY pc_tenant_isolation ON loyalty_program
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY pc_tenant_isolation ON loyalty_tier
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY pc_tenant_isolation ON customer_loyalty
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY pc_tenant_isolation ON loyalty_ledger_entry
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY pc_tenant_isolation ON loyalty_point_allocation
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY pc_tenant_isolation ON customer_tier_change
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

-- C1 permissions. Granted to the built-in roles only when this statement adds the permission, so
-- re-running never hands one back to a role an owner has since switched it off. Custom roles keep
-- what their pharmacy chose.
WITH added AS (
  INSERT INTO "permission" ("key", "module", "label", "description") VALUES
    ('loyalty.view', 'loyalty', 'See loyalty points and tiers',
     'See a member''s tier, points balance, expiring points and perks on the customer page and the counter.'),
    ('loyalty.enrol', 'loyalty', 'Enrol customers in rewards',
     'Sign a customer up to the rewards programme with their mobile number and consent.'),
    ('loyalty.redeem', 'loyalty', 'Take points as a payment',
     'At an enrolled online counter, take points as part of a payment after the customer''s SMS code.')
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
    ('loyalty.adjust', 'loyalty', 'Adjust points',
     'Add or remove a member''s points with a reason. Recorded in the points ledger and the audit log.'),
    ('loyalty.configure', 'loyalty', 'Change loyalty settings',
     'Open Settings > Customer loyalty: turn the programme on or off and change rates, tiers, perks and limits.')
  ON CONFLICT ("key") DO NOTHING
  RETURNING "key"
)
INSERT INTO "role_permission" ("id", "tenant_id", "role_id", "permission_key")
SELECT gen_random_uuid(), r."tenant_id", r."id", added."key"
FROM "role" r CROSS JOIN added
WHERE r."is_system" = true AND r."key" IN ('owner', 'manager')
ON CONFLICT ("role_id", "permission_key") DO NOTHING;
