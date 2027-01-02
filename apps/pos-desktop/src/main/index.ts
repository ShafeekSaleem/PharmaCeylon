import {
  app,
  BrowserWindow,
  dialog,
  Menu,
  nativeTheme,
  net,
  safeStorage,
  session,
} from "electron";
import { createPublicKey } from "node:crypto";
import { statfs } from "node:fs/promises";
import { join } from "node:path";
import type { CounterWorkReturnDetail } from "@pharmaceylon/shared";
import type { ActionResult } from "../shared/ipc-contract";
import { RETURN_NOTE_COPIES } from "../shared/ipc-contract";
import { ApiSession } from "./api/api-client";
import { checkApi } from "./api-check";
import {
  classifyWindowsSession,
  createWindowsSessionReader,
} from "./attendance/windows-session";
import type { SecretProtector } from "./db/key-store";
import { migrations } from "./db/migrations";
import { registerIpcHandlers } from "./ipc/handle";
import type { LocalStore } from "./local-store";
import {
  openStoreAtStartup,
  type RestorePrompt,
} from "./backup/startup-restore";
import {
  startStoreBackups,
  workerCopyRunner,
  type StoreBackup,
  type StoreBackupSchedule,
} from "./backup/store-backup";
import { setting } from "./build-config";
import { createLogger } from "./logging/logger";
import { createAppUpdater } from "./update/electron-updater";
import { updateHolds } from "./update/update-holds";
import { UpdateService } from "./update/update-service";
import { printTestReceipt } from "./printing/test-receipt";
import { printHtml } from "./printing/print-html";
import { printCopies } from "./printing/print-copies";
import {
  onlineReceiptSale,
  renderSaleReceiptHtml,
  renderCustomerPaymentReceiptHtml,
  renderSupplierCashPayoutReceiptHtml,
  renderSupplierReturnNoteHtml,
} from "./printing/receipt-html";
import { renderXReportHtml } from "./printing/x-report-html";
import {
  recordAfterCommandRetry,
  recordAfterDirectCustomerPayment,
  recordAfterDirectCustomerPaymentReversal,
  recordAfterDirectPayoutExecute,
  recordAfterDirectRefundExecute,
  recordAfterDirectSaleVoid,
  recordAfterReturnOutcome,
} from "./shifts/shift-posting-from-execute";
import { CheckoutService } from "./checkout/checkout-service";
import { DispensingService } from "./checkout/dispensing";
import { CounterLoyaltyService } from "./checkout/loyalty";
import { CounterCustomerPaymentsService } from "./checkout/customer-payments";
import { CounterWorkService } from "./terminal/counter-work";
import { ReturnsService } from "./returns/returns-service";
import { SalesHistoryService } from "./sales/sales-history-service";
import { journalSyncForRenderer } from "./journal-sync-renderer";
import {
  EMPTY_JOURNAL_QUEUE,
  readOfflineJournalQueue,
} from "./terminal/offline-journal-queue";
import { readInstalledOfflineAuthority } from "./terminal/offline-authority";
import {
  startOfflineAuthorityRefresh,
  type OfflineAuthorityRefresh,
} from "./terminal/offline-authority-refresh";
import { OfflineJournalWriter } from "./terminal/offline-journal-writer";
import {
  offlineModeForRenderer,
  startOfflineMode,
  type OfflineModeService,
} from "./terminal/offline-mode";
import {
  OfflineCounterService,
  offlineStaffForRenderer,
} from "./terminal/offline-counter";
import {
  cardAttemptCounts,
  refusedSupportRecords,
  undeliveredSupportRecords,
  unsyncedOfflineSales,
} from "./terminal/offline-journal";
import {
  OfflineSaleService,
  nextOfflineReceiptNumber,
  offlineReceiptForPrinting,
} from "./terminal/offline-sale";
import { TrustedClock } from "./terminal/trusted-clock";
import {
  readJournalSyncView,
  startOfflineJournalSync,
  type OfflineJournalSync,
} from "./terminal/offline-journal-sync";
import { SignedCommandService } from "./terminal/signed-commands";
import { ShiftService } from "./shifts/shift-service";
import { OfflineSupportService } from "./terminal/offline-support-service";
import { StockLookupService } from "./terminal/stock-lookup";
import { CounterNotificationsService } from "./notifications/counter-notifications";
import type { CompletedSale } from "../shared/ipc-contract";
import {
  buildReadinessReport,
  offlineManagerNames,
  printerReadiness,
  type ReadinessFacts,
} from "./readiness";
import { isAppUrl } from "./renderer-path";
import {
  hardenSession,
  hardenWebContents,
  mainFetch,
  registerAppScheme,
  serveRenderer,
} from "./security";
import {
  normalizeServerUrl,
  readServerUrl,
  writeServerUrl,
} from "./server-url";
import { runSmokeTest } from "./smoke";
import { DeviceStore } from "./device/device-store";
import { PinStore } from "./staff/pin-store";
import { listProcessImages } from "./attendance/remote-tools";
import {
  ActionFailure,
  explain,
  TerminalService,
} from "./terminal/terminal-service";
import { createMainWindow } from "./window";
import { createCounterBrand } from "./brand";
import { createCounterTheme } from "./theme";
import {
  formatDisplayDate,
  formatDisplayTime,
  TERMINAL_CHECK_IN_INTERVAL_MS,
  type TerminalHealthReport,
} from "@pharmaceylon/shared";

const smokeMode = process.argv.includes("--smoke-test");
if (smokeMode) {
  // The smoke test writes rows; it must never run against a real till's data.
  if (!process.env.POS_SMOKE_DIR) app.exit(2);
  else app.setPath("userData", process.env.POS_SMOKE_DIR);
}

// The dev server only exists under `electron-vite dev`; a packaged build always
// loads its own bundled renderer.
const devServerUrl = app.isPackaged
  ? null
  : (process.env.ELECTRON_RENDERER_URL ?? null);
const devServerOrigin = devServerUrl ? new URL(devServerUrl).origin : null;

// Before enrollment the server address comes from setup (saved in the local database), then the
// environment, then the local Nest port in development. An enrolled counter uses the address it
// enrolled against.
// The environment address gets the same checks as one typed at setup: HTTPS when packaged.
const defaultApiBaseUrl = configuredServerUrl(setting("POS_API_BASE_URL"));

function configuredServerUrl(raw: string | undefined): string | null {
  if (!raw) return app.isPackaged ? null : "http://127.0.0.1:3001/api/v1";
  try {
    return normalizeServerUrl(raw, app.isPackaged);
  } catch {
    // Refused: setup asks for the address instead of trusting an unsafe one.
    return null;
  }
}
const readWindowsSession = createWindowsSessionReader();

// DPAPI, via Electron: the blob can only be opened by this Windows user on this machine.
const protector: SecretProtector = {
  isAvailable: () => safeStorage.isEncryptionAvailable(),
  protect: (plain) => safeStorage.encryptString(plain),
  unprotect: (blob) => safeStorage.decryptString(blob),
};

/** P5 #51: offered only where a restore is allowed (a broken or empty store); native dialogs, no window yet. */
const backupLabel = ({ manifest }: StoreBackup) => {
  const at = new Date(manifest.takenAt);
  const counter = [manifest.counterLabel, manifest.branchName]
    .filter(Boolean)
    .join(", ");
  return `${formatDisplayDate(at)} ${formatDisplayTime(at)}${counter ? ` (${counter})` : ""}`;
};
function chooseBackup(
  message: string,
  detail: string,
  backups: readonly StoreBackup[],
  cancel: string,
): StoreBackup | null {
  const offered = backups.slice(0, 6);
  const answer = dialog.showMessageBoxSync({
    type: "warning",
    title: "PharmaCeylon POS",
    message,
    detail,
    buttons: [
      ...offered.map(
        (b, i) =>
          `${i === 0 ? "Restore the newest backup" : "Restore the backup"} from ${backupLabel(b)}`,
      ),
      cancel,
    ],
    defaultId: 0,
    cancelId: offered.length,
    noLink: true,
  });
  return offered[answer] ?? null;
}
const restoreDetail = [
  "Anything recorded on this computer after the backup was taken is not in it.",
  "After a restore, staff sign in online again, and offline selling stays off until the owner or a delegated manager acknowledges the restore in the back office.",
].join(" ");
const restorePrompt: RestorePrompt = {
  afterFailure: (error, backups) =>
    chooseBackup(
      "The local database could not be opened.",
      [
        error instanceof Error ? error.message : "",
        "This computer has backups of its store.",
        restoreDetail,
      ]
        .filter(Boolean)
        .join("\n\n"),
      backups,
      "Quit and contact support",
    ),
  forEmptyStore: (backups) =>
    chooseBackup(
      "This computer has no counter set up, but it has backups of one.",
      restoreDetail,
      backups,
      "Set up as a new counter",
    ),
};

let mainWindow: BrowserWindow | null = null;
/** The API session staff sign in with; set once the services start. The brand reads through it. */
let brandApi: ApiSession | null = null;
/** The pharmacy brand (UI1 #205), cached on this computer so it holds offline and before sign-in. */
const counterBrand = createCounterBrand({
  path: join(app.getPath("userData"), "counter-brand.json"),
  api: {
    request: <T>(method: string, path: string) => {
      if (!brandApi) return Promise.reject(new Error("The counter is still starting."));
      return brandApi.request<T>(method, path);
    },
  },
  signedIn: () => brandApi?.user != null,
  // A new default or lock takes effect at once; the renderer picks up the accent on its next read.
  onChange: () => counterTheme.apply(),
});
/** Light/dark on this computer (UI1 #205); nativeTheme carries it to the page and the window
 *  buttons. The owner's default and lock come from the brand. */
const counterTheme = createCounterTheme(
  join(app.getPath("userData"), "counter-theme.json"),
  nativeTheme,
  () => counterBrand.themePolicy(),
);
/** After someone signs in, so there is a session to read the brand with. Never blocks sign-in. */
function refreshBrandAfter<T extends { ok: boolean }>(result: T): T {
  if (result.ok) void counterBrand.refresh();
  return result;
}
let store: LocalStore | null = null;
let storeBackups: StoreBackupSchedule | null = null;
/** P7 #53: app updates; null until the store is open. */
let appUpdates: UpdateService | null = null;
let terminal: TerminalService | null = null;
let checkout: CheckoutService | null = null;
let dispensing: DispensingService | null = null;
let loyalty: CounterLoyaltyService | null = null;
let customerPayments: CounterCustomerPaymentsService | null = null;
let commands: SignedCommandService | null = null;
let counterWork: CounterWorkService | null = null;
let shifts: ShiftService | null = null;
let stock: StockLookupService | null = null;
let notifications: CounterNotificationsService | null = null;
let offlineSupport: OfflineSupportService | null = null;
let returns: ReturnsService | null = null;
let salesHistory: SalesHistoryService | null = null;
let authorityRefresh: OfflineAuthorityRefresh | null = null;
let journalSync: OfflineJournalSync | null = null;
let offlineMode: OfflineModeService | null = null;
let offlineCounter: OfflineCounterService | null = null;
/** The trusted clock the offline services decide with (P4 #50); readiness reads the same one. */
let offlineClock: TrustedClock | null = null;

function requireOfflineCounter(): OfflineCounterService {
  if (!offlineCounter)
    throw new ActionFailure(
      "NOT_READY",
      "This counter isn't set up to work offline.",
    );
  return offlineCounter;
}
let offlineSale: OfflineSaleService | null = null;

function requireOfflineSale(): OfflineSaleService {
  if (!offlineSale)
    throw new ActionFailure(
      "NOT_READY",
      "This counter isn't set up to work offline.",
    );
  return offlineSale;
}
// Receipts can be reprinted for sales completed since the app started; nothing is kept on disk.
const recentSales = new Map<string, CompletedSale>();
// Sales whose receipt has printed once since the app started: later prints are marked REPRINT.
const printedSales = new Set<string>();

function currentApiBaseUrl(): string | null {
  if (!store) return defaultApiBaseUrl;
  return (
    new DeviceStore(store.db).read()?.apiBaseUrl ??
    readServerUrl(store.db) ??
    defaultApiBaseUrl
  );
}

/** Runs a renderer-requested action; refusals come back as explained data, details go to the log. */
/**
 * Unconfirmed sales and signed actions. A sale names who started it (anyone here can confirm it);
 * an action names who has to come back to confirm it.
 */
function unconfirmedFacts(): {
  unconfirmed: number;
  unconfirmedSalesBy: string[];
  unconfirmedBy: string[];
} {
  const sales = checkout?.pending() ?? [];
  const actions = commands?.pending() ?? [];
  const names = (rows: { staffName: string | null }[]) => [
    ...new Set(rows.map((p) => p.staffName ?? "someone who has signed out")),
  ];
  return {
    unconfirmed: sales.length + actions.length,
    unconfirmedSalesBy: names(sales),
    unconfirmedBy: names(actions),
  };
}

function requireShifts(): ShiftService {
  if (!shifts)
    throw new ActionFailure("NOT_READY", "The counter is still starting.");
  return shifts;
}

function requireLoyalty(): CounterLoyaltyService {
  if (!loyalty)
    throw new ActionFailure("NOT_READY", "The counter is still starting.");
  return loyalty;
}

function requireCustomerPayments(): CounterCustomerPaymentsService {
  if (!customerPayments)
    throw new ActionFailure("NOT_READY", "The counter is still starting.");
  return customerPayments;
}

/** The drawer's expected cash after a local posting, refreshed from the server when it answers. */
async function expectedCashAfterPosting(): Promise<number | null> {
  let expected = shifts?.state().current?.expectedCashMinor ?? null;
  try {
    await shifts?.refresh();
    expected = shifts?.state().current?.expectedCashMinor ?? expected;
  } catch {
    /* local expected cash is already updated */
  }
  return expected;
}

function requireOfflineSupport(): OfflineSupportService {
  if (!offlineSupport)
    throw new ActionFailure("NOT_READY", "The counter is still starting.");
  return offlineSupport;
}

/** A completed counter sale moves the open shift's own running expected cash (D7b), once. */
function postSale(sale: CompletedSale): void {
  const seller = terminal?.current()?.staff.staffUserId;
  if (seller) shifts?.recordSale(sale, seller);
}

async function act<T>(
  logger: ReturnType<typeof createLogger>,
  name: string,
  run: (service: TerminalService) => Promise<T> | T,
): Promise<ActionResult<T>> {
  if (!terminal)
    return {
      ok: false,
      error: { code: "NOT_READY", message: "The counter is still starting." },
    };
  try {
    return { ok: true, value: await run(terminal) };
  } catch (error) {
    const explained = explain(error);
    logger.warn("terminal.action_refused", {
      action: name,
      code: explained.code,
    });
    return { ok: false, error: explained };
  }
}

/** This computer's enrollment ID, when it is enrolled. */
function currentEnrollmentId(): string | undefined {
  return store
    ? new DeviceStore(store.db).read()?.identity.enrollmentId
    : undefined;
}

/** The offline journal's upload (P5 #51), for the readiness checks and the Sell page. */
function journalSyncFacts(
  enrollmentId: string | undefined,
): Pick<ReadinessFacts, "journalSync"> {
  if (!store || !enrollmentId) return {};
  return {
    journalSync: {
      configured: journalSync !== null,
      view: journalSync
        ? journalSync.view(enrollmentId)
        : readJournalSyncView(store.db, enrollmentId),
    },
  };
}

/** The installed offline authority and how its renewal is going, for the readiness checks. */
function offlineAuthorityFacts(
  enrollmentId: string | undefined,
): Pick<ReadinessFacts, "offlineAuthority"> {
  if (!store || !enrollmentId) return {};
  const installed = readInstalledOfflineAuthority(store.db, enrollmentId);
  return {
    offlineAuthority: {
      refresh: authorityRefresh?.status() ?? null,
      installed: installed && {
        grantExpiresAt: installed.grant.payload.expiresAt,
        snapshotGeneratedAt: installed.snapshot.payload.generatedAt,
        authorizedStaff: installed.grant.payload.authorizedStaff.length,
        lines: installed.snapshot.payload.lines.length,
        receiptNumbering: {
          prefix: installed.grant.payload.receiptNumbering.prefix,
          nextReceipt: nextOfflineReceiptNumber(
            store.db,
            installed.grant.payload.receiptNumbering,
          ),
        },
        offlineManagers: offlineManagerNames(
          installed.grant.payload.authorizedStaff,
          (staffUserId) =>
            (store!.db
              .prepare(
                "SELECT staff_name AS name, pin_version AS version FROM staff_credential WHERE staff_user_id = ? AND enrollment_id = ?",
              )
              .get(staffUserId, enrollmentId) as
              | { name: string; version: number }
              | undefined) ?? null,
        ),
      },
    },
  };
}

/** Free space on the drive that holds the store; null when Windows can't say. */
async function diskFacts(): Promise<Pick<ReadinessFacts, "freeDiskBytes">> {
  if (!store) return {};
  try {
    const fs = await statfs(join(app.getPath("userData"), "data"));
    return { freeDiskBytes: Number(fs.bavail) * Number(fs.bsize) };
  } catch {
    return { freeDiskBytes: null };
  }
}

/**
 * W6 #68 Phase C: what the back office's offline-counter card shows of this computer, from the
 * same facts the readiness checks read. Null until the store and trusted clock are open.
 */
async function terminalHealth(enrollmentId: string): Promise<TerminalHealthReport | null> {
  if (!store || !offlineClock) return null;
  const clock = offlineClock.now();
  const { freeDiskBytes } = await diskFacts();
  const backups = storeBackups?.status() ?? null;
  return {
    freeDiskBytes: freeDiskBytes ?? null,
    clock: clock.trusted
      ? { trusted: true, anchoredAt: clock.anchoredAt }
      : { trusted: false, reason: clock.reason },
    lastBackupAt: backups?.lastBackupAt ?? null,
    backupFailures: backups?.failures ?? 0,
    undeliveredSupportRecords: undeliveredSupportRecords(store.db, enrollmentId),
    unresolvedCardPayments: cardAttemptCounts(store.db, enrollmentId).unresolved,
    unsyncedSales: unsyncedOfflineSales(store.db, enrollmentId),
  };
}

/** Trusted time and the offline card payments and records still open, for the readiness checks. */
function offlineCounterFacts(
  enrollmentId: string | undefined,
): Pick<ReadinessFacts, "trustedClock" | "offlineRecords"> {
  if (!store || !offlineClock) return {};
  const trustedClock = offlineClock.now();
  if (!enrollmentId) return { trustedClock };
  const cards = cardAttemptCounts(store.db, enrollmentId);
  return {
    trustedClock,
    offlineRecords: {
      unresolvedCards: cards.unresolved,
      approvedUnlinkedCards: cards.approvedUnlinked,
      undelivered: undeliveredSupportRecords(store.db, enrollmentId),
      refused: refusedSupportRecords(store.db, enrollmentId),
    },
  };
}

/** The printers Windows has installed, as the window sees them; null while there is no window. */
async function installedPrinters(): Promise<
  { name: string; displayName: string }[] | null
> {
  if (!mainWindow) return null;
  const printers = await mainWindow.webContents.getPrintersAsync();
  return printers.map((printer) => ({
    name: printer.name,
    displayName: printer.displayName || printer.name,
  }));
}

/**
 * The installed printers' names for the readiness checks, or why they could not be read, and the
 * display name of the printer the last test receipt was confirmed on while it is still installed.
 * A confirmation records the Windows printer name, which differs from the display name for a
 * shared or network printer, so the two are matched here, by name.
 */
async function printerFacts(
  testReceiptPrinterName: string | null,
): Promise<
  Pick<ReadinessFacts, "printers" | "printerLookupFailed" | "testReceiptPrinter">
> {
  try {
    const printers = await installedPrinters();
    return printers ? printerReadiness(printers, testReceiptPrinterName) : {};
  } catch {
    return { printerLookupFailed: true };
  }
}

function registerIpc(
  schemaVersion: number,
  logger: ReturnType<typeof createLogger>,
): void {
  registerIpcHandlers(
    {
      getCounterTheme: () => counterTheme.get(),
      getCounterBrand: () => counterBrand.view(),
      setCounterTheme: ({ theme }) => counterTheme.set(theme),
      getAppInfo: () => ({
        appVersion: app.getVersion(),
        electronVersion: process.versions.electron ?? "",
        schemaVersion,
        packaged: app.isPackaged,
      }),
      getAppUpdate: () =>
        appUpdates?.status() ?? {
          phase: "off",
          currentVersion: app.getVersion(),
          availableVersion: null,
          percent: null,
          lastCheckedAt: null,
          holds: [],
          problem: null,
        },
      installAppUpdate: async () => {
        if (!appUpdates)
          return { ok: false, error: { code: "NO_UPDATE", message: "No downloaded update is waiting." } };
        const installed = await appUpdates.install();
        return installed.ok ? { ok: true, value: {} } : installed;
      },
      getReadiness: async () => {
        const [printers, disk] = await Promise.all([
          printerFacts(terminal?.lastTestReceipt()?.printerName ?? null),
          diskFacts(),
        ]);
        // Read once, after the wait: every fact below is about this one enrollment.
        const device = store ? new DeviceStore(store.db).read() : null;
        const enrollmentId = device?.identity.enrollmentId;
        return buildReadinessReport(
          {
            databaseOpen: store?.db.open ?? false,
            schemaVersion,
            latestSchemaVersion: migrations.length,
            credentialStoreAvailable: protector.isAvailable(),
            enrollmentStatus: device?.status ?? null,
            preparedStaff: store
              ? (
                  store.db
                    .prepare(
                      "SELECT count(*) AS n FROM staff_credential WHERE enrollment_id = ?",
                    )
                    .get(enrollmentId ?? "") as { n: number }
                ).n
              : 0,
            ...unconfirmedFacts(),
            ...offlineAuthorityFacts(enrollmentId),
            ...journalSyncFacts(enrollmentId),
            ...offlineCounterFacts(enrollmentId),
            ...printers,
            ...disk,
            ...(storeBackups ? { storeBackups: storeBackups.status() } : {}),
          },
          new Date(),
        );
      },
      checkApi: () => checkApi(currentApiBaseUrl(), mainFetch),
      listPrinters: async () => (await installedPrinters()) ?? [],
      printTestReceipt: ({ printerName }) =>
        printTestReceipt(printerName, app.getVersion()),
      getDeviceState: () => {
        if (terminal) return terminal.state();
        const windows = classifyWindowsSession(readWindowsSession());
        return {
          serverUrl: currentApiBaseUrl(),
          serverUrlEditable: false,
          enrollment: null,
          operator: null,
          staffSession: null,
          pin: null,
          locked: false,
          counterStaff: [],
          branches: [],
          windowsSession: {
            protocol: windows.protocol,
            remoteSession: windows.remoteSession,
          },
        };
      },
      setServerUrl: ({ url }) =>
        act(logger, "setServerUrl", (service) => {
          if (!store)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          if (new DeviceStore(store.db).read())
            throw new ActionFailure(
              "ALREADY_ENROLLED",
              "An enrolled counter keeps the server it enrolled with.",
            );
          writeServerUrl(
            store.db,
            normalizeServerUrl(url, app.isPackaged),
            new Date(),
          );
          return service.state();
        }),
      signIn: ({ email, password }) =>
        act(logger, "signIn", (service) => service.signIn(email, password)).then(
          refreshBrandAfter,
        ),
      signOut: () => act(logger, "signOut", (service) => service.signOut()),
      refreshEnrollment: () =>
        act(logger, "refreshEnrollment", (service) => service.refreshStatus()),
      listCounters: ({ branchId, includeInactive }) =>
        act(logger, "listCounters", (service) =>
          service.listCounters(branchId, includeInactive),
        ),
      updateCounter: ({ branchId, registerId, label, isActive }) =>
        act(logger, "updateCounter", (service) =>
          service.updateCounter(branchId, registerId, { label, isActive }),
        ),
      deleteCounter: ({ branchId, registerId }) =>
        act(logger, "deleteCounter", async (service) => {
          await service.deleteCounter(branchId, registerId);
          return {};
        }),
      createCounter: ({ branchId, label }) =>
        act(logger, "createCounter", (service) =>
          service.createCounter(branchId, label),
        ),
      enroll: (input) =>
        act(logger, "enroll", (service) => service.enroll(input)),
      enrollWithCode: (input) =>
        act(logger, "enrollWithCode", (service) =>
          service.enrollWithCode(input),
        ),
      catalog: () =>
        act(logger, "catalog", () => {
          if (!checkout)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          return checkout.catalog();
        }),
      submitCheckout: ({
        lines,
        tender,
        dispensing: details,
        coSign,
        discountCoSign,
      }) =>
        act(logger, "submitCheckout", async () => {
          if (!checkout)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          const sale = await checkout.submit(
            lines,
            tender,
            details,
            coSign,
            discountCoSign,
          );
          recentSales.set(sale.saleId, sale);
          postSale(sale);
          return sale;
        }),
      holdCart: ({ lines, label, dispensing: details }) =>
        act(logger, "holdCart", () => {
          if (!checkout)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          return checkout.hold(lines, label, details);
        }),
      reportUnknownBarcode: ({ code }) =>
        act(logger, "reportUnknownBarcode", () => {
          if (!checkout)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          return checkout.reportUnknownBarcode(code);
        }),
      listHolds: () =>
        act(logger, "listHolds", () => {
          if (!checkout)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          return checkout.holds();
        }),
      recallHold: ({ holdId }) =>
        act(logger, "recallHold", async () => {
          if (!checkout || !dispensing)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          const held = await checkout.recall(holdId);
          // The hold keeps ids only; one that no longer resolves comes back unlinked.
          const [customer, prescription] = await Promise.all([
            held.customerId
              ? dispensing.customer(held.customerId).catch(() => null)
              : null,
            held.prescriptionId
              ? dispensing.prescription(held.prescriptionId).catch(() => null)
              : null,
          ]);
          return { lines: held.lines, customer, prescription };
        }),
      listDiscountApprovers: () =>
        act(logger, "listDiscountApprovers", () => {
          if (!checkout)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          return checkout.discountApprovers();
        }),
      pendingCheckouts: () => checkout?.pending() ?? [],
      retryCheckout: ({ draftId, coSign, discountCoSign }) =>
        act(logger, "retryCheckout", async () => {
          if (!checkout)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          const sale = await checkout.retry(draftId, coSign, discountCoSign);
          recentSales.set(sale.saleId, sale);
          postSale(sale);
          return sale;
        }),
      searchCustomers: ({ q }) =>
        act(logger, "searchCustomers", async () => {
          if (!dispensing)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          return requireLoyalty().withRewards(await dispensing.customers(q));
        }),
      customerLoyalty: ({ customerId }) =>
        act(logger, "customerLoyalty", () => requireLoyalty().customer(customerId)),
      enrolLoyalty: ({ customerId, consentText }) =>
        act(logger, "enrolLoyalty", () =>
          requireLoyalty().enrol(customerId, consentText),
        ),
      requestPointsCode: ({ customerId, points }) =>
        act(logger, "requestPointsCode", () =>
          requireLoyalty().requestCode(customerId, points),
        ),
      verifyPointsCode: ({ customerId, codeId, code }) =>
        act(logger, "verifyPointsCode", () =>
          requireLoyalty().verifyCode(customerId, codeId, code),
        ),
      customerAccount: ({ customerId }) =>
        act(logger, "customerAccount", () =>
          requireCustomerPayments().account(customerId),
        ),
      takeCustomerPayment: (input) =>
        act(logger, "takeCustomerPayment", async () => {
          const taken = await requireCustomerPayments().take(input);
          if (taken.method !== "cash") return { ...taken, expectedCashMinorAfter: null };
          const executor = terminal?.current()?.staff.staffUserId;
          if (!executor || !shifts) return { ...taken, expectedCashMinorAfter: null };
          recordAfterDirectCustomerPayment(
            shifts,
            taken.customerPaymentId,
            taken.amountMinor,
            executor,
            taken.alreadyApplied,
          );
          return { ...taken, expectedCashMinorAfter: await expectedCashAfterPosting() };
        }),
      reverseCustomerPayment: (input) =>
        act(logger, "reverseCustomerPayment", async () => {
          const { alreadyApplied, ...reversed } =
            await requireCustomerPayments().reverse(input);
          if (reversed.method !== "cash") return { ...reversed, expectedCashMinorAfter: null };
          const executor = terminal?.current()?.staff.staffUserId;
          if (!executor || !shifts) return { ...reversed, expectedCashMinorAfter: null };
          recordAfterDirectCustomerPaymentReversal(
            shifts,
            input.customerPaymentId,
            reversed.amountMinor,
            executor,
            alreadyApplied,
          );
          return { ...reversed, expectedCashMinorAfter: await expectedCashAfterPosting() };
        }),
      printCustomerPaymentReceipt: (input) => {
        const device = store ? new DeviceStore(store.db).read() : null;
        if (!device)
          return { ok: false, error: "The counter is still starting." };
        return printHtml(
          input.printerName,
          renderCustomerPaymentReceiptHtml(input, {
            branchName: device.branchName,
            counterLabel: device.counterLabel,
            accent: counterBrand.receiptAccent(),
          }),
        );
      },
      searchPrescriptions: (filter) =>
        act(logger, "searchPrescriptions", () => {
          if (!dispensing)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          return dispensing.prescriptions(filter);
        }),
      recordPrescription: (input) =>
        act(logger, "recordPrescription", () => {
          if (!dispensing)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          return dispensing.record(input);
        }),
      checkPrescription: (input) =>
        act(logger, "checkPrescription", () => {
          if (!dispensing)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          return dispensing.check(input);
        }),
      prescriptionRules: () =>
        act(logger, "prescriptionRules", () => {
          if (!dispensing)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          return dispensing.rules();
        }),
      listApprovers: () =>
        act(logger, "listApprovers", () => {
          if (!dispensing)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          return dispensing.approvers();
        }),
      printSaleReceipt: ({ saleId, printerName }) => {
        const sale = recentSales.get(saleId);
        const device = store ? new DeviceStore(store.db).read() : null;
        if (!sale || !device)
          return {
            ok: false,
            error: "That sale is not available to print here.",
          };
        return printHtml(
          printerName,
          renderSaleReceiptHtml(
            onlineReceiptSale(sale),
            {
              branchName: device.branchName,
              counterLabel: device.counterLabel,
              accent: counterBrand.receiptAccent(),
            },
            { reprint: printedSales.has(saleId) },
          ),
        ).then((result) => {
          if (result.ok) printedSales.add(saleId);
          return result;
        });
      },
      counterWork: () =>
        act(logger, "counterWork", () => {
          if (!counterWork)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          return counterWork.list();
        }),
      refundsReady: () =>
        act(logger, "refundsReady", () => {
          if (!counterWork)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          return counterWork.refundsReady();
        }),
      executeRefund: ({ refundRequestId }) =>
        act(logger, "executeRefund", async () => {
          if (!counterWork)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          const executed = await counterWork.executeRefund(refundRequestId);
          const executor = terminal?.current()?.staff.staffUserId;
          if (executor && shifts)
            recordAfterDirectRefundExecute(
              shifts,
              executed.refundRequestId,
              executed.refundedTo,
              executor,
              executed.alreadyApplied,
            );
          return executed;
        }),
      cashPayoutsReady: () =>
        act(logger, "cashPayoutsReady", () => {
          if (!counterWork)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          return counterWork.cashPayoutsReady();
        }),
      executeCashPayout: ({ cashPayoutId }) =>
        act(logger, "executeCashPayout", async () => {
          if (!counterWork)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          const executed = await counterWork.executeCashPayout(cashPayoutId);
          const executor = terminal?.current()?.staff.staffUserId;
          let expectedCashMinorAfter: number | null = null;
          if (executor && shifts) {
            recordAfterDirectPayoutExecute(
              shifts,
              cashPayoutId,
              executed.amountMinor,
              executor,
              executed.alreadyApplied,
            );
            expectedCashMinorAfter =
              shifts?.state().current?.expectedCashMinor ?? null;
            try {
              await shifts?.refresh();
              expectedCashMinorAfter =
                shifts?.state().current?.expectedCashMinor ??
                expectedCashMinorAfter;
            } catch {
              /* local expected cash is already updated */
            }
          }
          return { ...executed, expectedCashMinorAfter };
        }),
      printSupplierCashPayoutReceipt: (input) => {
        const device = store ? new DeviceStore(store.db).read() : null;
        if (!device)
          return { ok: false, error: "The counter is still starting." };
        return printHtml(
          input.printerName,
          renderSupplierCashPayoutReceiptHtml(input, {
            branchName: device.branchName,
            counterLabel: device.counterLabel,
            accent: counterBrand.receiptAccent(),
          }),
        );
      },
      stockCasesReady: () =>
        act(logger, "stockCasesReady", () => {
          if (!counterWork)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          return counterWork.stockCasesReady();
        }),
      resolveStockCase: ({ resolutionId, counts }) =>
        act(logger, "resolveStockCase", () => {
          if (!counterWork)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          return counterWork.resolveStockCase(resolutionId, counts);
        }),
      returnFindSale: ({ invoiceNo }) =>
        act(logger, "returnFindSale", () => {
          if (!returns)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          return returns.findSale(invoiceNo);
        }),
      returnSearchSales: (filter) =>
        act(logger, "returnSearchSales", () => {
          if (!returns)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          return returns.searchSales(filter);
        }),
      salesList: (input) =>
        act(logger, "salesList", () => {
          if (!salesHistory)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          return salesHistory.list(input);
        }),
      saleDetail: ({ invoiceNo }) =>
        act(logger, "saleDetail", () => {
          if (!salesHistory)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          return salesHistory.detail(invoiceNo);
        }),
      reprintSale: async ({ invoiceNo, printerName }) => {
        if (!salesHistory)
          return { ok: false, error: "The counter is still starting." };
        try {
          return await salesHistory.reprint(invoiceNo, printerName);
        } catch (error) {
          return {
            ok: false,
            error:
              error instanceof Error
                ? error.message
                : "The receipt did not print.",
          };
        }
      },
      addSaleNote: ({ saleId, body }) =>
        act(logger, "addSaleNote", () => {
          if (!salesHistory)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          return salesHistory.addNote(saleId, body);
        }),
      listVoidApprovers: () =>
        act(logger, "listVoidApprovers", () => {
          if (!salesHistory)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          return salesHistory.voidApprovers();
        }),
      voidSale: (input) =>
        act(logger, "voidSale", async () => {
          if (!salesHistory)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          const { approverName, result } = await salesHistory.voidSale(input);
          // The cash it took goes back to the customer: the counter's own drawer figure too.
          const executor = terminal?.current()?.staff.staffUserId;
          if (executor && shifts)
            recordAfterDirectSaleVoid(
              shifts,
              result.saleId,
              result.paidBack,
              executor,
              result.effect === "already_applied",
            );
          return {
            invoiceNo: result.invoiceNo,
            approverName,
            paidBack: result.paidBack.map(({ method, amountMinor }) => ({ method, amountMinor })),
          };
        }),
      returnsToday: () =>
        act(logger, "returnsToday", () => {
          if (!returns)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          return returns.today();
        }),
      listRefundApprovers: () =>
        act(logger, "listRefundApprovers", () => {
          if (!returns)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          return returns.approvers();
        }),
      approveReturn: ({ saleId, refundRequestId, coSign }) =>
        act(logger, "approveReturn", async () => {
          if (!returns)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          const outcome = await returns.approve(saleId, refundRequestId, coSign);
          // The co-sign can let the refund execute here: its cash leaves this shift's drawer too.
          const executor = terminal?.current()?.staff.staffUserId;
          if (executor && shifts) recordAfterReturnOutcome(shifts, outcome, executor);
          return outcome;
        }),
      submitReturn: (input) =>
        act(logger, "submitReturn", async () => {
          if (!returns)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          const outcome = await returns.submit(input);
          // A cash refund done here leaves the open shift's drawer: the counter's own figure too.
          const executor = terminal?.current()?.staff.staffUserId;
          if (executor && shifts) recordAfterReturnOutcome(shifts, outcome, executor);
          return outcome;
        }),
      pendingCommands: () => commands?.pending() ?? [],
      retryCommand: ({ commandId }) =>
        act(logger, "retryCommand", async () => {
          if (!commands)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          const receipt = await commands.retry(commandId);
          const executor = terminal?.current()?.staff.staffUserId;
          // A lost-response payout or refund left this drawer when it went through; book it now,
          // from the receipt alone — no lookup that could fail after the retry succeeded.
          if (shifts && executor) recordAfterCommandRetry(shifts, receipt, executor);
          return { replayed: receipt.replayed };
        }),
      stockSearch: (input) =>
        act(logger, "stockSearch", () => {
          if (!stock)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          return stock.search(input);
        }),
      stockAttention: () =>
        act(logger, "stockAttention", () => {
          if (!stock)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          return stock.attention();
        }),
      productStock: ({ productId }) =>
        act(logger, "productStock", () => {
          if (!stock)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          return stock.product(productId);
        }),
      adjustStock: (input) =>
        act(logger, "adjustStock", () => {
          if (!stock)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          return stock.adjust(input);
        }),
      quarantineBatch: (input) =>
        act(logger, "quarantineBatch", () => {
          if (!stock)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          return stock.quarantine(input);
        }),
      confirmBatchExpiry: (input) =>
        act(logger, "confirmBatchExpiry", () => {
          if (!stock)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          return stock.confirmExpiry(input);
        }),
      releaseQuarantine: (input) =>
        act(logger, "releaseQuarantine", () => {
          if (!stock)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          return stock.releaseQuarantine(input);
        }),
      stockPermissions: () =>
        act(logger, "stockPermissions", () => {
          if (!stock)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          return stock.permissions();
        }),
      counterNotifications: () =>
        act(logger, "counterNotifications", () => {
          if (!notifications)
            throw new ActionFailure("NOT_READY", "The counter is still starting.");
          return notifications.list();
        }),
      counterNotificationAct: (input) =>
        act(logger, "counterNotificationAct", () => {
          if (!notifications)
            throw new ActionFailure("NOT_READY", "The counter is still starting.");
          return notifications.act(input);
        }),
      counterWebTaskCount: () =>
        act(logger, "counterWebTaskCount", () => {
          if (!counterWork)
            throw new ActionFailure("NOT_READY", "The counter is still starting.");
          return counterWork.webTaskCount();
        }),
      heldWriteOffsAtCounter: () =>
        act(logger, "heldWriteOffsAtCounter", () => {
          if (!counterWork)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          return counterWork.heldWriteOffsAtCounter();
        }),
      counterWorkDetail: ({ kind, id }) =>
        act(logger, "counterWorkDetail", () => {
          if (!counterWork)
            throw new ActionFailure("NOT_READY", "The counter is still starting.");
          return counterWork.detail(kind, id);
        }),
      reportCounterMismatch: (input) =>
        act(logger, "reportCounterMismatch", () => {
          if (!counterWork)
            throw new ActionFailure("NOT_READY", "The counter is still starting.");
          return counterWork.reportMismatch(input);
        }),
      receiveCounterTransfer: (input) =>
        act(logger, "receiveCounterTransfer", () => {
          if (!counterWork)
            throw new ActionFailure("NOT_READY", "The counter is still starting.");
          return counterWork.receiveTransfer(input);
        }),
      completeCounterReturn: ({ id }) =>
        act(logger, "completeCounterReturn", () => {
          if (!counterWork)
            throw new ActionFailure("NOT_READY", "The counter is still starting.");
          return counterWork.completeReturn(id);
        }),
      printCounterReturnNote: ({ id, printerName, copies }) =>
        act(logger, "printCounterReturnNote", async () => {
          if (!counterWork)
            throw new ActionFailure("NOT_READY", "The counter is still starting.");
          // Read from the server, not the screen, and only for the approved version: the paper
          // the rep signs names the return as it stands now.
          const detail = await counterWork.returnForNote(id);
          const device = store ? new DeviceStore(store.db).read() : null;
          const place = {
            branchName: device?.branchName ?? "",
            counterLabel: device?.counterLabel ?? "",
            accent: counterBrand.receiptAccent(),
          };
          const printedAt = new Date();
          // Two copies: the rep signs one and the branch keeps the other. A retry after a failure
          // asks for only the copies that did not print.
          return printCopies(copies ?? RETURN_NOTE_COPIES, (copy) =>
            printHtml(
              printerName,
              renderSupplierReturnNoteHtml(detail as CounterWorkReturnDetail, place, {
                copy: copy === "supplier" ? "Supplier copy" : "Branch copy",
                printedAt,
              }),
            ),
          );
        }),
      undoableImports: () =>
        act(logger, "undoableImports", () => {
          if (!counterWork)
            throw new ActionFailure("NOT_READY", "The counter is still starting.");
          return counterWork.undoableImports();
        }),
      counterCounts: () =>
        act(logger, "counterCounts", () => {
          if (!counterWork)
            throw new ActionFailure("NOT_READY", "The counter is still starting.");
          return counterWork.openCounts();
        }),
      counterCount: ({ id }) =>
        act(logger, "counterCount", () => {
          if (!counterWork)
            throw new ActionFailure("NOT_READY", "The counter is still starting.");
          return counterWork.count(id);
        }),
      saveCounterCounts: ({ id, lines }) =>
        act(logger, "saveCounterCounts", () => {
          if (!counterWork)
            throw new ActionFailure("NOT_READY", "The counter is still starting.");
          return counterWork.saveCounts(id, lines);
        }),
      counterCountStep: ({ id, step }) =>
        act(logger, "counterCountStep", () => {
          if (!counterWork)
            throw new ActionFailure("NOT_READY", "The counter is still starting.");
          return counterWork.countStep(id, step);
        }),
      undoCounterImport: ({ importId }) =>
        act(logger, "undoCounterImport", () => {
          if (!counterWork)
            throw new ActionFailure("NOT_READY", "The counter is still starting.");
          return counterWork.undoImport(importId);
        }),
      postCounterImportStock: (input) =>
        act(logger, "postCounterImportStock", () => {
          if (!counterWork)
            throw new ActionFailure("NOT_READY", "The counter is still starting.");
          return counterWork.postImportStock(input);
        }),
      postCounterStocktake: ({ id }) =>
        act(logger, "postCounterStocktake", () => {
          if (!counterWork)
            throw new ActionFailure("NOT_READY", "The counter is still starting.");
          return counterWork.postStocktake(id);
        }),
      dispatchCounterTransfer: ({ id }) =>
        act(logger, "dispatchCounterTransfer", () => {
          if (!counterWork)
            throw new ActionFailure("NOT_READY", "The counter is still starting.");
          return counterWork.dispatchTransfer(id);
        }),
      postCounterReceipt: ({ kind, id }) =>
        act(logger, "postCounterReceipt", () => {
          if (!counterWork)
            throw new ActionFailure("NOT_READY", "The counter is still starting.");
          return counterWork.postReceipt(kind, id);
        }),
      postHeldWriteOff: ({ heldAdjustmentId, approvalEvidenceId }) =>
        act(logger, "postHeldWriteOff", () => {
          if (!counterWork)
            throw new ActionFailure(
              "NOT_READY",
              "The counter is still starting.",
            );
          return counterWork.postHeldWriteOff(
            heldAdjustmentId,
            approvalEvidenceId,
          );
        }),
      confirmTestReceipt: ({ printerName }) =>
        act(logger, "confirmTestReceipt", (service) =>
          service.confirmTestReceipt(printerName),
        ),
      offlineCounter: () =>
        act(logger, "offlineCounter", (service) => service.offlineCounter()),
      activateOffline: ({ authorizationId }) =>
        act(logger, "activateOffline", (service) =>
          service.activateOffline(authorizationId),
        ),
      setPin: ({ pin, password }) =>
        act(logger, "setPin", (service) => service.setPin(pin, password)),
      preparePin: ({ pin }) =>
        act(logger, "preparePin", (service) => service.preparePin(pin)),
      lock: () => act(logger, "lock", (service) => service.lock()),
      unlock: ({ pin }) =>
        act(logger, "unlock", (service) => service.unlock(pin)),
      getShift: () =>
        shifts?.state() ?? { current: null, lastClosed: null, unsynced: [] },
      getJournalSync: () => {
        const enrollmentId = currentEnrollmentId();
        return journalSyncForRenderer(
          journalSyncFacts(enrollmentId).journalSync?.view ?? null,
          store?.db ?? null,
          enrollmentId,
          authorityRefresh?.status() ?? null,
        );
      },
      getOfflineMode: () => offlineModeForRenderer(offlineMode?.view() ?? null),
      getOfflineJournalQueue: () => {
        const enrollmentId = store
          ? new DeviceStore(store.db).read()?.identity.enrollmentId
          : undefined;
        if (!store || !enrollmentId) return EMPTY_JOURNAL_QUEUE;
        const view = offlineMode?.view() ?? null;
        try {
          return readOfflineJournalQueue(store.db, enrollmentId, {
            connected: view ? view.connected && view.mode !== "offline" : true,
          });
        } catch (error) {
          logger.error("journal_queue.read_failed", { error });
          return EMPTY_JOURNAL_QUEUE;
        }
      },
      offlineStaff: () =>
        offlineStaffForRenderer(
          offlineCounter?.state() ?? {
            signedIn: null,
            people: [],
            hours: null,
          },
        ),
      offlineSignIn: ({ staffUserId, pin }) =>
        act(logger, "offlineSignIn", () =>
          offlineStaffForRenderer(
            requireOfflineCounter().signIn(staffUserId, pin),
          ),
        ),
      offlineOpenShift: ({ pin, count }) =>
        act(logger, "offlineOpenShift", () =>
          offlineStaffForRenderer(
            requireOfflineCounter().openShift(pin, count),
          ),
        ),
      offlineCloseShift: ({ count, varianceNote, assistance }) =>
        act(logger, "offlineCloseShift", () =>
          offlineStaffForRenderer(
            requireOfflineCounter().closeShift(count, {
              varianceNote,
              assistance,
            }),
          ),
        ),
      offlineAcknowledgeHours: (input) =>
        act(logger, "offlineAcknowledgeHours", () =>
          offlineStaffForRenderer(
            requireOfflineCounter().acknowledgeHours(input),
          ),
        ),
      offlineStock: () =>
        act(logger, "offlineStock", () => requireOfflineSale().stock()),
      offlineQuote: ({ items }) =>
        act(logger, "offlineQuote", () => requireOfflineSale().quote(items)),
      offlinePrepareCard: (input) =>
        act(logger, "offlinePrepareCard", () =>
          requireOfflineSale().prepareCard(input),
        ),
      offlineOpenCard: () =>
        act(logger, "offlineOpenCard", () => requireOfflineSale().openCard()),
      offlineCardOutcome: ({ attemptId, outcome }) =>
        act(logger, "offlineCardOutcome", () => {
          if (outcome.kind !== "approved")
            return requireOfflineSale().recordCardOutcome({
              attemptId,
              outcome,
            });
          // The time on the slip, not the time it was recorded: it may be recorded long after.
          const approvedAt = Date.parse(outcome.approvedAt);
          if (!Number.isSafeInteger(approvedAt))
            throw new ActionFailure(
              "INVALID_RECORD",
              "Check the time on the card slip.",
            );
          return requireOfflineSale().recordCardOutcome({
            attemptId,
            outcome: { ...outcome, approvedAt },
          });
        }),
      offlineCommitSale: (input) =>
        act(logger, "offlineCommitSale", () =>
          requireOfflineSale().commit(input),
        ),
      printOfflineReceipt: ({ saleCommandId, printerName }) => {
        // Kept on disk with the sale, so it can be reprinted after a restart while still offline.
        const sales = offlineSale;
        const receipt = sales?.receipt(saleCommandId);
        const device = store ? new DeviceStore(store.db).read() : null;
        if (!sales || !receipt || !device)
          return {
            ok: false,
            error: "That sale is not available to print here.",
          };
        // The first print is kept on disk with the sale, so a reprint after a restart says so.
        return printHtml(
          printerName,
          renderSaleReceiptHtml(
            offlineReceiptForPrinting(receipt),
            {
              branchName: device.branchName,
              counterLabel: device.counterLabel,
              accent: counterBrand.receiptAccent(),
            },
            { reprint: sales.printedBefore(saleCommandId) },
          ),
        ).then((result) => {
          if (result.ok) sales.markPrinted(saleCommandId);
          return result;
        });
      },
      offlineSales: () =>
        act(logger, "offlineSales", () => requireOfflineSupport().sales()),
      noteSaleProblem: (input) =>
        act(logger, "noteSaleProblem", () =>
          requireOfflineSupport().recordIncident(input),
        ),
      cardAttempts: () =>
        act(logger, "cardAttempts", () =>
          requireOfflineSupport().cardAttempts(),
        ),
      prepareCardAttempt: (input) =>
        act(logger, "prepareCardAttempt", () =>
          requireOfflineSupport().prepareCard(input),
        ),
      recordCardOutcome: (input) =>
        act(logger, "recordCardOutcome", () =>
          requireOfflineSupport().recordCardOutcome(input),
        ),
      refreshShift: () =>
        act(logger, "refreshShift", () => requireShifts().refresh()),
      openShift: ({ pin, count }) =>
        act(logger, "openShift", () => requireShifts().open(pin, count)),
      closeShift: ({ count, varianceNote, assistance }) =>
        act(logger, "closeShift", () =>
          requireShifts().close(count, { varianceNote, assistance }),
        ),
      retryShiftClose: ({ pin }) =>
        act(logger, "retryShiftClose", () => requireShifts().retryClose(pin)),
      listShifts: () => act(logger, "listShifts", () => requireShifts().list()),
      shiftDetail: ({ workSessionId }) =>
        act(logger, "shiftDetail", () => requireShifts().detail(workSessionId)),
      printXReport: ({ printerName }) =>
        act(logger, "printXReport", async (service) => {
          const report = await requireShifts().xReport();
          const device = store ? new DeviceStore(store.db).read() : null;
          const printedBy = service.current()?.staff.staffName ?? "";
          return printHtml(
            printerName,
            renderXReportHtml({
              branchName: device?.branchName ?? "",
              counterLabel: device?.counterLabel ?? "",
              shiftNumber: report.shift.shiftNumber,
              staffName: report.shift.staffName,
              openedAt: report.shift.openedAt,
              printedAt: new Date(),
              printedBy,
              summary: report.summary,
              current: report.current,
            }),
          );
        }),
      pinSignIn: ({ staffUserId, pin }) =>
        act(logger, "pinSignIn", (service) =>
          service.signInWithPin(staffUserId, pin),
        ).then(refreshBrandAfter),
    },
    { isTrustedSender: (url) => isAppUrl(url, devServerOrigin), logger },
  );
}

function showStartupError(error: unknown): void {
  dialog.showErrorBox(
    "PharmaCeylon POS cannot start",
    `${error instanceof Error ? error.message : "The local database could not be opened."}\n\n` +
      "Do not delete or move any files. Contact support.",
  );
}

/**
 * Anything `start` throws ends in an error box and an exit. Left alone, the process would keep the
 * single-instance lock with no window, so that starting the app again does nothing (P5 #51).
 */
function failStartup(error: unknown): void {
  console.error("startup.failed", error);
  try {
    showStartupError(error);
  } finally {
    app.exit(1);
  }
}

async function start(): Promise<void> {
  const logger = createLogger(join(app.getPath("userData"), "logs"));
  const dataDir = join(app.getPath("userData"), "data");

  hardenSession(session.defaultSession, devServerOrigin);
  if (!devServerUrl) serveRenderer(join(__dirname, "../renderer"));
  if (app.isPackaged) Menu.setApplicationMenu(null);

  if (smokeMode) {
    const result = await runSmokeTest({
      dataDir,
      protector,
      registerIpc: (version) => registerIpc(version, logger),
    });
    await logger.flush();
    app.exit(result.ok ? 0 : 1);
    return;
  }

  // P5 #51: backups of the store stay on this computer, beside its data (decisions of 2026-11-10).
  const backupsDir = join(app.getPath("userData"), "backups");
  const opened = openStoreAtStartup({
    dataDir,
    backupsDir,
    protector,
    migrations,
    appVersion: app.getVersion(),
    prompt: restorePrompt,
    report: (event, detail) => logger.warn(event, detail),
  });
  if (opened.kind === "restored") {
    // Start again on the restored store, from the top: nothing here has seen it yet.
    await logger.flush();
    app.relaunch();
    app.exit(0);
    return;
  }
  if (opened.kind === "failed") {
    const error = opened.error;
    // Unsafe to continue: no window is created, so nothing can be sold
    // against a database that is missing, unreadable or half-upgraded.
    logger.error("startup.local_store_failed", { error });
    await logger.flush();
    showStartupError(error);
    app.exit(1);
    return;
  }
  store = opened.store;
  const backups = startStoreBackups({
    db: store.db,
    keyPath: store.keyPath,
    backupsDir,
    protector,
    appVersion: app.getVersion(),
    // #166: the copy is written in a worker thread, never on the process checkout runs on.
    runCopy: workerCopyRunner(join(__dirname, "backup-worker.js")),
    report: (error) => logger.warn("store_backup.failed", { error }),
  });
  storeBackups = backups;
  app.once("before-quit", () => backups.stop());

  // P7 #53: only an installed build updates itself (POS_DISABLE_UPDATES=1 turns it off, e.g. on a
  // test PC that must stay on one version).
  const openStore = store;
  appUpdates = new UpdateService({
    updater:
      app.isPackaged && process.env.POS_DISABLE_UPDATES !== "1"
        ? createAppUpdater(logger)
        : null,
    currentVersion: app.getVersion(),
    holds: () => updateHolds(openStore.db, currentEnrollmentId() ?? null),
    backup: async () => {
      // A store with no counter holds nothing to restore, and is not backed up.
      if (!currentEnrollmentId()) return;
      if (!(await backups.backupNow("before_update")))
        throw new Error("The pre-update backup did not complete.");
    },
    logger,
  });
  app.once("before-quit", appUpdates.start());

  logger.info("startup.ready", {
    appVersion: app.getVersion(),
    schemaVersion: store.schemaVersion,
  });
  const deviceStore = new DeviceStore(store.db);
  const offlineJournalWriter = new OfflineJournalWriter({ db: store.db });
  // P4 #50: offline time is the last server-signed time plus Windows uptime since.
  const trustedClock = new TrustedClock({ db: store.db });
  offlineClock = trustedClock;
  // Offline PIN lockouts count down in uptime; save their progress so a restart resumes it.
  const pins = new PinStore(store.db);
  pins.checkpoint();
  setInterval(() => pins.checkpoint(), 60_000).unref();
  app.on("before-quit", () => pins.checkpoint());
  // No cookie jar: the server must see a Bearer client, never a browser session.
  const terminalApi = new ApiSession(currentApiBaseUrl, (url, init) =>
    net.fetch(url, { ...init, credentials: "omit" }),
  );
  brandApi = terminalApi;
  // While someone is signed in, pick up the owner's changes within a few minutes.
  setInterval(() => void counterBrand.refresh(), 5 * 60_000).unref();
  terminal = new TerminalService({
    store: deviceStore,
    pins,
    api: terminalApi,
    serverUrl: currentApiBaseUrl,
    serverUrlEditable: true,
    readWindowsSession: () => classifyWindowsSession(readWindowsSession()),
    listProcesses: listProcessImages,
    appVersion: app.getVersion(),
    logger,
    offlineJournal: offlineJournalWriter,
    health: terminalHealth,
  });
  // W6 #68 Phase B: "last heard from" and the app version on Settings → Counters.
  setInterval(
    () => void terminal?.checkIn(),
    TERMINAL_CHECK_IN_INTERVAL_MS,
  ).unref();
  const authorityKeyId = setting("POS_OFFLINE_AUTHORITY_KEY_ID");
  const authorityPublicKey = setting("POS_OFFLINE_AUTHORITY_PUBLIC_KEY");
  if (authorityKeyId && authorityPublicKey) {
    try {
      const publicKey = createPublicKey(authorityPublicKey);
      if (publicKey.asymmetricKeyType !== "ed25519")
        throw new Error("Expected Ed25519 public key");
      const { refresh, stop: stopRefresh } = startOfflineAuthorityRefresh({
        db: store.db,
        api: terminalApi,
        terminal,
        readDevice: () => deviceStore.read(),
        signer: { keyId: authorityKeyId, publicKey },
        report: (error) =>
          logger.warn("offline_authority.refresh_failed", { error }),
        clock: trustedClock,
      });
      authorityRefresh = refresh;
      app.once("before-quit", stopRefresh);
      // P5 #51: the journal upload and reconnect drain, verified with the same server key.
      const { sync, stop: stopSync } = startOfflineJournalSync({
        db: store.db,
        api: terminalApi,
        terminal,
        signer: { keyId: authorityKeyId, publicKey },
        refresh,
        report: (error) =>
          logger.warn("offline_journal.sync_failed", { error }),
        clock: trustedClock,
      });
      journalSync = sync;
      app.once("before-quit", stopSync);
      // P4 #50: going offline, and back. Only with a server key: without one nothing is verified.
      const { mode, stop: stopMode } = startOfflineMode({
        db: store.db,
        clock: trustedClock,
        journal: offlineJournalWriter,
        readDevice: () => deviceStore.read(),
        probe: async () =>
          (await checkApi(currentApiBaseUrl(), mainFetch)).reachable,
        report: (view, previous) =>
          logger.info("offline_mode.changed", {
            from: previous,
            to: view.mode,
            reason: view.reason,
            clock: view.clock,
          }),
        onError: (error) => logger.warn("offline_mode.check_failed", { error }),
      });
      offlineMode = mode;
      app.once("before-quit", stopMode);
      offlineCounter = new OfflineCounterService({
        db: store.db,
        device: deviceStore,
        pins,
        journal: offlineJournalWriter,
        clock: trustedClock,
        mode,
        logger,
      });
      offlineSale = new OfflineSaleService({
        db: store.db,
        counter: offlineCounter,
        journal: offlineJournalWriter,
        logger,
      });
    } catch (error) {
      logger.error("offline_authority.invalid_public_key", { error });
    }
  }
  checkout = new CheckoutService({
    db: store.db,
    api: terminalApi,
    terminal,
    logger,
    offlineJournal: offlineJournalWriter,
  });
  commands = new SignedCommandService({
    db: store.db,
    api: terminalApi,
    terminal,
    logger,
  });
  dispensing = new DispensingService({ api: terminalApi, terminal, commands });
  loyalty = new CounterLoyaltyService({ api: terminalApi, terminal });
  customerPayments = new CounterCustomerPaymentsService({
    api: terminalApi,
    terminal,
    commands,
  });
  counterWork = new CounterWorkService({
    api: terminalApi,
    terminal,
    commands,
  });
  shifts = new ShiftService({
    db: store.db,
    api: terminalApi,
    terminal,
    device: deviceStore,
    logger,
  });
  offlineSupport = new OfflineSupportService({
    db: store.db,
    terminal,
    journal: offlineJournalWriter,
  });
  stock = new StockLookupService({ api: terminalApi, terminal, commands });
  // N1 #391: whoever is at the counter, online (a PIN session) or signed in during an outage.
  const signedInTerminal = terminal;
  notifications = new CounterNotificationsService({
    db: store.db,
    api: terminalApi,
    person: () => {
      const online = signedInTerminal.current();
      if (online)
        return {
          staffUserId: online.staff.staffUserId,
          branchId: online.identity.branchId,
          online: true,
        };
      const offline = offlineCounter?.state().signedIn;
      const device = deviceStore.read();
      if (!offline || !device) return null;
      return {
        staffUserId: offline.staffUserId,
        branchId: device.identity.branchId,
        online: false,
      };
    },
  });
  returns = new ReturnsService({ api: terminalApi, terminal, commands });
  salesHistory = new SalesHistoryService({
    api: terminalApi,
    terminal,
    commands,
    openShift: () => {
      const open = shifts?.state().current;
      return open && open.status === "open"
        ? { workSessionId: open.workSessionId, shiftNumber: open.shiftNumber }
        : null;
    },
    counterLabel: () => (store ? new DeviceStore(store.db).read()?.counterLabel ?? null : null),
    print: (sale, printerName, status) => {
      const device = store ? new DeviceStore(store.db).read() : null;
      if (!device)
        return Promise.resolve({ ok: false, error: "This counter isn't set up yet." });
      return printHtml(
        printerName,
        renderSaleReceiptHtml(
          onlineReceiptSale(sale),
          {
            branchName: device.branchName,
            counterLabel: device.counterLabel,
            accent: counterBrand.receiptAccent(),
          },
          {
            reprint: true,
            reprintedAt: new Date(),
            status: status as "posted" | "voided" | "refunded" | "partially_refunded",
          },
        ),
      );
    },
  });
  registerIpc(store.schemaVersion, logger);
  counterTheme.apply();
  mainWindow = createMainWindow({ devServerUrl, show: true });
  mainWindow.on("closed", () => (mainWindow = null));
}

// Two processes on one SQLite file is how a till ends up with two sales under one receipt number.
if (!smokeMode && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.enableSandbox();
  registerAppScheme();
  hardenWebContents(devServerOrigin);

  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
  app.on("window-all-closed", () => app.quit());
  app.on("will-quit", () => store?.db.close());

  void app.whenReady().then(start).catch(failStartup);
}
