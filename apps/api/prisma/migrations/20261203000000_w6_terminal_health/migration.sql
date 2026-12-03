-- W6 #68 Phase C: what the counter reports about itself with each check-in (disk space, trusted
-- time, backups, records not yet on the server), for the offline-counter card. Telemetry, never
-- evidence; null from desktops that don't send it.
ALTER TABLE "terminal_check_in" ADD COLUMN "health" JSONB;
ALTER TABLE "terminal_check_in" ADD COLUMN "health_reported_at" TIMESTAMP(3);
ALTER TABLE terminal_check_in ADD CONSTRAINT terminal_check_in_health_check
  CHECK ((health IS NULL) = (health_reported_at IS NULL)
    AND (health IS NULL OR jsonb_typeof(health) = 'object'));
