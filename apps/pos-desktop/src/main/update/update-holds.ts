import type { PosDatabase } from "../db/database";
import { checkoutSyncPause, journalNeedsRecovery } from "../terminal/reconnect-drain";

/**
 * P7 #53: what keeps this counter from installing an app update right now.
 *
 * An update restarts the app and may upgrade the local store's schema. Every record the server
 * has not confirmed yet must be safely accepted first: if the new version (or a rollback to an
 * older one) could not read the store, nothing unsent should be stranded in it. So an update
 * waits for:
 *   - an outage's reconnect drain, and offline journal entries the server has not accepted;
 *   - a journal that disagrees with the server's (it needs online recovery on this version);
 *   - online sales and signed actions sent with no confirmed outcome.
 * A cart on screen is not a hold: the renderer asks before restarting.
 */
export type UpdateHold =
  | { kind: "draining"; waiting: number }
  | { kind: "unsent_offline"; waiting: number }
  | { kind: "journal_recovery" }
  | { kind: "unconfirmed_sales"; count: number }
  | { kind: "unconfirmed_actions"; count: number };

const count = (db: PosDatabase, sql: string): number =>
  (db.prepare(sql).get() as { n: number }).n;

export function updateHolds(db: PosDatabase, enrollmentId: string | null): UpdateHold[] {
  const holds: UpdateHold[] = [];
  if (enrollmentId) {
    const pause = checkoutSyncPause(db, enrollmentId);
    if (pause?.reason === "draining") holds.push({ kind: "draining", waiting: pause.waiting });
    else if (pause) holds.push({ kind: "unsent_offline", waiting: pause.waiting });
    if (journalNeedsRecovery(db, enrollmentId)) holds.push({ kind: "journal_recovery" });
  }
  const sales = count(db, "SELECT COUNT(*) AS n FROM checkout_draft WHERE status IN ('submitted', 'uncertain')");
  if (sales > 0) holds.push({ kind: "unconfirmed_sales", count: sales });
  const actions = count(db, "SELECT COUNT(*) AS n FROM signed_command WHERE status IN ('sent', 'uncertain')");
  if (actions > 0) holds.push({ kind: "unconfirmed_actions", count: actions });
  return holds;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** One line per hold, for the This counter page and the log. */
export function describeHold(hold: UpdateHold): string {
  switch (hold.kind) {
    case "draining":
      return "The counter is still sending what it recorded during the outage.";
    case "unsent_offline":
      return `${plural(hold.waiting, "offline record has", "offline records have")} not reached the server yet.`;
    case "journal_recovery":
      return "This counter's offline records disagree with the server's and need recovering online first.";
    case "unconfirmed_sales":
      return `${plural(hold.count, "sale has", "sales have")} no confirmed outcome. Confirm ${hold.count === 1 ? "it" : "them"} on Sell first.`;
    case "unconfirmed_actions":
      return `${plural(hold.count, "action has", "actions have")} no confirmed outcome. Retry ${hold.count === 1 ? "it" : "them"} first.`;
  }
}
