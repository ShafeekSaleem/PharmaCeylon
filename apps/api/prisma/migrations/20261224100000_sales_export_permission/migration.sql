-- SH1 #530 PR 8: exporting the Sales list is its own permission, owners and managers by
-- default. Custom roles opt in.
WITH added AS (
  INSERT INTO "permission" ("key", "module", "label", "description") VALUES
    ('sales.export', 'sales', 'Export sales history',
     'Download the Sales list as a CSV, for the dates, branches and filters shown. Customer columns also need "View customers".')
  ON CONFLICT ("key") DO NOTHING
  RETURNING "key"
)
INSERT INTO "role_permission" ("id", "tenant_id", "role_id", "permission_key")
SELECT gen_random_uuid(), r."tenant_id", r."id", added."key"
FROM "role" r CROSS JOIN added
WHERE r."is_system" = true AND r."key" IN ('owner', 'manager')
ON CONFLICT ("role_id", "permission_key") DO NOTHING;
