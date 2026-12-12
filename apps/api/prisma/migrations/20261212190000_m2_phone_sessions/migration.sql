-- M2 #398 (Phase 1): mark logins opened by the PharmaCeylon phone app, so the sessions list can
-- name them and their refresh can last a shorter time than a browser's. Null for browsers and
-- counters, so existing rows need no backfill.

ALTER TABLE "session" ADD COLUMN "client" VARCHAR(16);
