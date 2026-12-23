import type {
  ApiReachability,
  AppInfo,
  DeviceState,
  JournalSync,
  LocalShift,
  OfflineBackup,
  OfflineJournalQueue,
  OfflineModeState,
  Printer,
} from "../../shared/ipc-contract";
import type { ReactNode } from "react";
import { useCounterBrand } from "./counter-brand";
import { drainHoldSentences } from "../../shared/drain-holds";
import {
  deriveSyncState,
  offlineBackupReadyUntil,
  type DerivedSync,
} from "./connection-sync";
import {
  initials,
  shortDay,
  shortName,
  time,
  timeWithSeconds,
  useNow,
  useSecondNow,
} from "./format";
import { useSyncingLatch } from "./use-syncing-latch";
import { money } from "./sell-model";
import { Icon, type IconName } from "./Icon";
import { ThemeSwitch } from "./ThemeSwitch";
import { QueueChip } from "./ReconnectNotice";
import { queueChip, queuePhase, type ReconnectNotice } from "./reconnect-model";
import styles from "./Shell.module.css";
import ui from "./ui.module.css";
import { cx } from "./useAction";
import { tillDisplayName } from "./this-counter-display";

export type Page = "sell" | "sales" | "returns" | "work" | "stock" | "cash" | "counter";

const TONES = [
  styles.accent,
  styles.violet,
  styles.blue,
  styles.amber,
  styles.emerald,
  styles.rose,
];

/** A person's initials in a colour that stays theirs. */
export function Avatar({
  id,
  name,
  className,
}: {
  id: string;
  name: string;
  className?: string;
}) {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return (
    <span
      className={cx(styles.av, TONES[hash % TONES.length], className)}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}

export const atTheComputer = (state: DeviceState) =>
  state.windowsSession.protocol === "console" &&
  !state.windowsSession.remoteSession;

function serverText(api: ApiReachability | null) {
  if (api === null) return "Checking the server…";
  return api.reachable ? "Server reachable" : "Server not reachable";
}

function connToneClass(tone: DerivedSync["tone"]): string {
  switch (tone) {
    case "wait":
      return styles.connWait ?? "";
    case "info":
      return styles.connInfo ?? "";
    case "warn":
      return styles.connWarn ?? "";
    case "bad":
      return styles.connBad ?? "";
    default:
      return "";
  }
}

function sbToneClass(tone: DerivedSync["tone"]): string {
  switch (tone) {
    case "wait":
      return styles.sbWait ?? "";
    case "info":
      return styles.sbInfo ?? "";
    case "warn":
      return styles.sbWarn ?? "";
    case "bad":
      return styles.sbBad ?? "";
    default:
      return styles.sbOk ?? "";
  }
}

function SyncTitlePill({ sync }: { sync: DerivedSync }) {
  return (
    <div
      role="status"
      aria-label={sync.ariaLabel}
      title={sync.tooltip}
      className={cx(styles.conn, connToneClass(sync.tone))}
    >
      <span className={cx(styles.dot, sync.pulse && styles.dotPulse)} />
      {sync.titleLead}
      {sync.titleDetail ? (
        <span className={styles.connDetail} aria-hidden="true">
          {" "}
          · {sync.titleDetail}
        </span>
      ) : null}
    </div>
  );
}

function SyncStatusLead({ sync }: { sync: DerivedSync }) {
  return (
    <span
      title={sync.tooltip}
      className={cx(styles.sb, styles.sbLead, sbToneClass(sync.tone))}
    >
      <span className={styles.d} />
      <span className={styles.sbLeadCore}>
        <b className={styles.sbStatusWord}>{sync.statusLead}</b>
        {sync.statusParts.map((part, index) => (
          <span
            key={`${part.text}-${index}`}
            className={cx(
              styles.sbLeadDetail,
              part.tone === "warn" && styles.sbWarnText,
              part.tone === "muted" && styles.sbMuted,
            )}
          >
            {" "}
            · {part.text}
          </span>
        ))}
      </span>
    </span>
  );
}

function useDerivedSync(
  enrollmentStatus: "pending" | "active" | "revoked" | "retired" | undefined,
  api: ApiReachability | null,
  journal: JournalSync | null,
) {
  const tickNow = useSecondNow(
    enrollmentStatus === "active" && journal !== null,
  );
  const showJournalSyncing = useSyncingLatch(journal?.syncing ?? false);
  return deriveSyncState(
    enrollmentStatus,
    api,
    journal,
    tickNow,
    showJournalSyncing,
  );
}

function ReachabilityPill({ api }: { api: ApiReachability | null }) {
  return (
    <div
      role="status"
      className={cx(
        styles.conn,
        api === null ? styles.connWait : !api.reachable && styles.connBad,
      )}
    >
      <span className={styles.dot} />
      {serverText(api)}
    </div>
  );
}

function ReachabilityStatus({ api }: { api: ApiReachability | null }) {
  const word = serverText(api);
  return (
    <span
      className={cx(
        styles.sb,
        styles.sbLead,
        api?.reachable && styles.sbOk,
        api && !api.reachable && styles.sbBad,
      )}
    >
      <span className={styles.d} />
      <span className={styles.sbLeadCore}>
        <b className={styles.sbStatusWord}>{word}</b>
        {api && (
          <span className={styles.sbLeadDetail}>
            {" "}
            · checked {timeWithSeconds(new Date(api.checkedAt))}
          </span>
        )}
      </span>
    </span>
  );
}

const OFFLINE_FALLBACK: OfflineModeState = {
  mode: "stopped",
  reason: null,
  clock: null,
  connected: false,
  outageStartedAt: null,
  grantExpiresAt: null,
  snapshotGeneratedAt: null,
};

/** The app's own title bar. Windows draws the minimise, maximise and close buttons over its right end. */
export function TitleBar({
  state,
  api,
  journal = null,
  mode = null,
  queue = null,
  bell = null,
}: {
  state: DeviceState | null;
  api: ApiReachability | null;
  journal?: JournalSync | null;
  /** Online, draining, offline or stopped (P4 #50): whether the queue is sending or waiting. */
  mode?: OfflineModeState | null;
  /** This counter's offline journal, listed behind the "N to send" count (P4 #50). */
  queue?: OfflineJournalQueue | null;
  /** N1 #391: the notifications bell, once someone is signed in. */
  bell?: ReactNode;
}) {
  const now = useNow();
  // The pharmacy brand (UI1 #205): accent and status colours, and a locked theme hides the switch.
  const brand = useCounterBrand();
  const enrollment = state?.enrollment;
  const placed =
    enrollment?.status === "active" || enrollment?.status === "revoked";
  const derived = useDerivedSync(enrollment?.status, api, journal);
  // Without the offline mode, a counter that can't reach the server is waiting to upload.
  const phase = queuePhase(
    mode ?? (api && !api.reachable ? { ...OFFLINE_FALLBACK } : null),
    journal,
    queue,
  );
  const chip = queueChip(phase, journal, queue);
  return (
    <header className={styles.titlebar}>
      <div className={styles.brand}>
        <span className={styles.logo}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M9.5 3h5a1 1 0 0 1 1 1v4.5H20a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-4.5V20a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-4.5H4a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1h4.5V4a1 1 0 0 1 1-1z" />
          </svg>
        </span>
        PharmaCeylon <span className={styles.tag}>POS</span>
      </div>
      <span className={styles.sep} />
      <div className={styles.where}>
        <Icon name="map-pin" />
        {enrollment && placed ? (
          <>
            <b>{enrollment.branchName}</b> ·{" "}
            {tillDisplayName(enrollment.counterLabel, enrollment.tillId)}
            {enrollment.status === "revoked" && " · switched off"}
          </>
        ) : (
          "Not set up yet"
        )}
      </div>
      <span className={ui.grow} />
      {derived?.active ? (
        <SyncTitlePill sync={derived} />
      ) : (
        <ReachabilityPill api={api} />
      )}
      {phase && chip && (
        <QueueChip phase={phase} label={chip} journal={journal} queue={queue} />
      )}
      {bell}
      {!brand.themeLocked && <ThemeSwitch />}
      <div className={styles.clock}>
        {shortDay(now)} · {time(now)}
      </div>
    </header>
  );
}

export function RailItem({
  icon,
  label,
  active,
  badge,
  onClick,
  disabled,
  title,
}: {
  icon: IconName;
  label: string;
  active?: boolean;
  badge?: number;
  onClick: () => void;
  disabled?: boolean;
  /** Why it is disabled, on hover. */
  title?: string;
}) {
  return (
    <button
      type="button"
      className={cx(styles.ri, active && styles.active)}
      aria-current={active ? "page" : undefined}
      onClick={onClick}
      disabled={disabled}
      title={title}
    >
      <Icon name={icon} />
      {label}
      {badge ? <span className={styles.badge}>{badge}</span> : null}
    </button>
  );
}

export function Rail({
  page,
  onPage,
  workCount,
  showWork,
  showCash = true,
  session,
  personOpen,
  onPerson,
  onLock,
}: {
  page: Page;
  onPage: (page: Page) => void;
  workCount: number;
  showWork: boolean;
  /** Cash & shift: everyone who sells at the counter. */
  showCash?: boolean;
  session: NonNullable<DeviceState["staffSession"]>;
  personOpen: boolean;
  onPerson: () => void;
  onLock: () => void;
}) {
  return (
    <nav className={styles.rail} aria-label="Pages">
      <RailItem
        icon="shopping-cart"
        label="Sell"
        active={page === "sell"}
        onClick={() => onPage("sell")}
      />
      <RailItem
        icon="receipt"
        label="Sales"
        active={page === "sales"}
        onClick={() => onPage("sales")}
      />
      <RailItem
        icon="rotate-ccw"
        label="Returns"
        active={page === "returns"}
        onClick={() => onPage("returns")}
      />
      <div className={styles.railSep} />
      {showWork && (
        <RailItem
          icon="inbox"
          label="Counter work"
          active={page === "work"}
          badge={workCount}
          onClick={() => onPage("work")}
        />
      )}
      <RailItem
        icon="clipboard-list"
        label="Stock"
        active={page === "stock"}
        onClick={() => onPage("stock")}
      />
      {showCash && (
        <RailItem
          icon="wallet"
          label="Cash & shift"
          active={page === "cash"}
          onClick={() => onPage("cash")}
        />
      )}
      <div className={styles.railBottom}>
        <RailItem
          icon="monitor"
          label="This counter"
          active={page === "counter"}
          onClick={() => onPage("counter")}
        />
        <RailItem icon="lock" label="Lock" onClick={onLock} />
        <button
          type="button"
          className={styles.me}
          onClick={onPerson}
          aria-expanded={personOpen}
          aria-haspopup="dialog"
          title={session.staffName}
          aria-label={`${session.staffName}: PIN and sign out`}
        >
          <Avatar id={session.staffUserId} name={session.staffName} />
          <i />
        </button>
      </div>
    </nav>
  );
}

export function StatusBar({
  state,
  api,
  journal = null,
  offlineBackup = null,
  printer,
  info,
  shift = null,
}: {
  state: DeviceState;
  api: ApiReachability | null;
  journal?: JournalSync | null;
  /** Installed offline authority summary from readiness (grant expiry for the status bar). */
  offlineBackup?: OfflineBackup | null;
  printer: Printer | null | undefined;
  info: AppInfo | null;
  /** The shift open on this till (this counter's copy). */
  shift?: LocalShift | null;
}) {
  const session = state.staffSession;
  const local = atTheComputer(state);
  const derived = useDerivedSync(state.enrollment?.status, api, journal);
  const now = useSecondNow(
    Boolean(offlineBackup?.grantExpiresAt && offlineBackup?.usable),
  );
  const backupUntil = offlineBackupReadyUntil(offlineBackup, now);
  return (
    <footer className={styles.statusbar}>
      {derived?.active ? (
        <SyncStatusLead sync={derived} />
      ) : (
        <ReachabilityStatus api={api} />
      )}
      {shift ? (
        <>
          <span className={cx(styles.sb, styles.sbShift)}>
            <Icon name="clock" />
            {/* One run of text, so the bar's flex gap doesn't space out its words. */}
            <span className={styles.sbShrink}>
              Shift {shift.shiftNumber && <b>{shift.shiftNumber}</b>}
              {shift.shiftNumber && " · "}
              {shortName(shift.staffName)}
              <span className={styles.sbLabel}> · since</span>{" "}
              {time(new Date(shift.openedAt))}
              {shift.status === "closing" && " · closing, not yet synced"}
            </span>
          </span>
          <span className={cx(styles.sb, styles.sbCash)}>
            <Icon name="wallet" />
            <span className={styles.sbShrink}>
              <span className={styles.sbLabel}>Drawer expected </span>
              <b>Rs {money(shift.expectedCashMinor)}</b>
            </span>
          </span>
        </>
      ) : (
        session && (
          <>
            <span className={styles.sb}>
              <Icon name="users" />
              Signed in <b>{session.staffName}</b> · since{" "}
              {time(new Date(session.openedAt))}
            </span>
            <span className={styles.sb}>
              <Icon name="clock" />
              No shift open
            </span>
          </>
        )
      )}
      {printer !== undefined && (
        <span className={cx(styles.sb, styles.sbPrinter)}>
          <Icon name="printer" />
          <span className={styles.sbShrink}>
            {printer ? printer.displayName : "No printer installed"}
          </span>
        </span>
      )}
      {backupUntil && (
        <span className={cx(styles.sb, styles.sbBackup)} title={backupUntil}>
          <Icon name="shield-check" />
          <span className={styles.sbBackupText}>
            Offline backup · {backupUntil}
          </span>
        </span>
      )}
      <span className={ui.grow} />
      <span className={cx(styles.sb, local ? styles.sbOk : styles.sbBad)}>
        <Icon name="monitor" />
        {local ? "At the counter" : "Remote session"}
      </span>
      {info && <span className={styles.sb}>v{info.appVersion}</span>}
    </footer>
  );
}

/**
 * P5 #51 (approved D12): after an outage, new sales wait on this counter while it sends its
 * offline sales to the server and takes fresh stock. It resumes by itself; nothing here can skip
 * it. Finishing also waits for every sale and action sent from here to be confirmed, so the Sell
 * page puts its unconfirmed sales inside the block (`children`), where they can still be confirmed;
 * actions are confirmed in Counter work, which the block doesn't cover.
 */
export function SyncBlock({
  sync,
  notice = null,
  children,
}: {
  sync: JournalSync;
  /**
   * What the counter says about its offline sales (P4 #50, `d-drain` / `d-review`). Replaces the
   * heading and first line; after a refused entry the counter stays paused until a manager settles
   * it on the web (Q4, corrected), so it never says new sales start again by themselves.
   */
  notice?: ReconnectNotice | null;
  children?: ReactNode;
}) {
  const waiting = sync.pause?.waiting ?? sync.waiting;
  const sales = sync.pause?.unconfirmed.sales ?? 0;
  const actions = sync.pause?.unconfirmed.actions ?? 0;
  const stuck = sync.refused > 0 || sync.issue?.code === "JOURNAL_MISMATCH";
  const holds = sync.pause ? drainHoldSentences(sync.pause.holds) : [];
  return (
    <div className={styles.block} role="status" aria-live="polite">
      <div className={cx(ui.panel, styles.blockCard)}>
        <span
          className={cx(
            ui.kind,
            styles.blockIcon,
            stuck ? null : styles.syncIcon,
          )}
        >
          <Icon name={stuck ? "alert-triangle" : "refresh"} />
        </span>
        {notice ? (
          <>
            <h2>{notice.title}</h2>
            <p>{notice.text}</p>
          </>
        ) : (
          <>
            <h2>
              {stuck
                ? "Synchronisation needs attention"
                : "Synchronising offline sales"}
            </h2>
            <p>
              {waiting > 0
                ? `${waiting} offline ${waiting === 1 ? "record is" : "records are"} on the way to the server. `
                : sales + actions > 0
                  ? "The offline sales are on the server. "
                  : holds.length > 0
                    ? "The offline sales are on the server. "
                    : "The offline sales are on the server; fresh stock is on its way. "}
              New sales start again as soon as it finishes. The sale on screen
              is kept.
            </p>
          </>
        )}
        {sales > 0 && (
          <p>
            {sales === 1
              ? "The sale below was sent but not confirmed: synchronisation finishes once it is."
              : `The ${sales} sales below were sent but not confirmed: synchronisation finishes once they are.`}
          </p>
        )}
        {actions > 0 && (
          <p>
            {actions === 1
              ? "An action sent from here waits in Counter work for the person who sent it to confirm it."
              : `${actions} actions sent from here wait in Counter work for the people who sent them to confirm them.`}
          </p>
        )}
        {holds.map((sentence) => (
          <p key={sentence}>{sentence}</p>
        ))}
        {sync.issue && <p>{sync.issue.message}</p>}
        {children}
      </div>
    </div>
  );
}

/** Covers a selling page while the server can't be reached. The page stays underneath, cart and all. */
export function ServerBlock({
  onRetry,
  reason = null,
}: {
  onRetry: () => void;
  /** Why this counter isn't selling offline instead, when it can say (P4 #50). */
  reason?: { title: string; text: string } | null;
}) {
  return (
    <div className={styles.block} role="alert">
      <div className={cx(ui.panel, styles.blockCard)}>
        <span className={cx(ui.kind, styles.blockIcon)}>
          <Icon name="wifi-off" />
        </span>
        <h2>{reason?.title ?? "The server can't be reached"}</h2>
        <p>
          {reason
            ? `${reason.text} The counter keeps trying every 15 seconds.`
            : "Selling needs the server until this counter can sell offline. Check the network cable or Wi-Fi. The counter keeps trying every 15 seconds, and the sale on screen is kept."}
        </p>
        <button
          type="button"
          className={cx(ui.btn, ui.outline, ui.lg)}
          onClick={onRetry}
        >
          <Icon name="refresh" />
          Try again
        </button>
      </div>
    </div>
  );
}
