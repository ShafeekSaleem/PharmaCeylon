import { describeHold, type UpdateHold } from "./update-holds";

/**
 * P7 #53: app updates on the counter.
 *
 * New versions come from the newest *published* GitHub release (drafts are invisible; see
 * docs/DESKTOP_RELEASE.md). The updater checks a little after start and then every few hours,
 * downloads in the background and verifies the download against the release's update feed. It
 * never installs on its own: someone at the counter chooses "Install and restart", and only once
 * nothing is waiting to reach the server (`updateHolds`). Just before installing, the store is
 * backed up, so the version that was running can be restored from that backup if needed.
 */

/** The parts of electron-updater's `autoUpdater` this uses; tests pass a fake. */
export type Updater = {
  checkForUpdates(): Promise<unknown>;
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void;
  on(event: "update-available", listener: (info: { version: string }) => void): unknown;
  on(event: "update-not-available", listener: () => void): unknown;
  on(event: "download-progress", listener: (progress: { percent: number }) => void): unknown;
  on(event: "update-downloaded", listener: (info: { version: string }) => void): unknown;
  on(event: "error", listener: (error: Error) => void): unknown;
};

export type UpdatePhase = "off" | "idle" | "checking" | "downloading" | "ready" | "installing" | "failed";

export type UpdateStatus = {
  phase: UpdatePhase;
  currentVersion: string;
  /** The version found, downloading or downloaded; null when none. */
  availableVersion: string | null;
  /** Download progress 0–100 while downloading. */
  percent: number | null;
  /** Epoch ms of the last check that reached the update server. */
  lastCheckedAt: number | null;
  /** Why "Install and restart" must wait, in plain words; empty when it may go ahead. */
  holds: string[];
  /** The last problem, in plain words; null when the last step worked. */
  problem: string | null;
};

export type InstallResult = { ok: true } | { ok: false; error: { code: string; message: string } };

type Logger = {
  info(event: string, detail?: Record<string, unknown>): void;
  warn(event: string, detail?: Record<string, unknown>): void;
};

export const FIRST_CHECK_DELAY_MS = 2 * 60_000;
export const CHECK_INTERVAL_MS = 4 * 60 * 60_000;

export class UpdateService {
  private phase: UpdatePhase;
  private availableVersion: string | null = null;
  private percent: number | null = null;
  private lastCheckedAt: number | null = null;
  private problem: string | null = null;

  constructor(
    private readonly deps: {
      /** Null when updates are off (a development build, the smoke test). */
      updater: Updater | null;
      currentVersion: string;
      holds: () => UpdateHold[];
      /** Backs up the store; rejects when it could not. */
      backup: () => Promise<void>;
      logger: Logger;
      now?: () => number;
    },
  ) {
    this.phase = deps.updater ? "idle" : "off";
    const updater = deps.updater;
    if (!updater) return;
    updater.on("update-available", (info) => {
      this.availableVersion = info.version;
      this.phase = "downloading";
      this.percent = 0;
      this.deps.logger.info("app_update.available", { version: info.version });
    });
    updater.on("update-not-available", () => {
      this.phase = "idle";
      this.availableVersion = null;
      this.percent = null;
    });
    updater.on("download-progress", (progress) => {
      if (this.phase === "downloading") this.percent = Math.round(progress.percent);
    });
    updater.on("update-downloaded", (info) => {
      this.availableVersion = info.version;
      this.phase = "ready";
      this.percent = null;
      this.problem = null;
      this.deps.logger.info("app_update.downloaded", { version: info.version });
    });
    updater.on("error", (error) => {
      // Offline counters fail every check; that is expected, so it is a plain fact, not an alarm.
      this.phase = this.phase === "installing" || this.phase === "ready" ? "ready" : "failed";
      this.problem = "Could not reach the update server or verify the download. It will try again.";
      this.deps.logger.warn("app_update.failed", { error });
    });
  }

  /** Starts the background checks. Returns a stop function. */
  start(): () => void {
    if (!this.deps.updater) return () => undefined;
    const first = setTimeout(() => void this.check(), FIRST_CHECK_DELAY_MS);
    const every = setInterval(() => void this.check(), CHECK_INTERVAL_MS);
    first.unref?.();
    every.unref?.();
    return () => {
      clearTimeout(first);
      clearInterval(every);
    };
  }

  async check(): Promise<void> {
    const updater = this.deps.updater;
    // A downloaded update stays ready; checking again would only download it again.
    if (!updater || this.phase === "checking" || this.phase === "downloading" || this.phase === "ready" || this.phase === "installing")
      return;
    this.phase = "checking";
    try {
      await updater.checkForUpdates();
      this.lastCheckedAt = (this.deps.now ?? Date.now)();
      // The updater's events have moved the phase on by now; TypeScript cannot see that.
      const phase = this.phase as UpdatePhase;
      if (phase === "checking") this.phase = "idle";
      if (phase !== "failed") this.problem = null;
    } catch (error) {
      // electron-updater also emits "error"; this covers a rejection without one.
      if (this.phase === "checking") this.phase = "failed";
      this.problem ??= "Could not reach the update server. It will try again.";
      this.deps.logger.warn("app_update.check_failed", { error });
    }
  }

  status(): UpdateStatus {
    return {
      phase: this.phase,
      currentVersion: this.deps.currentVersion,
      availableVersion: this.availableVersion,
      percent: this.percent,
      lastCheckedAt: this.lastCheckedAt,
      holds: this.phase === "ready" ? this.deps.holds().map(describeHold) : [],
      problem: this.problem,
    };
  }

  /**
   * Installs the downloaded update and restarts. Checks the holds again here (the page may be
   * minutes old), backs up the store, then hands over to the installer, which closes the app.
   */
  async install(): Promise<InstallResult> {
    const updater = this.deps.updater;
    if (!updater || this.phase !== "ready" || !this.availableVersion)
      return { ok: false, error: { code: "NO_UPDATE", message: "No downloaded update is waiting." } };
    const holds = this.deps.holds();
    if (holds.length > 0) {
      this.deps.logger.info("app_update.held", { holds: holds.map((h) => h.kind) });
      return { ok: false, error: { code: "UPDATE_HELD", message: holds.map(describeHold).join(" ") } };
    }
    const version = this.availableVersion;
    this.phase = "installing";
    try {
      await this.deps.backup();
    } catch (error) {
      this.phase = "ready";
      this.problem = "The store could not be backed up, so the update did not start. Check the disk space.";
      this.deps.logger.warn("app_update.backup_failed", { error, version });
      return {
        ok: false,
        error: { code: "BACKUP_FAILED", message: "The store could not be backed up, so the update did not start." },
      };
    }
    this.deps.logger.info("app_update.installing", { from: this.deps.currentVersion, to: version });
    // Silent: no installer wizard at the counter. Windows still asks for an administrator when
    // the app is installed for all users. Run after: the counter opens again on the new version.
    updater.quitAndInstall(true, true);
    return { ok: true };
  }
}
