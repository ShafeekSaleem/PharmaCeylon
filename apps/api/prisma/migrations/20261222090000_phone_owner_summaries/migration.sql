-- Phone app plan, Phase 3 item 1: the morning and day-close summaries pushed to owners and
-- managers. Both on by default; the day-close summary goes out at the picked time, pharmacy time.
ALTER TABLE "notification_preference" ADD COLUMN "phone_morning_summary" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "phone_close_summary" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "phone_close_summary_time" VARCHAR(5) NOT NULL DEFAULT '22:00';
