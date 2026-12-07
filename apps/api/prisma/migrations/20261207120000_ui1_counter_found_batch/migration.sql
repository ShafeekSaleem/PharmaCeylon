-- UI1 #205: the counter can say which batch and expiry actually arrived on a delivery line.
ALTER TABLE "counter_mismatch_report" ADD COLUMN "found_batch_no" VARCHAR(64);
ALTER TABLE "counter_mismatch_report" ADD COLUMN "found_expiry" DATE;
