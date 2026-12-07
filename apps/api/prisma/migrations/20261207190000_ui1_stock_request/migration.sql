-- UI1 #205 Phase 4 ("Request transfer"): a branch that is short asks another branch for stock.
-- Nothing moves and nothing is reserved here: the branch asked answers with a normal transfer
-- (its own batches, approval and counter dispatch) or declines with a reason.
CREATE TYPE "StockRequestStatus" AS ENUM ('open', 'sent', 'declined', 'cancelled');

CREATE TABLE "stock_request" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "from_branch_id" UUID NOT NULL,
    "to_branch_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "qty" INTEGER NOT NULL,
    "needed_by" DATE,
    "note" VARCHAR(500),
    "status" "StockRequestStatus" NOT NULL DEFAULT 'open',
    "requested_by" UUID NOT NULL,
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_by" UUID,
    "decided_at" TIMESTAMP(3),
    "decline_reason" VARCHAR(500),
    "transfer_id" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stock_request_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "stock_request_qty_check" CHECK ("qty" > 0),
    CONSTRAINT "stock_request_branches_check" CHECK ("from_branch_id" <> "to_branch_id"),
    -- Sent means a transfer answers it; nothing else carries one.
    CONSTRAINT "stock_request_transfer_check" CHECK (("status" = 'sent') = ("transfer_id" IS NOT NULL))
);

CREATE UNIQUE INDEX "stock_request_transfer_id_key" ON "stock_request"("transfer_id");
CREATE INDEX "stock_request_tenant_from_status_idx" ON "stock_request"("tenant_id", "from_branch_id", "status");
CREATE INDEX "stock_request_tenant_to_status_idx" ON "stock_request"("tenant_id", "to_branch_id", "status");
-- One open request per product between the same two branches: asking twice is a mistake.
CREATE UNIQUE INDEX "stock_request_one_open_key" ON "stock_request"("tenant_id", "from_branch_id", "to_branch_id", "product_id")
  WHERE "status" = 'open';

ALTER TABLE "stock_request" ADD CONSTRAINT "stock_request_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_request" ADD CONSTRAINT "stock_request_from_branch_id_fkey"
  FOREIGN KEY ("tenant_id", "from_branch_id") REFERENCES "branch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_request" ADD CONSTRAINT "stock_request_to_branch_id_fkey"
  FOREIGN KEY ("tenant_id", "to_branch_id") REFERENCES "branch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_request" ADD CONSTRAINT "stock_request_product_id_fkey"
  FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_request" ADD CONSTRAINT "stock_request_requested_by_fkey"
  FOREIGN KEY ("tenant_id", "requested_by") REFERENCES "app_user"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_request" ADD CONSTRAINT "stock_request_decided_by_fkey"
  FOREIGN KEY ("tenant_id", "decided_by") REFERENCES "app_user"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_request" ADD CONSTRAINT "stock_request_transfer_id_fkey"
  FOREIGN KEY ("transfer_id") REFERENCES "transfer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Staged tenant policy, like every tenant table (RLS is activated separately).
CREATE POLICY pc_tenant_isolation ON stock_request
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
