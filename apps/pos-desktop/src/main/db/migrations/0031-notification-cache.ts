import type { Migration } from "../migrator";

/**
 * N1 #391 PR 5: the counter keeps the last notification list per person and branch, so the
 * drawer still shows it during an outage, and keeps read / dismiss / snooze made meanwhile until
 * the server confirms them. Neither holds money or stock; both are only a convenience copy.
 */
export const notificationCache: Migration = {
  version: 31,
  name: "notification-cache",
  up(db) {
    db.exec(`
      CREATE TABLE notification_cache (
        staff_user_id TEXT NOT NULL,
        branch_id     TEXT NOT NULL,
        payload_json  TEXT NOT NULL,
        fetched_at    TEXT NOT NULL,
        PRIMARY KEY (staff_user_id, branch_id)
      ) STRICT;
      CREATE TABLE notification_outbox (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        staff_user_id   TEXT NOT NULL,
        branch_id       TEXT NOT NULL,
        notification_id TEXT NOT NULL,
        action          TEXT NOT NULL CHECK (action IN ('read', 'archive', 'snooze')),
        preset          TEXT CHECK (preset IS NULL OR preset IN ('1h', 'tomorrow', '3d')),
        created_at      TEXT NOT NULL,
        CHECK ((action = 'snooze') = (preset IS NOT NULL))
      ) STRICT;
      CREATE INDEX notification_outbox_person ON notification_outbox (staff_user_id, branch_id, id);
    `);
  },
};
