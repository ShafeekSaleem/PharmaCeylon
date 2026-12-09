import { autoUpdater } from "electron-updater";
import type { Logger } from "../logging/logger";
import type { Updater } from "./update-service";

/**
 * electron-updater, set up for a pharmacy counter (P7 #53). The feed is the newest published
 * GitHub release, from app-update.yml that electron-builder writes into the package. Downloads are
 * checked against the feed's SHA-512; once releases are signed, electron-builder also records the
 * publisher, and a download signed by anyone else is refused.
 */
export function createAppUpdater(logger: Logger): Updater {
  autoUpdater.autoDownload = true;
  // Installing is a choice made at the counter (UpdateService.install), never a side effect of
  // closing the app at the end of the day.
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowDowngrade = false;
  autoUpdater.allowPrerelease = false;
  autoUpdater.disableWebInstaller = true;
  autoUpdater.logger = {
    info: (message?: unknown) => logger.info("app_update.updater", { message: String(message) }),
    warn: (message?: unknown) => logger.warn("app_update.updater", { message: String(message) }),
    error: (message?: unknown) => logger.warn("app_update.updater", { message: String(message) }),
    debug: () => undefined,
  };
  return autoUpdater;
}
