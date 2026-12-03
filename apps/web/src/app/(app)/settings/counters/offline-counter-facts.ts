import {
  DISK_FAILED_BYTES,
  DISK_WARNING_BYTES,
  type OfflineCounterCardView,
} from "@pharmaceylon/shared";
import { branchTime } from "@/lib/branch-time";
import { lastHeardText } from "./counter-status";

type Card = NonNullable<OfflineCounterCardView["counter"]>;
export type Tone = "ok" | "warning" | "failed" | "muted";
export type FactRow = { id: string; label: string; value: string; tone: Tone };

const GB = 1024 ** 3;
const space = (bytes: number) =>
  bytes >= GB
    ? `${(bytes / GB).toFixed(1)} GB free`
    : `${Math.floor(bytes / 1024 ** 2)} MB free`;
const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/**
 * W6 #68 Phase C: the offline counter's state, one row per fact, each with a tone. The first two
 * are the server's own records; the rest are what the counter last reported about itself, judged
 * by the thresholds the counter's readiness uses (`DISK_*`), so the two never disagree.
 */
export function offlineCounterFacts(
  card: Card,
  timeZone: string,
  now = new Date(),
): FactRow[] {
  const at = (ms: number) => branchTime(ms, timeZone, now);
  const t = now.getTime();
  const rows: FactRow[] = [];

  const grant = card.grant;
  // A revoked or retired computer can't renew, and the server can't reach it: say what it may
  // still do, in #282's words, rather than the renewal promises below.
  if (card.disabled) {
    rows.push(
      grant && grant.expiresAt > t
        ? {
            id: "grant",
            label: "Offline permission",
            value: `Key revoked, so it can't renew. If the computer is still running, it may keep selling offline until ${at(grant.expiresAt)}: the server can't reach it to stop it sooner.`,
            tone: "failed",
          }
        : {
            id: "grant",
            label: "Offline permission",
            value: grant
              ? `Key revoked; its last permission ended ${at(grant.expiresAt)}, so it can't sell offline any more.`
              : "Key revoked; it never held offline permission.",
            tone: "muted",
          },
    );
    if (card.snapshotGeneratedAt !== null)
      rows.push({
        id: "snapshot",
        label: "Stock and prices",
        value: `Last saved ${at(card.snapshotGeneratedAt)}. Not refreshed any more.`,
        tone: "muted",
      });
  } else
    rows.push(
      !grant
        ? {
            id: "grant",
            label: "Offline permission",
            value:
              "None issued yet. It arrives by itself once someone signs in there online.",
            tone: "warning",
          }
        : grant.expiresAt > t
          ? {
              id: "grant",
              label: "Offline permission",
              value: `Valid until ${at(grant.expiresAt)}. Renewed by itself while someone is signed in there online.`,
              tone: "ok",
            }
          : {
              id: "grant",
              label: "Offline permission",
              value: `Ended ${at(grant.expiresAt)}. It can't sell offline until it renews, which happens once someone signs in there online.`,
              tone: "failed",
            },
    );

  const snap = card.snapshotGeneratedAt;
  if (!card.disabled)
    rows.push(
      snap === null
        ? {
            id: "snapshot",
            label: "Stock and prices",
            value: "Not saved there yet.",
            tone: "warning",
          }
        : t - snap > card.maxSnapshotAgeAtOutageMs
          ? {
              id: "snapshot",
              label: "Stock and prices",
              value: `Saved ${at(snap)}. Too old to start selling offline if the internet dropped now; it refreshes by itself while someone is signed in there online.`,
              tone: "warning",
            }
          : {
              id: "snapshot",
              label: "Stock and prices",
              value: `Saved ${at(snap)}.`,
              tone: "ok",
            },
    );

  const h = card.health;
  if (!h) return rows;
  rows.push(
    h.clock.trusted
      ? {
          id: "clock",
          label: "Trusted time",
          value: `Set from the server's time ${at(h.clock.anchoredAt)}.`,
          tone: "ok",
        }
      : {
          id: "clock",
          label: "Trusted time",
          value:
            h.clock.reason === "NO_ANCHOR"
              ? "Not received from the server yet. It arrives once someone signs in there online."
              : "Windows restarted since the server's time last arrived. It sets itself once someone signs in there online; offline selling waits for it.",
          tone: "warning",
        },
  );
  rows.push(
    h.freeDiskBytes === null
      ? {
          id: "disk",
          label: "Disk space",
          value: "Windows couldn't say.",
          tone: "warning",
        }
      : {
          id: "disk",
          label: "Disk space",
          value:
            h.freeDiskBytes < DISK_FAILED_BYTES
              ? `Only ${space(h.freeDiskBytes)}. Sales stop when it fills: free up space now.`
              : h.freeDiskBytes < DISK_WARNING_BYTES
                ? `Only ${space(h.freeDiskBytes)}. Free up space before it fills.`
                : `${space(h.freeDiskBytes)}.`,
          tone:
            h.freeDiskBytes < DISK_FAILED_BYTES
              ? "failed"
              : h.freeDiskBytes < DISK_WARNING_BYTES
                ? "warning"
                : "ok",
        },
  );
  rows.push(
    h.backupFailures > 0
      ? {
          id: "backups",
          label: "Backups",
          value: `The last ${plural(h.backupFailures, "backup", "backups")} failed${
            h.lastBackupAt !== null
              ? `; the newest good one is from ${at(h.lastBackupAt)}`
              : ""
          }. Contact support.`,
          tone: "failed",
        }
      : h.lastBackupAt === null
        ? {
            id: "backups",
            label: "Backups",
            value: "None on that computer yet.",
            tone: "warning",
          }
        : {
            id: "backups",
            label: "Backups",
            value: `Last ${at(h.lastBackupAt)}.`,
            tone: "ok",
          },
  );
  const waiting = h.undeliveredSupportRecords + h.unresolvedCardPayments;
  rows.push({
    id: "records",
    label: "Notes and card payments",
    value:
      waiting === 0
        ? "Nothing waiting."
        : [
            h.undeliveredSupportRecords
              ? `${plural(h.undeliveredSupportRecords, "note or card record", "notes or card records")} not on the server yet`
              : "",
            h.unresolvedCardPayments
              ? `${plural(h.unresolvedCardPayments, "card payment", "card payments")} not settled`
              : "",
          ]
            .filter(Boolean)
            .join("; ") + ". They go up by themselves while it is online.",
    tone: waiting === 0 ? "ok" : "warning",
  });
  return rows;
}

/** "Reported by the counter 5 min ago", or why there is nothing from it yet. */
export function healthSource(
  card: Card,
  timeZone: string,
  now = new Date(),
): string {
  return card.health
    ? `Disk, time, backups and records as the counter reported them ${lastHeardText(card.health.reportedAt, timeZone, now).toLowerCase()}.`
    : "The counter hasn't reported its disk space, trusted time or backups yet. It does while someone is signed in there, on app versions from this release on.";
}

/** On a revoked or retired computer: nothing renews and nobody can prepare there again. */
const DISABLED_STATE_TEXT: Partial<
  Record<Card["staff"][number]["state"], string>
> = {
  ready: "Only until its permission ends",
  next_renewal: "Won't be added: it can't renew",
};

const STATE_TEXT: Record<Card["staff"][number]["state"], string> = {
  ready: "Can sign in offline",
  next_renewal: "Joins at the next renewal",
  pin_changed: "Changed their PIN",
  no_pin: "PIN off or locked",
  not_allowed: "Can't sell here",
};
export const staffStateText = (
  state: Card["staff"][number]["state"],
  disabled = false,
) =>
  disabled
    ? (DISABLED_STATE_TEXT[state] ?? STATE_TEXT[state])
    : STATE_TEXT[state];

const ACTION_TEXT = {
  acknowledge_business_hours: "acknowledge selling outside hours",
  assist_shift_handover: "close someone else's shift",
} as const;

/** "Offline, can also acknowledge selling outside hours and close someone else's shift." */
export function managerActionsText(
  actions: Card["staff"][number]["offlineManagerActions"],
): string | null {
  if (!actions.length) return null;
  const words = actions.map((a) => ACTION_TEXT[a]);
  return `Offline, can also ${words.length === 1 ? words[0] : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`}.`;
}

/** The warning the target doc asks for: someone not prepared there since a PIN change. */
export function pinChangedWarning(
  name: string | null,
  counter: string,
): string {
  return `${name ?? "Someone"} can't sign in offline on ${counter} until they sign in there once online.`;
}
