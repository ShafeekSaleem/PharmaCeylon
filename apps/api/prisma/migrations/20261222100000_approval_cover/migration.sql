-- Phone app plan, Phase 3 item 6: an owner hands their approvals to a manager for set dates.
-- While a cover runs, the manager may approve requests they raised themselves at the covered
-- branches (AccessService). Content never changes; ending a cover early is recorded once.
CREATE TABLE "approval_cover" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "grantor_user_id" UUID NOT NULL,
    "cover_user_id" UUID NOT NULL,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "reason" VARCHAR(200),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMP(3),
    "revoked_by" UUID,
    CONSTRAINT "approval_cover_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "approval_cover_dates_check" CHECK ("ends_at" > "starts_at"),
    CONSTRAINT "approval_cover_not_self_check" CHECK ("grantor_user_id" <> "cover_user_id")
);

CREATE TABLE "approval_cover_branch" (
    "cover_id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    CONSTRAINT "approval_cover_branch_pkey" PRIMARY KEY ("cover_id","branch_id")
);

CREATE INDEX "approval_cover_tenant_id_cover_user_id_ends_at_idx" ON "approval_cover"("tenant_id", "cover_user_id", "ends_at");
CREATE INDEX "approval_cover_tenant_id_grantor_user_id_ends_at_idx" ON "approval_cover"("tenant_id", "grantor_user_id", "ends_at");
CREATE INDEX "approval_cover_branch_tenant_id_branch_id_idx" ON "approval_cover_branch"("tenant_id", "branch_id");

ALTER TABLE "approval_cover" ADD CONSTRAINT "approval_cover_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "approval_cover_branch" ADD CONSTRAINT "approval_cover_branch_cover_id_fkey" FOREIGN KEY ("cover_id") REFERENCES "approval_cover"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "approval_cover_branch" ADD CONSTRAINT "approval_cover_branch_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Staged tenant policies, like every tenant table (RLS is activated separately).
CREATE POLICY pc_tenant_isolation ON approval_cover
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY pc_tenant_isolation ON approval_cover_branch
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
