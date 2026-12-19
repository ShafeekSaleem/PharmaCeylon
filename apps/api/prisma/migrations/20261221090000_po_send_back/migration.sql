-- Phone Phase 2 "Send back with a question": an approver returns a pending purchase order to
-- draft with a question for whoever raised it. The latest question and its answer are kept on the
-- order; every round is also in the audit trail.
ALTER TABLE "purchase_order" ADD COLUMN "sent_back_question" VARCHAR(500),
ADD COLUMN "sent_back_at" TIMESTAMP(3),
ADD COLUMN "sent_back_by" UUID,
ADD COLUMN "sent_back_answer" VARCHAR(500),
ADD COLUMN "sent_back_answered_at" TIMESTAMP(3);
