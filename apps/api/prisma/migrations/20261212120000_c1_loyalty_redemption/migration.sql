-- C1 #397 phase 3b: spending points at an online counter after an SMS code.

-- Points as a tender. Added on its own: the new value is not used in this migration.
ALTER TYPE "PaymentMethod" ADD VALUE 'loyalty_points';

-- One-time codes texted to a member before their points are spent. Only a hash is kept.
CREATE TABLE "loyalty_redemption_code" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "work_session_id" UUID NOT NULL,
    "requested_by" UUID NOT NULL,
    "points" INTEGER NOT NULL,
    "point_value" DECIMAL(12,2) NOT NULL,
    "code_hash" VARCHAR(64) NOT NULL,
    "sent_to_hint" VARCHAR(16) NOT NULL,
    "provider" VARCHAR(64) NOT NULL,
    "provider_message_id" VARCHAR(128),
    "expires_at" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL,
    "verified_at" TIMESTAMP(3),
    "used_at" TIMESTAMP(3),
    "sale_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loyalty_redemption_code_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "loyalty_redemption_code_values_check" CHECK (
        "points" > 0 AND "point_value" > 0
        AND "max_attempts" BETWEEN 1 AND 10
        AND "attempts" >= 0 AND "attempts" <= "max_attempts"
        AND length("code_hash") = 64
    ),
    -- Used means used by a sale, and only a checked code can be used.
    CONSTRAINT "loyalty_redemption_code_use_check" CHECK (
        ("used_at" IS NULL AND "sale_id" IS NULL)
        OR ("used_at" IS NOT NULL AND "sale_id" IS NOT NULL AND "verified_at" IS NOT NULL)
    )
);

CREATE UNIQUE INDEX "loyalty_redemption_code_sale_id_key" ON "loyalty_redemption_code"("sale_id");
CREATE INDEX "loyalty_redemption_code_tenant_id_member_id_created_at_idx" ON "loyalty_redemption_code"("tenant_id", "member_id", "created_at" DESC);
CREATE UNIQUE INDEX "loyalty_redemption_code_tenant_id_id_key" ON "loyalty_redemption_code"("tenant_id", "id");

ALTER TABLE "loyalty_redemption_code" ADD CONSTRAINT "loyalty_redemption_code_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "loyalty_redemption_code" ADD CONSTRAINT "loyalty_redemption_code_tenant_id_member_id_fkey" FOREIGN KEY ("tenant_id", "member_id") REFERENCES "customer_loyalty"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "loyalty_redemption_code" ADD CONSTRAINT "loyalty_redemption_code_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "loyalty_redemption_code" ADD CONSTRAINT "loyalty_redemption_code_tenant_id_requested_by_fkey" FOREIGN KEY ("tenant_id", "requested_by") REFERENCES "app_user"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "loyalty_redemption_code" ADD CONSTRAINT "loyalty_redemption_code_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Staged tenant policy, like every tenant table (RLS is activated separately).
CREATE POLICY pc_tenant_isolation ON loyalty_redemption_code
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
