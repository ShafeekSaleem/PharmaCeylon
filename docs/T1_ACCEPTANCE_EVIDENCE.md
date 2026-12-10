# T1 #275 acceptance evidence

Where the proof for each open box on [T1 #275](https://github.com/ShafeekSaleem/PharmaCeylon/issues/275) lives.
A box is ticked on the issue only when its row here says **Proven** and a CI run of the named
tests is linked from the issue. Everything else says what is still missing and who it waits on.

| Mark | Meaning |
| --- | --- |
| **Proven** | Automated tests below prove the whole box. Ticked on #275 with a CI link. |
| **Partly** | The logic is proven by tests; the part named after "Still needs" is not. Not ticked. |
| **Windows** | Needs the packaged Windows build on a real counter computer. |
| **Pilot** | Needs the branch pilot, real hardware, or a production server. |
| **Owner** | Needs Shafeek's eye or decision, not a test. |
| **Next** | Automatable in the cloud; the test is still to be written in the T1 thread. |

Test paths are short: `int/` is `apps/api/test/integration/`, `acc/` is `int/acceptance/`, `desk/`
is `apps/pos-desktop/src/`. Baseline on 9 Dec 2026 at `05cf1b9e` (develop): API integration 973
tests in 80 files and desktop 1,280 tests in 92 files, all passing locally and in
[CI run 48248383590](https://github.com/ShafeekSaleem/PharmaCeylon/actions/runs/48248383590).
`T1:` marks tests added by this epic.

Browser journeys run in CI after the dashboard checks: `scripts/t1/web-journeys.mjs` drives the
built web app and API on the demo data (`prisma:seed` + `seed:counters`) in Chromium, and
`apps/pos-desktop/scripts/keyboard-sale.mjs` drives the desktop Sell page in its screenshot build.
Screenshots land in the `t1-journeys-<sha>` CI artifact. Locally:
`T1_BROWSER_TEST_ACK=ephemeral-database DATABASE_URL=<disposable db> node scripts/t1/web-journeys.mjs`
after building api and web (`T1_ONLY=W2,W6` picks journeys).

## Backend, permissions and offline authorization

### P1 #47

1. **Shared task/capability contracts: no tenant/branch leakage or owner/custom-role shortcuts.** **Proven.**
   `int/daily-work-branches` (foreign branch ids ignored, one-branch managers refused),
   `int/daily-work-custom-role` (Team never widens access), `int/counter-work` and
   `int/counter-work-detail` (404 to another tenant, scoped per branch), `int/dashboard`
   ("gates sources by effective permissions, including custom roles"), `int/terminal-execution`
   ("identity and device rejection, including owners"), `int/pharmacist-registration` ("a custom
   role holding every permission key is still not qualified"), `int/terminal-verification`
   ("rechecks membership, token version and branch roles rather than cached owner claims").
   Static review: `docs/TENANT_ACCESS_PATH_AUDIT.md`, `docs/W11_SOURCE_AUDIT.md`.
2. **Task-to-domain action rechecks on web, desktop and mobile; no approval by task status mutation.** **Proven.**
   `acc/t1-daily-work-never-approves` (T1: assignment, priority, escalation and snooze never
   approve or move the document; assigning an approval to its requester is refused and they still
   cannot approve). The recheck is in the API action itself, which every client calls:
   `int/management-approvals` ("rechecks approver rights, membership and current self-approval
   rules"), `int/held-approvals`, `int/workflows` ("rechecks the approver"). Desktop:
   `desk/shared/counter-work-task.spec` (stale server evidence holds the row). Mobile is web on a
   phone in v1 (no native app), so it shares the web path.

### P3 #49

1. **Refresh cadence/storage growth under load and in the pilot; signing-key provisioning; live Windows acceptance.** **Partly.**
   Proven: `int/offline-authority` (renewal versions, lost-response replay, concurrent renewals),
   `acc/p3-offline-authority` (no reservations, coherent snapshots under concurrent sales).
   Still needs: growth measured in the pilot (**Pilot**), and the key set from the P7 release
   variables on a packaged counter (**Windows**).

## Desktop counter: enrolment, shell, offline checkout and reconciliation

### P2 #48

1. **Cross-branch/unsupported-device handoffs; cached tasks vs live actionable evidence.** **Proven.**
   `int/counter-work` (each kind only to someone who may execute it here; says what changed after
   approval and when it was withdrawn), `int/terminal-execution` (another branch or enrollment
   refused), `desk/main/terminal/counter-work.spec` and `desk/shared/counter-work-task.spec`
   (stale evidence holds the row even if the approval still reads as matching).
2. **Two enrolled terminals at one branch trade online with separate tills/staff; wrong-branch staff/devices and revoked devices fail.** **Proven.**
   `int/till-shifts` T1 block "two counters trading at one branch" (concurrent sales land on their
   own till, shift and seller, each drawer counts only its own; staff from another branch refused;
   a counter cannot be used for another branch; a revoked counter sells nothing and nobody can
   sign in on it), plus `int/terminal-verification` and `int/terminal-enrollment` (revoked devices).
3. **Last available unit sells once; held-cart recall/claim is atomic; offline designation does not reduce normal stock.** **Proven.**
   `int/stock` ("never sells more than is on the shelf when tills race for the last units"),
   `int/till-shifts` T1 "sell the last unit once when both counters try for it",
   `acc/t1-held-cart-recall` (T1: four counters recall one cart at once, exactly one gets it;
   another branch cannot recall, read or discard it), `acc/p3-offline-authority` ("online can
   still sell every available unit").
4. **Remote owner/delegated-manager authorization; local activation on the exact target; stale/revoked/concurrent cases.** **Proven.**
   `int/offline-assignment` (owner and delegated manager, undelegated manager refused, version
   binding, revoked target, live sign-in), `int/offline-activation` (exact target, D11 clearance,
   concurrent activations give one nomination), `int/held-evidence` D11 block.
5. **Prepared staff/credential versions survive restart without exposing PINs/keys; unprepared staff cannot claim offline access.** **Partly.**
   Proven: `desk/main/terminal/terminal-service.spec` ("locks the local PIN after five wrong
   attempts, across restarts"), `desk/main/terminal/offline-journal-writer.spec` (refuses staff not
   on the grant or with a changed PIN version), `desk/main/backup/store-backup.spec` (no PIN
   verifier in backups), `desk/main/logging/redact.spec`,
   `desk/main/terminal/offline-sale.spec` ("keeps prepared staff and their PIN versions across a
   restart, and lets no PIN or verifier out": the store is reopened, both people keep PIN version 1
   and the right PIN, and no salt, verifier or PIN appears in staff state, the journal, the
   installed grant or the receipt). Still needs: a check of the packaged renderer and log files on
   Windows (**Windows**).
6. **Windows enrollment/logout/lock/switch/restart/printing smoke and P1 proof integration.** **Windows.**
   The CI Windows job (`npm run smoke -w pos-desktop -- --packaged`) starts the packaged app only.

### P2b #103

1. **Unsupported/remote/offline task handoffs and branch/device switching without bypassing attendance.** **Proven.**
   `int/terminal-verification` ("rejects unknown/remote attendance evidence including for an
   owner"), `desk/main/attendance/remote-tools.spec`, `desk/main/terminal/terminal-service.spec`
   ("refuses to activate from a remote session"), `int/counter-work`.
2. **Opens on Sell after sign-in; every v1 page reachable from the rail; unusable pages hidden; unenrolled device opens on setup.** **Proven.**
   `apps/pos-desktop/scripts/shell-journey.mjs` (CI step "T1 desktop shell and keyboard-only sale"),
   on the real `App` over the screenshot fixture (`?app=online|custom|unenrolled`): opens on Sell,
   each of the six rail pages becomes the current page, a custom role without counter work has no
   Counter work item, and an unenrolled computer shows "Set up this counter" with no rail. The rule
   for Counter work is unit-tested in `desk/renderer/src/counter-work-nav.spec`.
3. **Each page matches its mockup in light and dark at 1366 × 768 and 1024 × 640.** **Owner** (side-by-side screenshots to be sent).
4. **Keyboard-only full sale: scan, customer, prescription with PIN, discount, cash plus card, receipt.** **Proven.**
   `apps/pos-desktop/scripts/keyboard-sale.mjs` (CI step "T1 keyboard-only desktop sale"): the
   real Sell page, keys only, at 1366 × 768 and 1024 × 640 in light and dark: F7 customer, two
   scans, a controlled line linked to RX-0042 with the pharmacist's PIN, F9 discount over the limit
   with the manager's PIN, card plus cash split, F12, print receipt. It checks the exact checkout
   payload and the print call. The pieces also have unit tests in `desk/renderer/src/Sell.spec`
   and `desk/renderer/src/keymap.spec`.
5. **Nothing P2 does gets worse; the desktop suite passes.** **Proven.** 1,280/1,280 desktop tests pass (see baseline).
6. **Locking from any page returns to full-screen sign-in; switching person keeps P2's draft rules.** **Proven.**
   `apps/pos-desktop/scripts/shell-journey.mjs`: Lock from each of the six pages shows the
   full-screen "Locked" sign-in with the work hidden, and unlocking returns to the same page. A
   wrong PIN stays locked. The same person unlocking gets their sale back; another person signing
   in at the lock screen starts on Sell with their own sale (Sell is keyed to the work session) and
   meets the shift handover rule.
7. **Shifts: one per till; no sale without one; expected cash; variance kept; manager closes absent cashier's shift; restart during close loses nothing.** **Proven.**
   `int/till-shifts` (every rule by name), `desk/renderer/src/CashShift.spec` ("a restart during a
   close loses nothing"), `desk/main/shifts/shift-service.spec`.
8. **Discount over the limit needs a manager's PIN; same for refunds; both refused offline.** **Proven.**
   `int/approver-cosign` (both people recorded, wrong PIN refused, live limit),
   `desk/main/checkout/checkout-service.spec` and `desk/renderer/src/Returns.spec` (co-sign flows),
   `desk/renderer/src/Sell.spec` ("is off while the counter is offline"),
   `desk/main/terminal/offline-journal-writer.spec` ("rejects discount lines").
9. **Pages checked in the packaged Windows build.** **Windows.**

### P4 #50

1. **Restart/outage/reconnect never duplicates or prematurely completes counter/recovery tasks.** **Proven.**
   `acc/a1-replay-safety`, `acc/a10-real-counter-journal`, `acc/a11-real-counter-recovery`
   ("reconnect drain: a failed upload keeps the outage…"), `desk/main/terminal/offline-mode.spec`.
2. **Power loss, disk full and printer failure give one whole sale or none; reprint posts nothing.** **Partly.**
   Proven: `desk/main/terminal/offline-sale.spec` ("saves the whole sale or none of it when the
   disk fills up", "every later print is a reprint, even after a restart"),
   `desk/main/checkout/checkout-offline-journal.integration.spec` (rollback on journal failure).
   Still needs: a real power cut and printer fault on Windows (**Windows**).
3. **Full outage: only the designated device sells; nominated-only partition lets other counters continue.** **Partly.**
   Proven: `desk/main/terminal/offline-mode.spec` ("stops a counter without offline authority"),
   `acc/a2-partial-partition`. Still needs: a real network cut at the pilot branch (**Pilot**).
4. **Snapshot exactly 15 minutes old accepted, older refused; same outage continues; 24-hour expiry stops sales.** **Proven.**
   `desk/main/terminal/offline-mode.spec` ("accepts saved stock exactly 15 minutes old…", "keeps
   selling offline in the same outage past 15 minutes", "stops selling offline at the grant's
   expiry"), `desk/main/terminal/offline-journal-writer.spec` ("accepts outage at exactly
   maxSnapshotAgeAtOutageMs").
5. **Prepared staff sign in and hand over offline without API calls; closed shifts reject sales.** **Proven.**
   `desk/main/terminal/offline-counter.spec` (offline staff and shifts block),
   `acc/a10-real-counter-journal` ("staff switch and shift handover on a real journal").
6. **Cash plus approved card balances exactly; wallet/credit, discounts, controlled items, refunds and stock blocked.** **Proven.**
   `desk/main/terminal/offline-sale.spec` (split tender, blocked items),
   `desk/main/terminal/offline-journal-writer.spec` (discount lines), `int/offline-journal`
   ("validates each sale against the signed snapshot").
7. **After-hours queue only with a prepared manager's acknowledgement; mandatory closures; shift rules.** **Proven.**
   `desk/main/terminal/offline-counter.spec` ("offline shifts after selling hours", "a manager's
   after-hours acknowledgement"), `int/held-evidence`, `int/hours-evidence`.
8. **Unprepared staff, wrong credentials/devices/branches, revoked permission and untrusted clock fail safely; restart keeps evidence.** **Proven.**
   `desk/main/terminal/offline-journal-writer.spec`, `desk/main/terminal/trusted-clock.spec`,
   `desk/main/terminal/offline-mode.spec`, `int/offline-journal` ("refuses the whole upload when
   anything is not signed by the enrollment").
9. **No extra cap for large sales; safe integer maths; P5 reconnect pause.** **Proven.**
   The reconnect pause: `acc/a11-real-counter-recovery`. Large sales:
   `desk/main/terminal/offline-sale.spec` "a very large sale" (10,000 units totalling over 2^32
   minor units sell exactly with no cap, then the rest of the batch; a sale whose total would pass
   `Number.MAX_SAFE_INTEGER` is refused as `AMOUNT_TOO_LARGE` at quote and commit, before anything
   is paid, and writes nothing).
10. **Remote management online only; offline approvals/refunds/stock blocked; D8 exceptions explicit.** **Proven.**
    `int/terminal-execution` ("remote callers, stale commands and stale authority"),
    `acc/a9-remote-vs-local`, `desk/renderer/src/OfflineCounter.spec` ("says what waits for the
    connection on every other page").
11. **Restart, OS reboot, power cut, downtime, suspend and rollback tested separately; protected power-loss recovery.** **Partly.**
    Proven in code: `desk/main/terminal/trusted-clock.spec` (no trusted time after a Windows
    restart), `desk/main/terminal/offline-mode.spec` (restart in the same session resumes; a
    Windows restart stops), `desk/main/backup/store-restore.spec`. Still needs: the real reboot,
    power cut and suspend on Windows (**Windows**), and the owner's launch call (**Owner**).

### P5 #51

1. **Task/notification convergence after sync, settlement, replacement and lost responses.** **Proven.**
   `int/counter-journal-status`, `int/sales-phase-d` (W11 daily work sales recovery),
   `int/notifications-daily-work`, `int/offline-journal-reviews`.
2. **Sync pause/resume verifies resume evidence; incomplete drain cannot reopen checkout; other counters continue.** **Proven.**
   `acc/a11-real-counter-recovery`, `desk/main/terminal/offline-authority-journal.integration.spec`
   ("finishes an outage's drain by installing a fresh pair…"), `desk/main/checkout/checkout-service.spec`
   ("pauses new sales while the counter drains").
3. **Grant expiry/revocation/lost device never erases a journal; replays safe; review path.** **Proven.**
   `acc/a5-authority-loss` (all four cases), `int/offline-replay-retention`.
4. **Replacement online use not held back; offline replacement refused until cutoff and review; no overlap.** **Proven.**
   `int/offline-activation`, `int/offline-journal-recovery` (missing-journal sign-off),
   `int/held-evidence` D11 block.
5. **Restart/backup restoration keeps boundaries; cannot resurrect grants or double-deduct.** **Proven.**
   `int/offline-counter-restore`, `int/offline-journal-recovery`, `desk/main/backup/store-restore.spec`.
6. **Review allows remote manager authorization, refuses remote physical posting; material changes invalidate approval; idempotent local resolution.** **Proven.**
   `acc/a9-remote-vs-local`, `int/offline-stock-cases`.

## Remote management and operations

### P6 #52

1. **Shared task → exact approved document → one local physical effect, with retry and stale evidence.** **Proven.**
   `int/receiving-returns`, `int/transfers` (signed counter execution), `int/terminal-execution`,
   `int/held-approvals`, `int/refund-requests` (execution at the counter).
2. **Every physical desktop workflow end to end against the live API and the packaged client.** **Partly.**
   Proven against the real API services: the files above. Still needs: the packaged client
   against a running server (**Windows**).
3. **Positive/negative remote management tests; material edits need fresh approval; separate audit.** **Proven.**
   `int/management-approvals`, `int/browser-counter-cutover`, `int/stock-adjustments` (W5 block),
   `int/supplier-cash-payout`, `int/payment-evidence`, `acc/a9-remote-vs-local`.
4. **Staff work only in the enrolled branch; a source terminal cannot act as the destination.** **Proven.**
   `int/transfers` ("a source counter cannot receive for the destination"), `int/terminal-verification`.
5. **Online counters share full availability; snapshot-era conflicts show sale/pending/case state.** **Proven.**
   `acc/p3-offline-authority`, `acc/a2-partial-partition`, `int/offline-stock-cases` ("Inventory
   shows offline sales pending posting apart from posted stock").
6. **Offline returns/refunds/stock/clinical attempts clearly blocked.** **Proven.**
   `desk/renderer/src/OfflineCounter.spec`, `int/offline-journal` (snapshot validation),
   `desk/main/terminal/offline-sale.spec` (blocked items).
7. **Only owner/delegated managers authorize; exact-target activation with live checks and audit of both.** **Proven.** Same evidence as P2 box 4.
8. **Review cases and unsynced totals show status/freshness; cases pause only affected batches; no double stock.** **Proven.**
   `int/offline-stock-cases`, `int/offline-stock-case-transfers`, `int/offline-reports`,
   `desk/main/terminal/unsynced-offline-sales.spec`.
9. **Core workflows integrate with P1/P2; final reconciliation acceptance with P3/P5.** **Proven.** `acc/` (A1–A11, P3) as a whole.

### W5 #67

1. **Pending status, review destination and next action per module against W11's coverage matrix.** **Proven.**
   `int/daily-work-source-audit`, `docs/COUNTER_WORK_COVERAGE.md`, `docs/W11_SOURCE_AUDIT.md`.
2. **Approve on web → branch-specific counter handoff for each workflow; no per-domain approval inbox.** **Proven.**
   `int/counter-work`, `int/daily-work-supplier-payout`, `int/refund-requests` (W4 through shared Daily work).
3. **At a live branch every operations page only plans, approves and shows status.** **Proven.**
   API: `int/browser-counter-cutover`, `int/stock-adjustments` (W5), `int/import-stock`. Browser:
   `scripts/t1/web-journeys.mjs`, two "W5" journeys, each at live Main and at Negombo (not live):
   a transfer and a write-off approved on the web show no Ship or Post at Main, only the counter
   handoff; an issued order shows Prepare delivery and "Receive goods at the counter" but no Receive
   goods; a supplier return approved on the web shows "Send the goods back and complete the return"
   at the counter and no Dispatch & complete; a new stocktake shows "Open the count" at the counter
   and no Start counting; a product list with opening stock is staged ("25 units staged — post
   opening stock at the counter"), with nothing on hand until the counter posts it. At Negombo the
   same records show Ship, Post write-off, Receive goods, Dispatch & complete and Start counting,
   and the import posts the 25 units, which shows the checks look for the right thing.
4. **Each handoff ships with its split and desktop screen.** **Proven** by `docs/COUNTER_WORK_COVERAGE.md` (each kind lists its desktop pane and tests).
5. **Held write-offs at a live branch: no Post on the web; posts once at the counter; a corrected one cannot post on its old approval.** **Proven.**
   Browser: `scripts/t1/web-journeys.mjs` "W5" (a write-off approved on the web at live Main shows "Post the write-off in
   PharmaCeylon POS" and no Post write-off button). API: `int/held-approvals` ("correcting a held
   write-off on the web"), `int/terminal-execution` (held write-off posts once).

## Web back office

### W3 #65

1. **Assignment and priority changes cannot bypass self-approval, clinical or physical-execution rules.** **Proven.**
   `acc/t1-daily-work-never-approves`, `int/daily-work-assignment`.
2. **Owner sees on the web who can work at which counter with what offline capability, and revokes it.** **Proven.**
   `scripts/t1/web-journeys.mjs` "W6" (the offline counter's staff list, authorizing and reporting a computer lost from
   Settings → Counters), with `int/offline-counter-card`, `int/terminal-enrollment`.
3. **No screen sets a PIN on the web.** **Proven** (owner decision, 9 Dec: keep the dialog
   until the web POS is deleted, then tick this box). The legacy web POS's "Set till PIN" dialog
   (`pos-set-pin-modal.tsx`) was deleted with the web till under P7 #53 (10 Dec 2026); no web
   screen calls `POST /sales/pos/me/pos-pin` any more. The API still refuses it at a live branch
   outside a fallback (`PIN_SET_AT_COUNTER`, `pharmacist-approval.service.spec`).
4. **New permission keys added and built-in defaults reviewed.** **Owner** (review at final acceptance).
5. **Role defaults/matrix kept up to date.** **Owner** (review at final acceptance).

### W6 #68

1. **Owner enrolls, nominates, monitors and replaces every counter from the web.** **Proven.**
   `scripts/t1/web-journeys.mjs` "W6: Settings → Counters": every counter shows last heard from, app version and open shift,
   the quiet warning shows, a new counter gets its one-time code, Counter 2 is authorized as the
   offline counter (nothing nominated until it activates), Counter 3 is reported lost (audited),
   and the branch picker offers every branch.
2. **Authorization alone never nominates or issues a grant.** **Proven.** `int/offline-assignment`, `int/offline-activation`.
3. **Migration applied on live Postgres; browser walk-through of Settings → Counters.** **Partly.**
   Proven: every migration applies to an empty Postgres in CI and in `int/terminal-check-in`;
   the browser walk-through is `scripts/t1/web-journeys.mjs` "W6". Still needs: the migration on the live production
   database (**Pilot**, no production host yet).
4. **Packaged build checks in every minute online and stops offline and after sign-out.** **Windows.**
5. **Authorize, activate at the counter, web clears the wait; replacement waits for D11.** **Partly.**
   Proven in the API: `int/offline-assignment`, `int/offline-activation`, `int/offline-counter-card`.
   Still needs: the real counter (**Windows**).
6. **Report a nominated counter lost.** **Partly.** Proven in the API (`int/terminal-lost-device`) and the browser dialog (`scripts/t1/web-journeys.mjs` "W6"). Still needs: the real counter stopping (**Windows**).
7. **Real signed installer on Settings → Counters.** **Pilot** (needs the P7 release and production host).
8. **Packaged check-in carries its health report.** **Windows.**

### W8 #70

1. **Onboarding and Daily work agree for a fresh tenant.** **Proven.**
   `scripts/t1/web-journeys.mjs` "W8": a new owner registers, verifies the emailed code, creates the workspace through the
   four onboarding steps, and the dashboard's Daily work lists exactly the setup steps Get started
   shows as open (as web work, not decisions). API: `int/w8-daily-work-setup`.
2. **Fresh tenant completes get-started and rings its first sale on an enrolled desktop.** **Pilot.**

### W9 #71

1. **Manager's dashboard surfaces every counter problem and every job waiting at a counter.** **Proven.**
   `scripts/t1/web-journeys.mjs` "W9": the manager's dashboard lists every counter with its state (the quiet one "Not heard
   from"), the offline sales waiting on a stock case, and an "At the counter" tab whose count matches
   the API and lists the jobs. API: `int/dashboard` "counter-attention query",
   `int/counter-journal-status`, `int/offline-authority` W9 block.

### W10 #72

1. **Reporting uses domain evidence including offline acceptance/settlement.** **Proven.**
   `int/sales-reports-dimensions` (offline sale on its counter business day), `int/offline-reports`,
   `int/sales-history-attribution` (mutually exclusive sync states), `int/money-control-reports`.
2. **A shift's cash, a day's sales and a batch's stock reconcile from the web, offline periods labelled.** **Proven.**
   Browser: `scripts/t1/web-journeys.mjs` "W10": a closed shift's drawer adds up line by line to Expected and Counted −
   Expected = Difference; offline shifts and the Offline selling report are labelled; Sales by
   Channel rows (web, counter online, counter offline) add up to the report's total and count and
   show each amount; a batch on the batch list shows what its ledger sums to. API:
   `int/shift-cash-report`, `int/sales-reports-dimensions`, `int/stock`.

### W11 #145

1. **Cross-module/cross-app matrix, accessibility, concurrency and pilot evidence.** **Partly.** Matrix: `docs/COUNTER_WORK_COVERAGE.md`; concurrency: `int/daily-work-assignment`. Still needs: pilot (**Pilot**).
2. **One source projection drives dashboard, module statuses and notifications.** **Proven.** `int/notifications-daily-work`, `int/daily-work-source-audit`, `int/refund-requests` (W4).
3. **Owners/managers see next priority and urgency across only their branches.** **Proven.** `int/daily-work-branches`, `int/daily-work-escalation`.
4. **Filters/search/counts/paging reveal nothing unauthorized; assignments grant no authority.** **Proven.** `int/daily-work-branches`, `int/daily-work-custom-role`, `int/refund-requests` ("treats search characters literally"), `acc/t1-daily-work-never-approves`.
5. **Approval and execution stay distinct with current evidence and attendance.** **Proven.** `int/management-approvals`, `int/terminal-execution`, `acc/a9-remote-vs-local`.
6. **Supported/unsupported/offline behaviour explicit on every surface; no offline approvals.** **Partly.** Web and desktop proven (`int/counter-work`, `desk/renderer/src/OfflineCounter.spec`); native mobile does not exist in v1 (**Owner**: confirm it is out of scope).
7. **Coverage matrix proves each shipped source/surface.** **Proven.** `docs/COUNTER_WORK_COVERAGE.md` with W11 contract fixtures (`desk/main/terminal/counter-work.spec` "reads the shared wire samples").

### W2 #64

1. **No web page links to checkout at a live branch outside a fallback.** **Proven.** `scripts/t1/web-journeys.mjs` "W2: no page links
   to web checkout" (every page, owner and cashier; `/pos` shows the moved notice).
2. **A fallback restores web checkout for that branch only, ends on time, is audited and visible in reports.** **Proven**
   before the web till was removed (the journey's earlier version sold on the web till and found the sale marked Fallback in Sales). Since P7 #53
   (10 Dec 2026) there is no web checkout to restore: `scripts/t1/web-journeys.mjs` "W2: a fallback shows at that branch
   only" starts it from Settings → Desktop POS and checks the banner at Main only, `/pos` still showing the moved
   notice, the fallback ending on its own and `branch.pos_fallback_started` audited. Older fallback sales keep their
   Fallback label in Sales. API: `int/pos-rollout`, `int/till-shifts`, `int/sales-history-attribution`.
3. **Nothing a manager needs from the old POS page is lost before it is hidden.** **Owner.**

## UI redesign — UI1 #205

1. **Every page matches its mockup in light and dark.** **Owner.**
2. **No horizontal scroll at 1366 × 768 and 1024 × 640; web usable at 390 px.** **Proven.**
   Web: `scripts/t1/web-journeys.mjs` "UI1" loads all 47 signed-in pages at 1366 × 768, 1024 × 640
   and 390 px and fails on any sideways scroll (it found the audit log at 1,664 px wide, fixed in
   the same PR). Desktop: `apps/pos-desktop/scripts/desktop-fit.mjs` loads every screenshot fixture
   state (Sell, Cash & shift, Returns, Counter work, Stock, the offline and reconnect screens, an
   unenrolled counter) and all six rail pages of the real App, at both sizes in light and dark
   (92 screens), and fails if the window or any scrolling panel is wider than it shows; Sell,
   Returns and Cash & shift are also driven at both sizes by `keyboard-sale.mjs` and
   `keyboard-return-close.mjs`. Separate finding, not a sideways scroll: on the desktop's
   sale-complete screen at 1024 × 640 the "Recall a held sale" and "Start a return" buttons sit
   under the customer card (#375).
3. **Automated contrast check passes for all token pairs, both themes, both status sets.** **Proven.** `apps/web/src/app/tokens.spec.ts`, `packages/shared/test/pharmacy-appearance.test.cjs`, desktop `desk/main/theme.spec`.
4. **Keyboard-only sale, return and shift close still work on desktop.** **Proven.** Sale: P2b box 4
   (`keyboard-sale.mjs`). Return and shift close: `apps/pos-desktop/scripts/keyboard-return-close.mjs`
   drives the real Returns and Cash & shift pages with keys only, at 1366 × 768 and 1024 × 640, light
   and dark: F6 and the receipt number find the sale, + / Q / ↓ / S choose two items and where they
   go, the reason by its letter, the manager's PIN for a refund over the limit, F12 refunds; then the
   drawer is counted note by note with Tab, the short count's note typed and Ctrl+Enter closes the
   shift. It checks exactly what was sent (lines, dispositions, reason, co-sign; count lines, total,
   note) and the "Refunded" and "Last close" results on screen. Unit level as well:
   `desk/renderer/src/Returns.spec`, `desk/renderer/src/CashShift.spec`.
5. **No behaviour, permission or data change beyond what the epic lists.** **Owner** (each UI1 PR description).

## Windows release and branch pilot — P7 #53

All 22 boxes need the packaged Windows build, real counters and the branch pilot (**Pilot**). The
server-side halves several of them name (remote approval then counter execution, partial
partitions, replay safety, 24-hour and 15-minute rules, reconnect pause) are proven by the P4, P5
and P6 rows above, so the pilot only has to show them on real machines. `docs/PILOT_PLAN.md` lists
the drills.

## After v1 extras — P8 #104

All four boxes are **Pilot** (label printer and webcam at the pilot branch).
