import type { LocalAttendanceAttestation } from "./terminal-attendance";
import type {
  Signed,
  TerminalIdentity,
  WorkSessionIdentity,
} from "./terminal-contracts";
import type {
  TerminalEnrollmentCommand,
  TerminalPinSessionCommand,
} from "./terminal-online-protocol";

/** P2: GET/POST/PATCH `/terminals/counters`. A counter is a branch register with its own till. */
export type TerminalCounterView = Readonly<{
  registerId: string;
  tillId: string;
  label: string;
  isActive: boolean;
  /** Anything records what happened here (computers, sign-ins, shifts, codes): it can be stopped but not deleted. */
  hasHistory: boolean;
  /** A shift is open on this counter's till, so it cannot be stopped yet. */
  hasOpenShift: boolean;
  /** W6 #68 Phase B: the shift open on this till, if any (one at a time). */
  openShift: Readonly<{
    shiftId: string;
    /** What staff call it (`S-0412`). */
    shiftNumber: string;
    openedAt: number;
    staffUserId: string;
    staffName: string | null;
  }> | null;
  /** The terminal currently occupying this counter (not retired), if any. */
  terminal: Readonly<{
    terminalId: string;
    label: string;
    /** Its active enrollment; null when every key has been revoked. */
    enrollmentId: string | null;
    enrolledAt: number | null;
    /**
     * W6 #68 Phase B: when the computer on its current key last checked in. It checks in about
     * once a minute while someone is signed in there and online, so a quiet counter may simply
     * have nobody signed in. Null: it hasn't checked in since enrolling (or since this was added).
     */
    lastSeenAt: number | null;
    /** The PharmaCeylon POS version it reported with that check-in. */
    appVersion: string | null;
    /**
     * W9 #71: offline sales it held that the server hadn't accepted yet, as its newest health
     * report said (`reportedAt`). Null before a desktop that reports them has checked in.
     */
    unsyncedSales?: Readonly<{ count: number; totalMinor: number; reportedAt: number }> | null;
    /**
     * Someone's staff session is open on its current key, so it should be checking in. A session
     * the counter couldn't end while offline also counts until it is replaced.
     */
    hasOpenSession: boolean;
    /**
     * W6 #68: when the newest offline permission issued to its current key runs out (epoch ms),
     * past or future; null when it has never been given one.
     */
    offlineGrantExpiresAt: number | null;
    /**
     * W6 #68 lost-device reporting: the key that was reported lost or revoked, while the computer
     * has no working key (`enrollmentId` null). Null otherwise.
     */
    revokedKey: Readonly<{
      enrollmentId: string;
      revokedAt: number;
      reason: string | null;
      revokedByName: string | null;
      /**
       * Its newest offline permission's end, if that is still ahead: the server can't reach a lost
       * computer, so it may keep selling offline until then.
       */
      offlineGrantExpiresAt: number | null;
    }> | null;
  }> | null;
}>;

/**
 * W6 #68: GET `/terminals/desktop-release`, the PharmaCeylon POS installer P7 publishes, read from
 * the server's configuration. `release` is null until one is configured: the web never makes up a
 * download link.
 */
export type DesktopReleaseView = Readonly<{
  release: Readonly<{
    version: string;
    /** HTTPS link to the signed Windows installer. */
    downloadUrl: string;
    /** SHA-256 of the installer, lowercase hex, for checking a copy passed around by USB. */
    sha256: string | null;
    releaseNotesUrl: string | null;
    publishedAt: number | null;
  }> | null;
}>;

/**
 * W6 #68 Phase C: what the counter can see about itself and the server can't, sent with each
 * check-in. The counter's own readings, never evidence: the offline-counter card shows them as
 * "reported by the counter at …".
 */
export type TerminalHealthReport = Readonly<{
  /** Free space on the drive that holds the counter's records; null when Windows couldn't say. */
  freeDiskBytes: number | null;
  /** Its trusted time for offline decisions (P4): set from the server's signed time, or why not. */
  clock:
    | Readonly<{ trusted: true; anchoredAt: number }>
    | Readonly<{ trusted: false; reason: "NO_ANCHOR" | "NEW_BOOT" }>;
  /** Its newest store backup, and backups that failed in a row since. */
  lastBackupAt: number | null;
  backupFailures: number;
  /** Offline support records (sale incidents, card attempts) not on the server yet. */
  undeliveredSupportRecords: number;
  /** Offline card payments whose money is not settled. */
  unresolvedCardPayments: number;
  /**
   * W9 #71: offline sales this computer recorded that the server hasn't accepted yet, and their
   * receipt total. Information only: the server can't see them until they upload. Absent from
   * desktops older than this field.
   */
  unsyncedSales?: Readonly<{ count: number; totalMinor: number }>;
}>;

/** W6 #68 Phase B: body of `POST /terminals/sessions/:workSessionId/check-in`. */
export type TerminalCheckInRequest = Readonly<{
  appVersion: string;
  /** Phase C; absent from older desktops. */
  health?: TerminalHealthReport;
}>;

/** Below this much free disk the counter's readiness warns, and below the second it fails (P2). */
export const DISK_WARNING_BYTES = 1024 ** 3;
export const DISK_FAILED_BYTES = 200 * 1024 ** 2;

/**
 * W6 #68 Phase C: GET `/terminals/offline-counter`, the branch's nominated offline counter as the
 * server knows it, plus what that counter last reported about itself. `counter` is null when the
 * branch has no offline counter.
 */
export type OfflineCounterCardView = Readonly<{
  counter: Readonly<{
    registerId: string | null;
    counterLabel: string | null;
    terminalId: string;
    computerLabel: string;
    enrollmentId: string;
    /** The key was revoked or the computer retired since it was nominated. */
    disabled: boolean;
    /** The newest offline permission issued to it; null when none has been yet. */
    grant: Readonly<{
      version: number;
      issuedAt: number;
      expiresAt: number;
      externalCardAllowed: boolean;
    }> | null;
    /** When the stock and prices it sells from offline were taken; null when none yet. */
    snapshotGeneratedAt: number | null;
    /** A snapshot older than this when an outage starts can't start offline selling (D4). */
    maxSnapshotAgeAtOutageMs: number;
    /**
     * Everyone who has prepared a PIN on this computer (D-W5), and where they stand for offline
     * sign-in there:
     * - `ready`: in the newest permission, and still would be.
     * - `next_renewal`: would be included now, and is once the permission next renews online.
     * - `pin_changed`: changed or reset their PIN since signing in on this computer, so they can't
     *   sign in offline there until they sign in on it once online.
     * - `no_pin`: their PIN is switched off, locked or removed.
     * - `not_allowed`: their role here no longer lets them sell at a counter, or their account is off.
     * `offlineManagerActions` are what the newest permission lets them do offline (D8, handover).
     */
    staff: ReadonlyArray<
      Readonly<{
        staffUserId: string;
        name: string | null;
        inGrant: boolean;
        offlineManagerActions: ReadonlyArray<"acknowledge_business_hours" | "assist_shift_handover">;
        state: "ready" | "next_renewal" | "pin_changed" | "no_pin" | "not_allowed";
      }>
    >;
    /** The counter's own last report, with when it arrived; null before its first. */
    health: (TerminalHealthReport & Readonly<{ reportedAt: number }>) | null;
  }> | null;
}>;

/** How often the desktop checks in while someone is signed in. */
export const TERMINAL_CHECK_IN_INTERVAL_MS = 60_000;

/**
 * P5 #51: one enrollment in GET `/terminals/offline-journal/sync-status`. How far its offline
 * journal has reached the server, read from the server's own tables only. The server sees what a
 * counter has sent, never what it still holds: a counter cut off right now may have entries it
 * has not uploaded yet, and the server can't tell how many follow an entry it refused.
 */
export type CounterJournalSyncView = Readonly<{
  enrollmentId: string;
  terminalId: string;
  terminalLabel: string;
  /** The counter the computer is (or was) on. */
  registerId: string | null;
  /** The counter's enrollment now: key not revoked and computer not retired. */
  current: boolean;
  revokedAt: number | null;
  retiredAt: number | null;
  /** The highest accepted journal entry, and when the server accepted it. Null: none yet. */
  head: Readonly<{ sequence: number; acceptedAt: number }> | null;
  /** The last time an upload brought the server something new: an entry, accepted or refused, or
   * a staff sign-in. An upload with nothing new leaves no trace, so a counter that has sold
   * nothing offline since shows an older time than its own "confirmed" one. */
  lastReceivedAt: number | null;
  /**
   * Where the journal stopped: the first entry past the head the server refused, or null. Intake
   * stops at the first refusal, so nothing after it reaches the server until it is resolved.
   * `held`: the counter repairs it by sending what it lacks (an earlier entry, a staff sign-in,
   * a manager's after-hours approval), or a revoked key's journal waits for recovery. `rejected`
   * or `conflict`: it will never be accepted as sent; someone must review it.
   */
  stoppedAt: Readonly<{
    sequence: number;
    outcome: "held" | "rejected" | "conflict";
    errorCode: string;
    /** When the server first refused it. */
    since: number;
  }> | null;
  /** Accepted offline sales from this enrollment whose stock waits on an open stock case. */
  openStockCases: number;
}>;

/** P5 #51: GET `/terminals/offline-journal/sync-status`. Times read in the branch's timezone. */
export type CounterJournalSyncStatus = Readonly<{
  timezone: string;
  enrollments: ReadonlyArray<CounterJournalSyncView>;
}>;

/**
 * P5 #51 item 11 (W10 #72 shows it): one branch in GET `/reports/offline-sync-freshness`, so a
 * sales or stock report can say what it may be missing. Counters that have never sent an offline
 * journal and have nothing outstanding are left out: they have nothing to be late with.
 */
export type ReportSyncFreshnessBranch = Readonly<{
  branchId: string;
  branchName: string;
  /** The branch's own timezone, for the times below. */
  timezone: string;
  /** Sales in the report's range that were accepted from an offline journal but whose stock has
   * not posted yet (`stockPosting = pending_reconciliation`): their sale and payment stand, but
   * stock reports don't show the units leaving until the stock case settles. */
  pendingStockSales: number;
  counters: ReadonlyArray<
    Readonly<{
      enrollmentId: string;
      terminalLabel: string;
      current: boolean;
      /** When the server accepted the counter's latest journal entry. Null: none yet. */
      lastAcceptedAt: number | null;
      lastReceivedAt: number | null;
      stoppedAt: CounterJournalSyncView["stoppedAt"];
      openStockCases: number;
    }>
  >;
}>;

/** P5 #51 item 11: GET `/reports/offline-sync-freshness?days=&scope=`. A caveat, not a figure:
 * nothing here changes a report's totals. `complete` is false while any branch in scope has a
 * stopped journal, an open stock case or a sale in range whose stock is pending. */
export type ReportSyncFreshness = Readonly<{
  days: number;
  asOf: number;
  complete: boolean;
  branches: ReadonlyArray<ReportSyncFreshnessBranch>;
}>;

/** POST `/terminals/enrollments/challenge`. The desktop generates the Ed25519 key and keeps the
 * private half in its main process; `publicKeyHex` is the raw 32-byte key, lowercase hex. */
export type TerminalEnrollmentChallengeRequest = Readonly<{
  registerId: string;
  keyId: string;
  publicKeyHex: string;
  label: string;
}>;

/** POST `/terminals/enrollments` and `/terminals/sessions`: the challenge payload signed verbatim
 * with terminalSigningText("command", payload), plus a recorded attendance proof for it. */
export type TerminalSignedWithProof<T> = Readonly<{
  envelope: Signed<T>;
  attendanceProofId: string;
}>;

/** POST `/terminals/sessions/challenge`. */
export type TerminalSessionChallengeRequest = Readonly<{
  identity: TerminalIdentity;
}>;

/** POST `/terminals/pin-sessions`: the signed challenge, the signed attendance attestation for
 * it (purpose `pin_session`, actor = the person signing in) and their PIN. */
export type TerminalPinSignInRequest = Readonly<{
  envelope: Signed<TerminalPinSessionCommand>;
  attendance: Signed<LocalAttendanceAttestation>;
  pin: string;
}>;

/** The `/terminals/pin-sessions` result: a sign-in that works only at this counter, at its
 * branch, and only while the staff session it opened stays open. */
export type TerminalPinSignInResult = Readonly<{
  accessToken: string;
  refreshToken: string;
  user: Readonly<{
    id: string;
    tenantId: string;
    email: string;
    fullName: string;
    roles: string[];
    branchRoles: Array<Readonly<{ branchId: string; role: string }>>;
  }>;
  session: WorkSessionIdentity;
}>;

/** Offline nomination / assignment facts for the enrolled counter (epoch ms; null when N/A). */
export type TerminalEnrollmentOfflineBackup = Readonly<{
  authorizedAt: number | null;
  authorizedByUserId: string | null;
  authorizedByFullName: string | null;
  activatedAt: number | null;
  activatedByUserId: string | null;
  activatedByFullName: string | null;
}>;

/** GET `/terminals/enrollments/:enrollmentId`. */
export type TerminalEnrollmentStatusView = Readonly<{
  enrollmentId: string;
  terminalId: string;
  registerId: string | null;
  tillId: string | null;
  /** Device label on `OperationalTerminal` (unchanged). */
  label: string;
  /** Human till name from `TerminalCounter.label` (same meaning as enrollment-code `counterLabel`). */
  counterLabel: string | null;
  status: "active" | "revoked" | "retired";
  offlineBackup: TerminalEnrollmentOfflineBackup;
  /** The last test receipt confirmed at this enrollment (go-live evidence); null when none. */
  lastTestReceipt: TerminalTestReceiptFact | null;
}>;

/** A confirmed test receipt: when (epoch ms), who, and on which Windows printer. */
export type TerminalTestReceiptFact = Readonly<{
  confirmedAt: number;
  confirmedByName: string | null;
  printerName: string;
}>;

/** D-W5: GET `/terminals/sessions/:workSessionId/credential` (and the PIN set/prepare results).
 * The counter is prepared when `preparedVersion === pinVersion`; a PIN change makes it stale. */
export type TerminalStaffCredentialView = Readonly<{
  pinSet: boolean;
  pinVersion: number;
  /** Epoch ms while wrong PIN attempts have locked the PIN; otherwise null. */
  lockedUntil: number | null;
  preparedVersion: number | null;
}>;

/** P2 one-time enrollment codes (`/terminals/enrollment-codes`). The code itself is returned once,
 * at issue; afterwards only this view exists. */
export type TerminalEnrollmentCodeView = Readonly<{
  codeId: string;
  registerId: string;
  tillId: string;
  counterLabel: string;
  createdByUserId: string;
  createdAt: number;
  expiresAt: number;
  usedAt: number | null;
  usedByUserId: string | null;
  enrollmentId: string | null;
  revokedAt: number | null;
  status: "outstanding" | "used" | "revoked" | "expired";
}>;

/** POST `/terminals/enrollment-codes`. `expiresInMinutes` 5–1440, default 60. */
export type TerminalEnrollmentCodeIssueRequest = Readonly<{
  registerId: string;
  expiresInMinutes?: number;
}>;

/** The issue response: show `code` to the manager once (formatted `XXXXX-XXXXX`). */
export type TerminalEnrollmentCodeIssued = Readonly<{
  code: string;
  view: TerminalEnrollmentCodeView;
}>;

/** POST `/terminals/enrollments/code-challenge`: any branch staff member redeems a code. */
export type TerminalEnrollmentCodeChallengeRequest = Readonly<{
  code: string;
  keyId: string;
  publicKeyHex: string;
  label: string;
}>;

export type TerminalEnrollmentCodeChallenge = Readonly<{
  command: TerminalEnrollmentCommand;
  counterLabel: string;
}>;
