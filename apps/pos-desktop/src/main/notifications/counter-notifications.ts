import type {
  CounterNotification,
  CounterNotificationAction,
  CounterNotificationsView,
} from "../../shared/ipc-contract";
import { ApiError, type ApiSession } from "../api/api-client";
import type { PosDatabase } from "../db/database";

type ServerList = {
  items: CounterNotification[];
  unread: number;
  bannerEnabled: boolean;
  asOf: string;
};

type Op = {
  id: number;
  notificationId: string;
  action: CounterNotificationAction;
  preset: string | null;
  createdAt: string;
};

/** Whoever is at this counter now, online or during an outage. */
export type CounterPerson = { staffUserId: string; branchId: string; online: boolean };

/** The server answers at most this many operations in one sync. */
const SYNC_BATCH = 100;

/**
 * N1 #391 PR 5: the counter's notifications. Online it reads `GET /notifications/counter` and
 * keeps a copy per person and branch; offline (or when the server can't be reached) it shows that
 * copy. Read, dismiss and snooze are written to an outbox first, applied to what the counter
 * shows straight away, and sent in order once the server answers; refused ones are dropped, so
 * the next read shows the server's truth.
 */
export class CounterNotificationsService {
  constructor(
    private readonly deps: {
      db: PosDatabase;
      api: ApiSession;
      person: () => CounterPerson | null;
      now?: () => Date;
    },
  ) {}

  private now() {
    return (this.deps.now ?? (() => new Date()))();
  }

  async list(): Promise<CounterNotificationsView | null> {
    const person = this.deps.person();
    if (!person) return null;
    if (person.online) {
      try {
        await this.flush(person);
        const fresh = await this.deps.api.request<ServerList>("GET", "/notifications/counter", {
          branchId: person.branchId,
        });
        this.save(person, fresh);
        return this.view(person, fresh, false);
      } catch (error) {
        // A server from before this route has no counter notifications to show.
        if (error instanceof ApiError && error.status === 404) return null;
        // An unreachable server is an outage for this list; anything else is a real failure.
        if (!(error instanceof ApiError) || error.status !== 0) throw error;
      }
    }
    const cached = this.cached(person);
    if (!cached) return null;
    return this.view(person, cached, true);
  }

  async act(input: {
    ids: string[];
    action: CounterNotificationAction;
    preset?: "1h" | "tomorrow" | "3d";
  }): Promise<CounterNotificationsView | null> {
    const person = this.deps.person();
    if (!person) return null;
    if (input.action === "snooze" && !input.preset) {
      throw new Error("Choose how long to snooze for.");
    }
    const insert = this.deps.db.prepare(
      `INSERT INTO notification_outbox (staff_user_id, branch_id, notification_id, action, preset, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    const at = this.now().toISOString();
    this.deps.db.transaction(() => {
      for (const id of input.ids) {
        insert.run(
          person.staffUserId,
          person.branchId,
          id,
          input.action,
          input.action === "snooze" ? input.preset! : null,
          at,
        );
      }
    })();
    return this.list();
  }

  /** Sends what is waiting, oldest first. Stops quietly when the server can't be reached. */
  private async flush(person: CounterPerson) {
    for (;;) {
      const ops = this.pending(person).slice(0, SYNC_BATCH);
      if (!ops.length) return;
      await this.deps.api.request("PATCH", "/notifications/counter/sync", {
        branchId: person.branchId,
        body: {
          ops: ops.map((op) => ({
            id: op.notificationId,
            action: op.action,
            ...(op.preset ? { preset: op.preset, at: op.createdAt } : {}),
          })),
        },
      });
      // Done or refused, the server has answered for each: the next read shows its result.
      this.deps.db
        .prepare(
          `DELETE FROM notification_outbox WHERE staff_user_id = ? AND branch_id = ? AND id <= ?`,
        )
        .run(person.staffUserId, person.branchId, ops[ops.length - 1]!.id);
    }
  }

  private pending(person: CounterPerson): Op[] {
    return this.deps.db
      .prepare(
        `SELECT id, notification_id AS notificationId, action, preset, created_at AS createdAt
         FROM notification_outbox WHERE staff_user_id = ? AND branch_id = ? ORDER BY id`,
      )
      .all(person.staffUserId, person.branchId) as Op[];
  }

  private save(person: CounterPerson, list: ServerList) {
    this.deps.db
      .prepare(
        `INSERT INTO notification_cache (staff_user_id, branch_id, payload_json, fetched_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT (staff_user_id, branch_id) DO UPDATE
         SET payload_json = excluded.payload_json, fetched_at = excluded.fetched_at`,
      )
      .run(person.staffUserId, person.branchId, JSON.stringify(list), this.now().toISOString());
  }

  private cached(person: CounterPerson): ServerList | null {
    const row = this.deps.db
      .prepare(
        `SELECT payload_json AS payload FROM notification_cache WHERE staff_user_id = ? AND branch_id = ?`,
      )
      .get(person.staffUserId, person.branchId) as { payload: string } | undefined;
    if (!row) return null;
    try {
      return JSON.parse(row.payload) as ServerList;
    } catch {
      return null;
    }
  }

  /** The list with what this counter did since applied: read, gone (dismissed or snoozed). */
  private view(person: CounterPerson, list: ServerList, offline: boolean): CounterNotificationsView {
    const ops = this.pending(person);
    const gone = new Set(ops.filter((op) => op.action !== "read").map((op) => op.notificationId));
    const read = new Set(ops.filter((op) => op.action === "read").map((op) => op.notificationId));
    const at = this.now().toISOString();
    const items = list.items
      .filter((item) => !gone.has(item.id))
      .map((item) => (read.has(item.id) && !item.readAt ? { ...item, readAt: at } : item));
    return {
      items,
      unread: items.filter((item) => !item.readAt).length,
      bannerEnabled: list.bannerEnabled,
      asOf: list.asOf,
      offline,
      pending: ops.length,
    };
  }
}
