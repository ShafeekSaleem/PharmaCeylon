import { Alert } from "@/components/alert";
import { StatusBadge } from "./status-badge";
import css from "./approval-evidence-panel.module.css";
import { DISPLAY_LOCALE } from "@pharmaceylon/shared";

/** One person's part in an approval: who, and when. `null` means nobody has done it yet. */
export type ApprovalParty = { name: string; at?: string | null } | null;

export type ApprovalEvidencePanelProps = {
  /** The material version the approval covers. `null` while nothing has been approved. */
  approvedVersion: number | null;
  /**
   * The document's current material version. Ahead of `approvedVersion` means someone changed
   * what was approved, which needs fresh approval. Note-only edits don't move the material
   * version, so they never trigger the warning and the approval stands.
   */
  currentVersion?: number | null;
  /**
   * Whether what was approved has changed, when the server says so (`lastApproval.state`). A
   * document can change without its version moving (a held delivery's order changing under
   * it), so the server's answer wins over comparing versions.
   */
  stale?: boolean;
  /** Where the document changed since approval, in words (`lastApproval.changes`). */
  changes?: string[];
  /** The document's status key, shown through `StatusBadge`. */
  status: string;
  statusLabel?: string;
  requester: ApprovalParty;
  approver: ApprovalParty;
  executor: ApprovalParty;
  title?: string;
  className?: string;
};

export const STALE_APPROVAL_MESSAGE = "Changed since approval — needs fresh approval.";
export const REVOKED_APPROVAL_MESSAGE = "Approval withdrawn — needs fresh approval.";

/**
 * The API's account of a document's most recent approval (W5 #67). Held write-offs, held
 * deliveries and prepared receipts clear their approval when what was approved changes, so
 * without this the web could not tell "never approved" from "approved, then changed".
 */
export type LastApproval = {
  state: "none" | "current" | "changed" | "revoked";
  approvedVersion: number | null;
  approvedAt: string | null;
  changes: string[];
};

/** "What changed: quantity and value." — or nothing when the server didn't say. */
function changedText(changes: string[] | undefined): string | null {
  if (!changes?.length) return null;
  const list = changes.length === 1 ? changes[0]
    : `${changes.slice(0, -1).join(", ")} and ${changes[changes.length - 1]}`;
  return `What changed: ${list}.`;
}

/**
 * The one-line "needs fresh approval" for list rows that don't carry the full evidence panel.
 * Shows only when an approval existed and no longer covers the document; a note-only edit
 * keeps the approval current, so it never shows for one.
 */
export function NeedsFreshApproval({ lastApproval, className }: {
  lastApproval: LastApproval | null | undefined;
  className?: string;
}) {
  if (lastApproval?.state !== "changed" && lastApproval?.state !== "revoked") return null;
  const what = lastApproval.state === "changed" ? changedText(lastApproval.changes) : null;
  return (
    <Alert variant="warning" className={className}>
      {lastApproval.state === "changed" ? STALE_APPROVAL_MESSAGE : REVOKED_APPROVAL_MESSAGE}
      {what ? <> {what}</> : null}
    </Alert>
  );
}

function formatWhen(iso: string): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString(DISPLAY_LOCALE, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function Party({ party, pending }: { party: ApprovalParty; pending: string }) {
  if (!party) return <span className={css.pending}>{pending}</span>;
  const when = party.at ? formatWhen(party.at) : null;
  return (
    <>
      <span className={css.name}>{party.name}</span>
      {when && (
        <time className={css.when} dateTime={party.at!}>
          {when}
        </time>
      )}
    </>
  );
}

/**
 * Wherever a document is approved, its evidence: the version that was approved, where it stands,
 * and the requester, approver and executor as three separate people (WEB_BACKOFFICE_TARGET.md,
 * "Approvals show their evidence"). One person may hold more than one part; the panel still
 * names each part on its own line, so nobody has to infer who did what.
 */
export function ApprovalEvidencePanel({
  approvedVersion,
  currentVersion,
  stale: staleFromServer,
  changes,
  status,
  statusLabel,
  requester,
  approver,
  executor,
  title = "Approval",
  className,
}: ApprovalEvidencePanelProps) {
  const stale = staleFromServer ??
    (approvedVersion != null && currentVersion != null && currentVersion > approvedVersion);
  const what = stale ? changedText(changes) : null;

  return (
    <section
      className={`${css.panel}${className ? ` ${className}` : ""}`}
      aria-label={title}
    >
      <header className={css.header}>
        <h3 className={css.title}>{title}</h3>
        <StatusBadge status={status} label={statusLabel} />
      </header>

      {stale && (
        <Alert variant="warning" className={css.stale}>
          {STALE_APPROVAL_MESSAGE}
          {what ? <> {what}</> : null}
        </Alert>
      )}

      <dl className={css.facts}>
        <div className={css.fact}>
          <dt>Approved version</dt>
          <dd>
            {approvedVersion == null ? (
              <span className={css.pending}>Not approved yet</span>
            ) : (
              <span className={css.name}>
                Version {approvedVersion}
                {stale && currentVersion != null && currentVersion !== approvedVersion
                  && <span className={css.current}> · now version {currentVersion}</span>}
              </span>
            )}
          </dd>
        </div>
        <div className={css.fact}>
          <dt>Requested by</dt>
          <dd>
            <Party party={requester} pending="—" />
          </dd>
        </div>
        <div className={css.fact}>
          <dt>Approved by</dt>
          <dd>
            <Party party={approver} pending="Not approved yet" />
          </dd>
        </div>
        <div className={css.fact}>
          <dt>Executed by</dt>
          <dd>
            <Party party={executor} pending="Not done yet" />
          </dd>
        </div>
      </dl>
    </section>
  );
}
