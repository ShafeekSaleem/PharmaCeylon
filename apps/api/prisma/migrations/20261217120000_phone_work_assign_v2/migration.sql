-- Phone Work, phase 2 (17 Dec 2026): a manager can add a one-line note for the person they assign a
-- task to, and a time it is due by. The due time counts like a document's own deadline (overdue,
-- sort order, "due today").
ALTER TABLE "daily_work_item_state" ADD COLUMN "note" VARCHAR(200);
ALTER TABLE "daily_work_item_state" ADD COLUMN "due_at" TIMESTAMP(3);

-- Automatic priority: a decision that has waited this many hours is raised to high, and at the
-- second limit the pharmacy's owners get an alert. Both are tenant settings.
ALTER TABLE "tenant_settings" ADD COLUMN "work_decision_raise_hours" INTEGER NOT NULL DEFAULT 24;
ALTER TABLE "tenant_settings" ADD COLUMN "work_decision_alert_hours" INTEGER NOT NULL DEFAULT 48;
