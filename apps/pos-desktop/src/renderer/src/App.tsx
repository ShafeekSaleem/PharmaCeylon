import { useCallback, useEffect, useState } from "react";
import type {
  ApiReachability,
  AppInfo,
  DeviceState,
  JournalSync,
  OfflineJournalQueue,
  OfflineModeState,
  Printer,
  ReadinessReport,
  ShiftState,
} from "../../shared/ipc-contract";
import { CashShiftPage, ShiftGate } from "./CashShift";
import { CounterWork } from "./CounterWork";
import full from "./Fullscreen.module.css";
import { Icon } from "./Icon";
import { KeyBinding, KeyScope } from "./keymap";
import { OfflineCounter } from "./OfflineCounter";
import { LastOfflineSale, ReconnectBanner } from "./ReconnectNotice";
import {
  lastOfflineSale,
  noticeSale,
  reconnectNotice,
  serverBlockReason,
} from "./reconnect-model";
import { PersonPanel } from "./Person";
import { Returns } from "./Returns";
import { Sales } from "./Sales";
import { Sell } from "./Sell";
import { Stock } from "./Stock";
import { SetupScreen } from "./Setup";
import { CounterTestScreen } from "./CounterTest";
import { counterTestPending } from "./counter-test-model";
import { Rail, ServerBlock, StatusBar, TitleBar, type Page } from "./Shell";
import shell from "./Shell.module.css";
import { invoke } from "./invoke";
import { SignInScreen } from "./SignIn";
import {
  CriticalBanner,
  NotificationBell,
  NotificationDrawer,
  useCounterNotifications,
} from "./Notifications";
import { bannerNotice, TARGET_PAGE } from "./notifications-model";
import { ThisCounterPage } from "./ThisCounter";
import ui from "./ui.module.css";
import {
  shouldRedirectFromWorkPage,
  showCounterWorkRail,
} from "./counter-work-nav";
import { useShellReadinessPoll } from "./shell-readiness";
import { cx } from "./useAction";

const API_POLL_MS = 15_000;
/** The counter's own copy of its shift is a local read: cheap enough to keep the status bar current. */
const SHIFT_LOCAL_MS = 3_000;
const SHIFT_SERVER_MS = 30_000;
/** The offline journal's upload state (P5 #51) is a local read too. */
const JOURNAL_SYNC_MS = 3_000;
/** Which drain's "all accepted" banner was put away, so it stays away after a restart. */
const DISMISSED_DRAIN_KEY = "pos.reconnect.dismissedDrainAt";

function readDismissedDrain(): string | null {
  try {
    return window.localStorage.getItem(DISMISSED_DRAIN_KEY);
  } catch {
    return null;
  }
}

export function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [readiness, setReadiness] = useState<ReadinessReport | null>(null);
  const [api, setApi] = useState<ApiReachability | null>(null);
  const [device, setDevice] = useState<DeviceState | null>(null);
  /** OB1 D1: the enrollment whose "Test this counter" was finished in this session. */
  const [testedEnrollment, setTestedEnrollment] = useState<string | null>(null);
  const [deviceFailed, setDeviceFailed] = useState(false);
  /** The printer shown in the status bar: Windows' first. Undefined until the list arrives. */
  const [printer, setPrinter] = useState<Printer | null | undefined>(undefined);
  const [page, setPage] = useState<Page>("sell");
  const [personOpen, setPersonOpen] = useState(false);
  const [workCount, setWorkCount] = useState(0);
  const [lockError, setLockError] = useState<string | null>(null);
  const [shift, setShift] = useState<ShiftState | null>(null);
  // Sales' "Return items" opens Returns on that receipt (SH1 #530).
  const [returnInvoice, setReturnInvoice] = useState<{ invoiceNo: string; at: number } | null>(null);
  const [journal, setJournal] = useState<JournalSync | null>(null);
  const [offlineMode, setOfflineMode] = useState<OfflineModeState | null>(null);
  /** This counter's offline journal, for the upload queue and the last offline sale (P4 #50). */
  const [queue, setQueue] = useState<OfflineJournalQueue | null>(null);
  const [dismissedDrain, setDismissedDrain] = useState<string | null>(
    readDismissedDrain,
  );
  /** Who the last handover named to take over, picked first on the lock screen. */
  const [nextUp, setNextUp] = useState<string | null>(null);

  const refreshApi = useCallback(() => {
    window.pos
      .checkApi()
      .then(setApi)
      .catch(() => undefined);
  }, []);

  const loadDevice = useCallback(() => {
    setDeviceFailed(false);
    window.pos
      .getDeviceState()
      .then(setDevice)
      .catch(() => setDeviceFailed(true));
  }, []);

  useEffect(() => {
    window.pos
      .getAppInfo()
      .then(setInfo)
      .catch(() => undefined);
    window.pos
      .getReadiness()
      .then(setReadiness)
      .catch(() => undefined);
    loadDevice();
    window.pos
      .listPrinters()
      .then((list) => setPrinter(list[0] ?? null))
      .catch(() => setPrinter(null));
    refreshApi();
    const apiTimer = window.setInterval(refreshApi, API_POLL_MS);
    return () => window.clearInterval(apiTimer);
  }, [refreshApi, loadDevice]);

  const [commandsSent, setCommandsSent] = useState(0);
  const onCommandSent = useCallback(() => setCommandsSent((n) => n + 1), []);
  const [cashPayoutFocus, setCashPayoutFocus] = useState<string | null>(null);
  // Cash & shift's "View" on a card payment to sort out: This counter opens on it.
  const [cardAttemptFocus, setCardAttemptFocus] = useState<string | null>(null);

  const refreshReadiness = useCallback(() => {
    window.pos
      .getReadiness()
      .then(setReadiness)
      .catch(() => undefined);
  }, []);

  // Enrolling, signing in or preparing a PIN changes what the readiness checks can see, and so
  // does a sale or action left unconfirmed.
  useEffect(() => {
    if (device) refreshReadiness();
  }, [device, refreshReadiness]);

  const session = device?.staffSession ?? null;
  const sessionId = session?.workSessionId;
  const pinReady = Boolean(device?.pin?.prepared);
  const unlocked = Boolean(sessionId) && !device?.locked;

  // A sale handed to Returns belongs to whoever opened it: the next person to sign in or unlock
  // starts Returns empty.
  useEffect(() => {
    if (!unlocked) setReturnInvoice(null);
  }, [unlocked]);
  // N1 #391: the counter's notifications, for whoever is signed in (online, or during an outage).
  const notificationsActive = unlocked || offlineMode?.mode === "offline";
  const notices = useCounterNotifications(notificationsActive);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [webTasks, setWebTasks] = useState<number | null>(null);
  const [saleOpen, setSaleOpen] = useState(false);
  const [bannerHidden, setBannerHidden] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!notificationsActive) setDrawerOpen(false);
  }, [notificationsActive]);
  useEffect(() => {
    if (!drawerOpen || !unlocked) return;
    void invoke(() => window.pos.counterWebTaskCount()).then((result) =>
      setWebTasks(result.ok ? (result.value?.count ?? null) : null),
    );
  }, [drawerOpen, unlocked]);

  // The shift on this till: the counter's own copy, which answers locked or offline, and the
  // server's answer while someone is signed in (it also resends a close a restart interrupted).
  const loadShift = useCallback(() => {
    window.pos
      .getShift()
      .then(setShift)
      .catch(() => undefined);
  }, []);
  const refreshShift = useCallback(() => {
    window.pos
      .refreshShift()
      .then((result) => (result.ok ? setShift(result.value) : loadShift()))
      .catch(() => undefined);
  }, [loadShift]);
  useEffect(() => {
    if (!device) return;
    loadShift();
    const timer = window.setInterval(loadShift, SHIFT_LOCAL_MS);
    return () => window.clearInterval(timer);
  }, [Boolean(device), loadShift]);
  useEffect(() => {
    if (!unlocked) return;
    refreshShift();
    const timer = window.setInterval(refreshShift, SHIFT_SERVER_MS);
    return () => window.clearInterval(timer);
  }, [unlocked, sessionId, refreshShift]);

  // After an outage the counter pauses new sales while it synchronises (P5 #51).
  const loadJournal = useCallback(() => {
    window.pos
      .getJournalSync()
      .then(setJournal)
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!device) return;
    loadJournal();
    const timer = window.setInterval(loadJournal, JOURNAL_SYNC_MS);
    return () => window.clearInterval(timer);
  }, [Boolean(device), loadJournal]);

  // Whether this counter is selling offline, and if it can't, why (P4 #50). A local read.
  const loadOfflineMode = useCallback(() => {
    window.pos
      .getOfflineMode()
      .then(setOfflineMode)
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!device) return;
    loadOfflineMode();
    const timer = window.setInterval(loadOfflineMode, JOURNAL_SYNC_MS);
    return () => window.clearInterval(timer);
  }, [Boolean(device), loadOfflineMode]);

  // The upload queue (P4 #50, slice 4c): a local read, only once this counter has a journal.
  const hasJournal = (journal?.recorded ?? 0) > 0;
  const loadQueue = useCallback(() => {
    window.pos
      .getOfflineJournalQueue()
      .then(setQueue)
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!device || !hasJournal) return;
    loadQueue();
    const timer = window.setInterval(loadQueue, JOURNAL_SYNC_MS);
    return () => window.clearInterval(timer);
  }, [Boolean(device), hasJournal, loadQueue]);

  const dismissDrain = useCallback((drainedAt: string) => {
    setDismissedDrain(drainedAt);
    try {
      window.localStorage.setItem(DISMISSED_DRAIN_KEY, drainedAt);
    } catch {
      // Kept for this run only.
    }
  }, []);

  // Owners and managers approve their own refunds by default (the tenant's self-approval
  // roles); Returns words its button by this, and the server decides.
  const sessionRole = device?.counterStaff.find(
    (person) => person.staffUserId === session?.staffUserId,
  )?.role;
  const mayApproveRefunds =
    sessionRole === "owner" || sessionRole === "manager";
  const shellActive = Boolean(
    device?.enrollment?.status === "active" && session && !device?.locked,
  );
  useShellReadinessPoll(shellActive, refreshReadiness, api?.reachable);

  useEffect(() => {
    if (page === "work" && shouldRedirectFromWorkPage(sessionRole, workCount)) {
      setPage("sell");
    }
  }, [sessionRole, page, workCount]);

  // Each sign-in opens on Sell. Someone whose PIN isn't set or prepared here gets their panel
  // straight away, since they can't lock the counter without it.
  useEffect(() => {
    setPage("sell");
    setPersonOpen(Boolean(sessionId) && !pinReady);
    // Only a new sign-in does this, not every PIN change.
  }, [sessionId]);

  // Locking from the person's panel leaves it closed for the unlock.
  useEffect(() => {
    if (device?.locked) setPersonOpen(false);
  }, [device?.locked]);

  // A refused lock opens the panel with the reason, so nobody walks away thinking it locked.
  const lock = useCallback(() => {
    setLockError(null);
    if (!pinReady) {
      setPersonOpen(true);
      return;
    }
    const refused = (message: string) => {
      setLockError(message);
      setPersonOpen(true);
    };
    window.pos
      .lock()
      .then((result) =>
        result.ok ? setDevice(result.value) : refused(result.error.message),
      )
      .catch(() => refused("The counter did not lock. Please try again."));
  }, [pinReady]);

  const closePerson = useCallback(() => {
    setPersonOpen(false);
    setLockError(null);
  }, []);

  if (!device)
    return (
      <div className={shell.win}>
        <TitleBar
          state={null}
          api={api}
          journal={journal}
          mode={offlineMode}
          queue={queue}
        />
        {deviceFailed && (
          <section className={full.screen} aria-label="Not started">
            <div className={full.wrap}>
              <div role="alert" className={cx(ui.panel, shell.blockCard)}>
                <span className={cx(ui.kind, shell.blockIcon)}>
                  <Icon name="alert-triangle" />
                </span>
                <h2>This counter couldn&apos;t start</h2>
                <p>
                  It could not read its own settings on this computer. Try
                  again. If it keeps happening, restart the app or call support
                  {info ? ` and give them version ${info.appVersion}` : ""}.
                </p>
                <button
                  type="button"
                  className={cx(ui.btn, ui.outline, ui.lg)}
                  onClick={loadDevice}
                >
                  <Icon name="refresh" />
                  Try again
                </button>
              </div>
            </div>
          </section>
        )}
      </div>
    );

  const active = device.enrollment?.status === "active";
  // Selling needs the signed-in person's own open shift on this till.
  const current = shift?.current ?? null;
  const sellGated =
    Boolean(shift) &&
    !(
      current?.status === "open" && current.staffUserId === session?.staffUserId
    );
  // The server can be reached but this counter is still synchronising an outage's sales.
  const syncPaused = Boolean(journal?.pause) && Boolean(api?.reachable);
  // What the counter says about its offline sales once it is back online (P4 #50, slice 4c).
  const lastSale = lastOfflineSale(queue);
  const notice = reconnectNotice(journal, queue);
  const showNotice =
    notice !== null &&
    !(notice.dismissible && journal?.lastDrainAt === dismissedDrain);
  const banner =
    showNotice && notice && !syncPaused ? (
      <ReconnectBanner
        notice={notice}
        lastSale={noticeSale(queue)}
        printer={printer}
        onDismiss={() =>
          journal?.lastDrainAt && dismissDrain(journal.lastDrainAt)
        }
      />
    ) : null;
  // #212 note 1: the offline screen goes once the connection is back, so the sale saved just
  // before it stays reprintable here until the outage's sales are all on the server.
  const draining = offlineMode?.mode === "draining" || Boolean(journal?.pause);
  const lastSaleWhileSignedOut =
    draining && lastSale && (!session || device.locked) ? (
      <LastOfflineSale entry={lastSale} printer={printer} floating />
    ) : null;
  const signIn = (
    <SignInScreen
      key={sessionId ?? "signed-out"}
      state={device}
      onState={setDevice}
      api={api}
      printer={printer}
      shift={shift?.current ?? null}
      suggested={nextUp}
    />
  );
  const criticalNotice = bannerNotice(notices.view, { saleOpen, hidden: bannerHidden });
  let body;
  const testing =
    active &&
    !session &&
    testedEnrollment !== device.enrollment?.enrollmentId &&
    counterTestPending(device.enrollment?.enrollmentId);
  if (!active)
    body = (
      <SetupScreen
        state={device}
        onState={setDevice}
        api={api}
        info={info}
        readiness={readiness}
      />
    );
  else if (testing)
    // OB1 D1: a counter enrolled here runs its first checks before staff sign in.
    body = (
      <CounterTestScreen
        state={device}
        api={api}
        readiness={readiness}
        onDone={() =>
          setTestedEnrollment(device.enrollment?.enrollmentId ?? null)
        }
      />
    );
  else if (offlineMode?.mode === "offline")
    // The nominated counter selling offline: its own PIN sign-in, shift and Sell (P4 #50).
    body = (
      <OfflineCounter
        device={device}
        mode={offlineMode}
        journal={journal}
        shift={shift}
        onShift={loadShift}
        printer={printer}
      />
    );
  else if (!session)
    body = (
      <>
        {signIn}
        {lastSaleWhileSignedOut}
      </>
    );
  else
    body = (
      <>
        {device.locked && signIn}
        {lastSaleWhileSignedOut}
        {/* Locking hides the frame rather than closing it, so the sale on screen is still there
            after the unlock. Its keys go quiet with it. */}
        <KeyScope active={!device.locked}>
          <div className={shell.work} hidden={device.locked}>
            <div className={shell.frame}>
              <Rail
                page={page}
                onPage={setPage}
                workCount={workCount}
                showWork={showCounterWorkRail(sessionRole, workCount, page)}
                session={session}
                personOpen={personOpen}
                onPerson={() =>
                  personOpen ? closePerson() : setPersonOpen(true)
                }
                onLock={lock}
              />
              {/* Pages stay mounted while hidden, so moving between them never loses a sale in progress. */}
              <main className={shell.content}>
                {/* Each page's keys work only while it is the one shown. Sell's go quiet while
                    there's no open shift to sell on. */}
                <KeyScope active={page === "sell" && !sellGated && !syncPaused}>
                  <div className={shell.page} hidden={page !== "sell"}>
                    {banner}
                    {criticalNotice ? (
                      <CriticalBanner
                        notice={criticalNotice}
                        onView={() => {
                          setBannerHidden((hidden) => new Set(hidden).add(criticalNotice.id));
                          openNotice(criticalNotice);
                        }}
                        onDismiss={() => {
                          setBannerHidden((hidden) => new Set(hidden).add(criticalNotice.id));
                          void notices.act([criticalNotice.id], "archive");
                        }}
                      />
                    ) : null}
                    <Sell
                      onSaleOpenChange={setSaleOpen}
                      key={sessionId}
                      onActivity={refreshReadiness}
                      onCommandSent={onCommandSent}
                      online={api?.reachable !== false}
                      shift={shift?.current ?? null}
                      onCloseShift={() => setPage("cash")}
                      onStartReturn={() => setPage("returns")}
                      syncPause={syncPaused ? journal : null}
                      syncNotice={showNotice ? notice : null}
                      syncExtra={
                        lastSale ? (
                          <LastOfflineSale entry={lastSale} printer={printer} />
                        ) : null
                      }
                    />
                  </div>
                </KeyScope>
                <KeyScope active={page === "sales"}>
                  <KeyBinding keys="Escape" onKey={() => setPage("sell")} />
                  <div className={shell.page} hidden={page !== "sales"}>
                    <Sales
                      key={`sales-${sessionId}`}
                      active={page === "sales" && !device.locked}
                      hasShift={shift?.current?.status === "open"}
                      onReturn={(invoiceNo) => {
                        setReturnInvoice({ invoiceNo, at: Date.now() });
                        setPage("returns");
                      }}
                    />
                  </div>
                </KeyScope>
                <KeyScope active={page === "returns"}>
                  <KeyBinding keys="Escape" onKey={() => setPage("sell")} />
                  <div className={shell.page} hidden={page !== "returns"}>
                    <Returns
                      key={`returns-${sessionId}`}
                      active={page === "returns" && !device.locked}
                      mayApprove={mayApproveRefunds}
                      poll={!device.locked}
                      onActivity={refreshReadiness}
                      openInvoice={returnInvoice}
                      onOpenSales={() => setPage("sales")}
                    />
                  </div>
                </KeyScope>
                <KeyScope active={page === "work"}>
                  <KeyBinding keys="Escape" onKey={() => setPage("sell")} />
                  <div className={shell.page} hidden={page !== "work"}>
                    <CounterWork
                      key={`work-${sessionId}`}
                      onActivity={refreshReadiness}
                      onCount={setWorkCount}
                      reloadKey={commandsSent}
                      poll={!device.locked}
                      online={api?.reachable !== false}
                      you={session.staffName}
                      counterLabel={device.enrollment?.counterLabel ?? null}
                      printer={printer}
                      onOpenSupplierPayout={(id) => {
                        setCashPayoutFocus(id);
                        setPage("cash");
                      }}
                    />
                  </div>
                </KeyScope>
                <KeyScope active={page === "stock"}>
                  <KeyBinding keys="Escape" onKey={() => setPage("sell")} />
                  <div className={shell.page} hidden={page !== "stock"}>
                    <Stock
                      key={`stock-${sessionId}`}
                      branchName={device.enrollment?.branchName ?? ""}
                      active={page === "stock" && !device.locked}
                      online={api?.reachable !== false}
                      onCommandSent={onCommandSent}
                    />
                  </div>
                </KeyScope>
                <KeyScope active={page === "cash"}>
                  <KeyBinding keys="Escape" onKey={() => setPage("sell")} />
                  <div className={shell.page} hidden={page !== "cash"}>
                    <CashShiftPage
                      device={device}
                      shift={shift}
                      onShift={setShift}
                      printer={printer}
                      active={page === "cash"}
                      online={api?.reachable !== false}
                      focusPayoutId={cashPayoutFocus}
                      onFocusPayoutConsumed={() => setCashPayoutFocus(null)}
                      onOpenCardPayments={(attemptId) => {
                        setCardAttemptFocus(attemptId);
                        setPage("counter");
                      }}
                      onHandover={(next) => {
                        // The outgoing person is done: the counter locks for whoever comes next.
                        setNextUp(next);
                        lock();
                      }}
                    />
                  </div>
                </KeyScope>
                {page === "sell" && shift && sellGated && !syncPaused && (
                  <ShiftGate
                    device={device}
                    shift={shift}
                    onOpen={() => setPage("cash")}
                  />
                )}
                <KeyScope active={page === "counter"}>
                  <KeyBinding keys="Escape" onKey={() => setPage("sell")} />
                  <div className={shell.page} hidden={page !== "counter"}>
                    <ThisCounterPage
                      state={device}
                      info={info}
                      readiness={readiness}
                      onCheck={refreshReadiness}
                      active={page === "counter"}
                      focusCardAttemptId={cardAttemptFocus}
                      onFocusCardAttemptConsumed={() => setCardAttemptFocus(null)}
                    />
                  </div>
                </KeyScope>
                {api && !api.reachable && page !== "counter" && (
                  <ServerBlock
                    onRetry={refreshApi}
                    reason={serverBlockReason(offlineMode)}
                  />
                )}
              </main>
            </div>
            <StatusBar
              state={device}
              api={api}
              journal={journal}
              offlineBackup={readiness?.offlineBackup ?? null}
              printer={printer}
              info={info}
              shift={shift?.current ?? null}
            />
          </div>
        </KeyScope>
        {personOpen && !device.locked && (
          <PersonPanel
            state={device}
            onState={setDevice}
            onClose={closePerson}
            notice={lockError}
          />
        )}
      </>
    );

  const openNotice = (item: { id: string; target: keyof typeof TARGET_PAGE; readAt: string | null }) => {
    if (!item.readAt) void notices.act([item.id], "read");
    setDrawerOpen(false);
    if (unlocked) setPage(TARGET_PAGE[item.target]);
  };

  return (
    <div className={shell.win}>
      <TitleBar
        state={device}
        api={api}
        journal={journal}
        mode={offlineMode}
        queue={queue}
        bell={
          notices.view ? (
            <NotificationBell
              unread={notices.view.unread}
              open={drawerOpen}
              onClick={() => setDrawerOpen((value) => !value)}
            />
          ) : null
        }
      />
      {body}
      {notices.view ? (
        // N1 review S9: F2 opens and closes the notifications from anywhere on the counter.
        <KeyBinding
          keys="F2"
          onKey={() => {
            setDrawerOpen((value) => !value);
            return true;
          }}
        />
      ) : null}
      {drawerOpen && notices.view ? (
        <NotificationDrawer
          view={notices.view}
          error={notices.error}
          webTasks={notices.view.offline ? null : webTasks}
          onClose={() => setDrawerOpen(false)}
          onOpen={openNotice}
          onAct={notices.act}
        />
      ) : null}
    </div>
  );
}
