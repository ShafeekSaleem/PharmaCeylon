-- UI1 #205, decision 2: a branch's quick keys, the products its counters add with Ctrl + 1–6.
CREATE TABLE "branch_quick_keys" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "product_ids" UUID[],
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_by_user_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "branch_quick_keys_pkey" PRIMARY KEY ("id"),
    -- Backstops for the service's checks: six keys at most, and a version that only counts up.
    CONSTRAINT "branch_quick_keys_at_most_six" CHECK (cardinality("product_ids") <= 6),
    CONSTRAINT "branch_quick_keys_version_positive" CHECK ("version" >= 1)
);

CREATE UNIQUE INDEX "branch_quick_keys_tenant_id_branch_id_key" ON "branch_quick_keys"("tenant_id", "branch_id");

ALTER TABLE "branch_quick_keys" ADD CONSTRAINT "branch_quick_keys_tenant_id_branch_id_fkey"
  FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branch"("tenant_id", "id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- Staged tenant isolation, disabled like every other table's until the controlled rollout.
CREATE POLICY pc_tenant_isolation ON branch_quick_keys
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
