/**
 * Fixed shell layout for Playwright captures at 1024×640 and 1366×768 (PR #170 item 4).
 * Not shipped in the Electron app — built only as screenshot.html.
 */
import { useState } from "react";
import type {
  ApiReachability,
  AppInfo,
  DeviceState,
  JournalSync,
  LocalShift,
  OfflineBackup,
  Printer,
} from "../../shared/ipc-contract";
import { KeyMap, KeyMapProvider, KeyScope } from "./keymap";
import { CounterWork } from "./CounterWork";
import {
  installCounterWorkFixture,
  workShotState,
  type WorkShotState,
} from "./ScreenshotCounterWork";

import { CashShiftPage } from "./CashShift";
import {
  cashShotShift,
  cashShotState,
  installCashFixture,
  type CashShotState,
} from "./ScreenshotCash";
import { OfflineCounter } from "./OfflineCounter";
import { Returns } from "./Returns";
import { installReturnsFixture, returnsShotState, type ReturnsShotState } from "./ScreenshotReturns";
import { Sales } from "./Sales";
import { installSalesFixture, salesShot } from "./ScreenshotSales";
import { installStockFixture, stockShot } from "./ScreenshotStock";
import {
  CounterTestShot,
  counterTestShot,
  installCounterTestFixture,
} from "./ScreenshotCounterTest";
import { Stock } from "./Stock";
import { Sell } from "./Sell";
import {
  installSellFixture,
  sellShotState,
  type SellShotState,
} from "./ScreenshotSell";
import {
  installOfflineFixture,
  offlineMode,
  offlineShot,
  useOfflineShiftState,
} from "./ScreenshotOffline";

const screenshotKeys = new KeyMap();
import sell from "./Sell.module.css";
import { Rail, StatusBar, TitleBar } from "./Shell";
import shell from "./Shell.module.css";
import ui from "./ui.module.css";
import { cx } from "./useAction";
import { emptyEnrollmentOfflineBackup } from "../../shared/ipc-contract";

const ids = {
  ana: "00000000-0000-4000-8000-000000000001",
  branch: "00000000-0000-4000-8000-0000000000b1",
  register: "00000000-0000-4000-8000-0000000000c1",
  till: "00000000-0000-4000-8000-0000000000d1",
  session: "00000000-0000-4000-8000-0000000000e1",
};

const enrollment = {
  status: "active" as const,
  branchId: ids.branch,
  branchName: "Kollupitiya",
  branchCode: "KOL",
  registerId: ids.register,
  tillId: "00000000-0000-4000-8000-0000000000d1",
  counterLabel: "Counter 2",
  label: "Back counter PC",
  terminalId: ids.till,
  enrollmentId: ids.register,
  enrolledAt: "2026-10-14T00:00:00.000Z",
  enrolledByUserId: ids.ana,
  enrolledByName: "Dilini Fernando",
  offlineBackup: emptyEnrollmentOfflineBackup,
  enrollmentFactsLive: true,
  lastTestReceipt: null,
  heldTestReceipt: null,
  enrollmentStatusFetchedAt: null,
};

const session: NonNullable<DeviceState["staffSession"]> = {
  workSessionId: ids.session,
  staffUserId: ids.ana,
  staffName: "Sachini Rathnayake",
  openedAt: "2026-11-11T08:02:00.000Z",
};

const state: DeviceState = {
  serverUrl: "https://pos.pharmaceylon.lk/api/v1",
  serverUrlEditable: true,
  enrollment,
  operator: null,
  staffSession: session,
  pin: { set: true, prepared: true, lockedUntil: null },
  locked: false,
  counterStaff: [
    {
      staffUserId: ids.ana,
      staffName: "Sachini Rathnayake",
      role: "cashier",
      state: "signed_in",
      lockedUntil: null,
    },
  ],
  branches: [],
  windowsSession: { protocol: "console", remoteSession: false },
};

const api: ApiReachability = {
  reachable: true,
  checkedAt: "2026-11-11T14:32:00.000Z",
  latencyMs: 12,
};

const journal: JournalSync = {
  recorded: 0,
  accepted: 0,
  waiting: 0,
  refused: 0,
  syncing: false,
  lastSuccessAt: "2026-11-11T14:32:08.000Z",
  issue: null,
  pause: null,
  lastDrainAt: null,
  lastStockDownloadAt: "2026-11-11T14:30:00.000Z",
  stockDownloadNominated: true,
};

const shift: LocalShift = {
  workSessionId: ids.session,
  shiftNumber: "S-0412",
  staffUserId: ids.ana,
  staffName: "Sachini Rathnayake",
  openedAt: "2026-11-11T08:02:00.000Z",
  openingCashMinor: 500_000,
  openingCount: [{ denominationMinor: 100_000, count: 5 }],
  status: "open",
  sync: "synced",
  error: null,
  expectedCashMinor: 2_485_000,
  closedAt: null,
  closedByName: null,
  closingCashCountMinor: null,
  serverExpectedCashMinor: null,
  varianceMinor: null,
  varianceNote: null,
  assistanceReason: null,
  needsManagerPin: false,
  summary: null,
  summaryAt: null,
};

const printer: Printer = {
  name: "EPSON_TM_T82III",
  displayName: "EPSON TM-T82III",
};

const info: AppInfo = {
  appVersion: "1.0.0",
  electronVersion: "44.7.0",
  schemaVersion: 15,
  packaged: false,
};

function readyUntilBackup(): OfflineBackup {
  const expires = new Date(2030, 5, 15, 22, 0, 0);
  return {
    grantExpiresAt: expires.toISOString(),
    snapshotGeneratedAt: "2026-11-11T14:30:00.000Z",
    authorizedStaff: 4,
    usable: true,
    failures: 0,
    failure: null,
  };
}

const workShot = workShotState(window.location.search);
const workCount = workShot ? installCounterWorkFixture(workShot) : 0;
const shotApi: ApiReachability =
  workShot === "offline" ? { ...api, reachable: false, latencyMs: null } : api;

const sellShot = sellShotState(window.location.search);
if (sellShot) installSellFixture();

const offline = offlineShot(window.location.search);
if (offline) installOfflineFixture(offline);

const cashShot = cashShotState(window.location.search);
if (cashShot) installCashFixture();

const returnsShot = returnsShotState(window.location.search);
if (returnsShot) installReturnsFixture();

const salesShotOn = salesShot(window.location.search);
if (salesShotOn) installSalesFixture();

const stockShotOn = stockShot(window.location.search);
if (stockShotOn) installStockFixture();

const counterTestOn = counterTestShot(window.location.search);
if (counterTestOn) installCounterTestFixture();

export function ScreenshotShell() {
  if (counterTestOn) return <CounterTestShot base={state} />;
  if (offline) return <OfflineShot otherTill={offline.otherTill} />;
  if (cashShot) return <CashShot state={cashShot} />;
  if (returnsShot) return <ReturnsShot state={returnsShot} />;
  if (salesShotOn) return <SalesShot />;
  if (stockShotOn) return <StockShot />;
  if (workShot) return <WorkShot state={workShot} />;
  if (sellShot) return <SellShot state={sellShot} />;
  return (
    <KeyMapProvider map={screenshotKeys}>
      <div className={shell.win} data-screenshot-shell>
        <TitleBar state={state} api={api} journal={journal} />
        <div className={shell.work}>
          <div className={shell.frame}>
            <Rail
              page="sell"
              onPage={() => undefined}
              workCount={0}
              showWork
              session={session}
              personOpen={false}
              onPerson={() => undefined}
              onLock={() => undefined}
            />
            <main className={shell.content}>
              <div className={shell.page}>
                <div className={sell.sell}>
                  <div className={sell.grid}>
                    <MotionPanel
                      title="Find"
                      rows={["Search products", "All · in stock"]}
                    />
                    <MotionPanel
                      title="Ticket"
                      rows={["Panadol 500mg × 2", "Vitamin C 500mg × 1"]}
                    />
                    <MotionPanel
                      title="Pay"
                      rows={["Rs 1,240.00", "Cash selected"]}
                    />
                  </div>
                </div>
              </div>
            </main>
          </div>
          <StatusBar
            state={state}
            api={api}
            journal={journal}
            offlineBackup={readyUntilBackup()}
            printer={printer}
            info={info}
            shift={shift}
          />
        </div>
      </div>
    </KeyMapProvider>
  );
}

/** The shell around the real Sell page, with fixture data (UI1 #205). */
function SellShot({ state: shot }: { state: SellShotState }) {
  const sellShift =
    shot === "long-shift"
      ? {
          ...shift,
          openedAt: new Date(Date.now() - 27 * 3_600_000).toISOString(),
        }
      : {
          ...shift,
          openedAt: new Date(Date.now() - 4 * 3_600_000).toISOString(),
        };
  return (
    <KeyMapProvider map={screenshotKeys}>
      <div
        className={shell.win}
        data-screenshot-shell
        data-screenshot-sell={shot}
      >
        <TitleBar state={state} api={api} journal={journal} />
        <div className={shell.work}>
          <div className={shell.frame}>
            <Rail
              page="sell"
              onPage={() => undefined}
              workCount={0}
              showWork
              session={session}
              personOpen={false}
              onPerson={() => undefined}
              onLock={() => undefined}
            />
            <main className={shell.content}>
              <div className={shell.page}>
                <KeyScope active>
                  <Sell
                    shift={sellShift}
                    onCloseShift={() => undefined}
                    onStartReturn={() => undefined}
                  />
                </KeyScope>
              </div>
            </main>
          </div>
          <StatusBar
            state={state}
            api={api}
            journal={journal}
            offlineBackup={readyUntilBackup()}
            printer={printer}
            info={info}
            shift={sellShift}
          />
        </div>
      </div>
    </KeyMapProvider>
  );
}

/** The shell around the real Cash & shift page, with fixture data (UI1 #205). */
function CashShot({ state: shot }: { state: CashShotState }) {
  const [shiftState, setShiftState] = useState(() => cashShotShift(shot));
  const statusShift = shiftState.current ?? shift;
  return (
    <KeyMapProvider map={screenshotKeys}>
      <div
        className={shell.win}
        data-screenshot-shell
        data-screenshot-cash={shot}
      >
        <TitleBar state={state} api={api} journal={journal} />
        <div className={shell.work}>
          <div className={shell.frame}>
            <Rail
              page="cash"
              onPage={() => undefined}
              workCount={0}
              showWork
              session={session}
              personOpen={false}
              onPerson={() => undefined}
              onLock={() => undefined}
            />
            <main className={shell.content}>
              <div className={shell.page}>
                <KeyScope active>
                  <CashShiftPage
                    device={state}
                    shift={shiftState}
                    onShift={setShiftState}
                    printer={printer}
                  />
                </KeyScope>
              </div>
            </main>
          </div>
          <StatusBar
            state={state}
            api={api}
            journal={journal}
            offlineBackup={readyUntilBackup()}
            printer={printer}
            info={info}
            shift={statusShift}
          />
        </div>
      </div>
    </KeyMapProvider>
  );
}

/** The shell around the real Returns page, with fixture data (UI1 #205). */
function ReturnsShot({ state: shot }: { state: ReturnsShotState }) {
  return (
    <KeyMapProvider map={screenshotKeys}>
      <div className={shell.win} data-screenshot-shell data-screenshot-returns={shot}>
        <TitleBar state={state} api={api} journal={journal} />
        <div className={shell.work}>
          <div className={shell.frame}>
            <Rail
              page="returns"
              onPage={() => undefined}
              workCount={0}
              showWork
              session={session}
              personOpen={false}
              onPerson={() => undefined}
              onLock={() => undefined}
            />
            <main className={shell.content}>
              <div className={shell.page}>
                <KeyScope active>
                  <Returns />
                </KeyScope>
              </div>
            </main>
          </div>
          <StatusBar
            state={state}
            api={api}
            journal={journal}
            offlineBackup={readyUntilBackup()}
            printer={printer}
            info={info}
            shift={shift}
          />
        </div>
      </div>
    </KeyMapProvider>
  );
}

/** The shell around the real Sales page, with fixture data (SH1 #530). */
function SalesShot() {
  return (
    <KeyMapProvider map={screenshotKeys}>
      <div className={shell.win} data-screenshot-shell data-screenshot-sales>
        <TitleBar state={state} api={api} journal={journal} />
        <div className={shell.work}>
          <div className={shell.frame}>
            <Rail
              page="sales"
              onPage={() => undefined}
              workCount={0}
              showWork
              session={session}
              personOpen={false}
              onPerson={() => undefined}
              onLock={() => undefined}
            />
            <main className={shell.content}>
              <div className={shell.page}>
                <KeyScope active>
                  <Sales hasShift onReturn={() => undefined} />
                </KeyScope>
              </div>
            </main>
          </div>
          <StatusBar
            state={state}
            api={api}
            journal={journal}
            offlineBackup={readyUntilBackup()}
            printer={printer}
            info={info}
            shift={shift}
          />
        </div>
      </div>
    </KeyMapProvider>
  );
}

/** The shell around the real Stock page, with fixture data (UI1 #205). */
function StockShot() {
  return (
    <KeyMapProvider map={screenshotKeys}>
      <div className={shell.win} data-screenshot-shell data-screenshot-stock>
        <TitleBar state={state} api={api} journal={journal} />
        <div className={shell.work}>
          <div className={shell.frame}>
            <Rail
              page="stock"
              onPage={() => undefined}
              workCount={0}
              showWork
              session={session}
              personOpen={false}
              onPerson={() => undefined}
              onLock={() => undefined}
            />
            <main className={shell.content}>
              <div className={shell.page}>
                <KeyScope active>
                  <Stock branchName="Kollupitiya" onCommandSent={() => undefined} />
                </KeyScope>
              </div>
            </main>
          </div>
          <StatusBar
            state={state}
            api={api}
            journal={journal}
            offlineBackup={readyUntilBackup()}
            printer={printer}
            info={info}
            shift={shift}
          />
        </div>
      </div>
    </KeyMapProvider>
  );
}

/** The shell around the real Counter work page, with fixture data (#172). */
function WorkShot({ state: shot }: { state: WorkShotState }) {
  return (
    <KeyMapProvider map={screenshotKeys}>
      <div
        className={shell.win}
        data-screenshot-shell
        data-screenshot-work={shot}
      >
        <TitleBar state={state} api={shotApi} journal={journal} />
        <div className={shell.work}>
          <div className={shell.frame}>
            <Rail
              page="work"
              onPage={() => undefined}
              workCount={workCount}
              showWork
              session={session}
              personOpen={false}
              onPerson={() => undefined}
              onLock={() => undefined}
            />
            <main className={shell.content}>
              <div className={shell.page}>
                <KeyScope active>
                  <CounterWork
                    online={shot !== "offline"}
                    you="Sachini Rathnayake"
                    counterLabel="Counter 2"
                  />
                </KeyScope>
              </div>
            </main>
          </div>
          <StatusBar
            state={state}
            api={shotApi}
            journal={journal}
            offlineBackup={readyUntilBackup()}
            printer={printer}
            info={info}
            shift={shift}
          />
        </div>
      </div>
    </KeyMapProvider>
  );
}

function MotionPanel({
  title,
  rows,
  className,
}: {
  title: string;
  rows: string[];
  className?: string;
}) {
  return (
    <div className={cx(ui.panel, className)}>
      <div className={ui.ph}>
        <h2>{title}</h2>
      </div>
      <MotionUl rows={rows} />
    </div>
  );
}

function MotionUl({ rows }: { rows: string[] }) {
  return (
    <ul
      style={{
        margin: "12px 16px",
        padding: 0,
        listStyle: "none",
        color: "var(--pos-text-2)",
      }}
    >
      {rows.map((row) => (
        <li
          key={row}
          style={{
            padding: "6px 0",
            borderBottom: "1px solid var(--pos-line)",
          }}
        >
          {row}
        </li>
      ))}
    </ul>
  );
}

/** The real offline counter (P4 #50) over a fixture `window.pos`, with the server unreachable. */
function OfflineShot({ otherTill }: { otherTill: boolean }) {
  const shift = useOfflineShiftState(otherTill);
  const [mode] = useState(offlineMode);
  const waiting = { ...journal, waiting: 3, recorded: 3 };
  return (
    <KeyMapProvider map={screenshotKeys}>
      <div className={shell.win} data-screenshot-shell data-screenshot-offline>
        <TitleBar
          state={state}
          api={{ ...api, reachable: false, latencyMs: null }}
          journal={waiting}
        />
        <KeyScope active>
          <OfflineCounter
            device={state}
            mode={mode}
            journal={waiting}
            shift={shift}
            onShift={() => undefined}
            printer={printer}
          />
        </KeyScope>
      </div>
    </KeyMapProvider>
  );
}
