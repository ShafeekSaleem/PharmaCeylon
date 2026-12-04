-- P6 #52: reviewing an offline incident note and resolving collected-not-sold card money.
-- Both are management records beside the immutable evidence: nothing here posts or changes a sale,
-- receipt, stock movement, cash movement or card charge. The signed support record and the
-- collected payment stay exactly as received; a review or resolution is one retained row against
-- them, so the queues can stop listing the item and the history still says who closed it and why.

CREATE TYPE "OfflineCollectedPaymentResolutionKind" AS ENUM ('refunded_to_customer', 'applied_to_sale');

CREATE TABLE "offline_incident_review" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "support_record_id" UUID NOT NULL,
    "reviewed_by" UUID NOT NULL,
    "reviewed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" VARCHAR(500) NOT NULL,

    CONSTRAINT "offline_incident_review_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "offline_incident_review_shape" CHECK (length(btrim("note")) > 0)
);
CREATE UNIQUE INDEX "offline_incident_review_support_record_id_key" ON "offline_incident_review"("support_record_id");
CREATE INDEX "offline_incident_review_tenant_id_branch_id_reviewed_at_idx" ON "offline_incident_review"("tenant_id", "branch_id", "reviewed_at");
ALTER TABLE "offline_incident_review" ADD CONSTRAINT "offline_incident_review_support_record_fkey"
  FOREIGN KEY ("support_record_id") REFERENCES "offline_support_record"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE TABLE "offline_collected_payment_resolution" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "kind" "OfflineCollectedPaymentResolutionKind" NOT NULL,
    "resolved_by" UUID NOT NULL,
    "resolved_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" VARCHAR(500) NOT NULL,
    -- refunded_to_customer: the card provider's reference for the refund or reversal (done on the
    -- card machine or provider portal, never by this system).
    "refund_reference" VARCHAR(64),
    -- applied_to_sale: the sale the customer was charged for after all.
    "sale_id" UUID,

    CONSTRAINT "offline_collected_payment_resolution_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "offline_collected_payment_resolution_shape" CHECK (
      length(btrim("note")) > 0 AND (
        ("kind" = 'refunded_to_customer' AND "refund_reference" IS NOT NULL AND length(btrim("refund_reference")) > 0 AND "sale_id" IS NULL)
        OR ("kind" = 'applied_to_sale' AND "sale_id" IS NOT NULL AND "refund_reference" IS NULL)
      )
    )
);
CREATE UNIQUE INDEX "offline_collected_payment_resolution_payment_id_key" ON "offline_collected_payment_resolution"("payment_id");
CREATE INDEX "offline_collected_payment_resolution_tenant_id_branch_id_re_idx" ON "offline_collected_payment_resolution"("tenant_id", "branch_id", "resolved_at");
ALTER TABLE "offline_collected_payment_resolution" ADD CONSTRAINT "offline_collected_payment_resolution_payment_fkey"
  FOREIGN KEY ("payment_id") REFERENCES "offline_collected_payment"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE FUNCTION pc_recovery_resolution_retained() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Reviews and resolutions are kept as they were recorded';
END;
$$;
CREATE TRIGGER offline_incident_review_retained BEFORE UPDATE OR DELETE ON "offline_incident_review"
  FOR EACH ROW EXECUTE FUNCTION pc_recovery_resolution_retained();
CREATE TRIGGER offline_collected_payment_resolution_retained BEFORE UPDATE OR DELETE ON "offline_collected_payment_resolution"
  FOR EACH ROW EXECUTE FUNCTION pc_recovery_resolution_retained();

CREATE POLICY pc_tenant_isolation ON offline_incident_review
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY pc_tenant_isolation ON offline_collected_payment_resolution
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
