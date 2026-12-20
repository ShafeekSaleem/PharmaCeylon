# CLAUDE.md — apps/mobile

This file provides guidance to Claude Code when working in `apps/mobile`.

## Status

The owner and manager app from epic M2 #398 (Android first; iPhone later from the same code).
Phase 0 (foundations), Phase 1 (sign in, phone lock, branch picker, tabs) and Phase 2 (read-only
Today, Daily work and Alerts, with a copy kept for offline) are in. Phase 3 (approvals for
refunds, purchase orders, transfers and write-offs; push alerts and deep links) is in. Phase 4
adds crash reporting, the update policy and the Play Store build
(`docs/mobile/PLAY_STORE_RELEASE.md`). The approved mockups and owner decisions are linked from
the epic. Owners and managers only, and no counter jobs on the phone (no selling, dispensing,
receiving or stock moves): revised D10 in `docs/POS_V1_CONTRACT.md` stays as it is.

## Layout

```
app/_layout.tsx    providers, launch, lock after time away, and which screens exist (Stack.Protected)
app/sign-in.tsx    sign in, then the "Lock the app with your phone" sheet
app/unlock.tsx     "PharmaCeylon is locked" at launch (the view is src/auth/UnlockView.tsx)
app/(tabs)/        Today, Work (daily-work.tsx), Stock, Alerts; _layout.tsx holds ScopeProvider;
                   decide.tsx is the hidden decision screen (from Work, Today and Alerts);
                   new-work.tsx is the hidden "+ New" form screen (kind and branch params);
                   expiry-plan.tsx is the hidden expiry plan (branch param)
src/api/           client.ts (bearer fetch client, one refresh then retry on 401, a time limit on
                   every call), query-client.ts, connection.ts (can the phone reach the API now),
                   permissions.ts (me, branches, my-permissions queries), idempotency.ts
src/auth/          auth-store.ts (sign in, refresh, sign out), auth-api.ts, session.ts (access token
                   + branch, memory only), secure-store.ts, phone-lock.ts, app-lock.ts,
                   session-id.ts (this phone's session id, from its refresh token)
src/scope/         the branch picked at the top of each tab ("All branches" sends no x-branch-id)
src/api/           also dashboard.ts (Today and Daily work reads, assign, escalate) and
                   notifications.ts (the Alerts inbox), sessions.ts (profile: signed in)
src/today/         summary.ts: Today's totals, counters and branch chips, by the web's rules;
                   targets.ts: the day's and month's target bars
src/work/          Daily work labels and grouping, and the task sheet (history, assign, escalate)
src/alerts/        Alerts chips, empty messages and which buttons an alert offers
src/stock/         the Stock tab's labels: units, status tags, "Also at", the sheet's note and
                   batch rows (reads in src/api/stock.ts; the browsing pages and counts are kept
                   for offline, see kept.ts), scan.ts + BarcodeScanner.tsx (camera barcode scan,
                   phone plan Phase 3 item 7), and
                   AskBranch.tsx + ask.ts: "Ask <branch> to send" (src/api/stock-requests.ts)
src/profile/       settings.ts (the profile page's switches), sessions.ts (where you are signed in)
src/approvals/     decisions.ts (each kind's read, approve and reject, ported from the web's
                   notification-decisions.ts), more-decisions.ts (supplier returns and prepared
                   deliveries), presentation.ts (chips, waits, reasons, errors), decided.ts
                   ("Decided just now", memory only)
src/offline/       the read-only copy kept on the phone (cache.ts) and its file (file-storage.ts)
src/push/          push alerts: device.ts (permission, Expo token, register and take back),
                   opening.ts (a tapped push, or its "Snooze 1 h", waits for unlock, then
                   opens or snoozes), index.ts (the expo-notifications wiring and buttons)
src/navigation/    which tabs show, from /tenant/my-permissions
src/ui/            Button, BottomSheet, Logo, ScreenHeader, bits.tsx (chips, pills, offline banner,
                   "Updated" line, web links), format.ts, motion.tsx (PressableRow, EnterRow,
                   animateNextLayout: the press and open motion from the Dec 15 mockups),
                   SwipeRow.tsx + swipe.ts (swipe a row for its quick action), haptics.ts (buzz)
src/crash/         crash reporting with Sentry (index.ts) and what is removed first (scrub.ts)
src/update/        the update policy: policy.ts (minimum version check) and UpdateGate.tsx
src/home/          home screen shortcuts and the count-only widget (phone plan Phase 4 item 4):
                   opening.ts (`pharmaceylon://open/<target>` waits for unlock), widget.ts (what
                   the app writes), index.ts (the native module, Android only)
modules/home-screen/  the local Expo module (Kotlin) behind src/home: the widget provider,
                   its layout and the dynamic shortcuts; autolinked from `modules/`
app/+native-intent.tsx  turns a shortcut or widget link into a target in src/home
src/work/forms/    the + New forms, one file each (Phase 4 item 6 split new-work.tsx; common.tsx
                   holds what they share)
src/approvals/     also DecisionDetails.tsx (facts, items, notes) and DecisionSheets.tsx (Reject
                   and Send back), split out of decide.tsx; src/stock/ProductSheet.tsx likewise
                   out of stock.tsx
src/i18n/          English, Sinhala and Tamil (phone plan Phase 4 item 1): words.ts (`t`, phrases,
                   checks), language.ts (the profile page's choice), dates.ts (month and day
                   names), registry.ts (every word list, one slot per area), *.words.ts lists
src/theme.ts       the web back office's colour tokens and the mockups' extra ones
assets/            launcher icon, adaptive icon foreground, notification icon (white on clear)
```

## Commands

```bash
npm run dev            # expo start --offline
npm run dev:online     # expo start (physical device via Expo Go/tunnel)
npm run android
npm run lint           # eslint (eslint-config-expo) + tsc --noEmit
npm run build          # tsc --noEmit
npm test               # jest (jest-expo/android preset)
npm run check:bundle   # full Android bundle with expo export, as CI runs it
npm run check:deps     # expo install --check: versions match the SDK
```

Set `EXPO_PUBLIC_API_BASE_URL` to the API's `/api/v1` root (`.env` locally, per profile in EAS).
Without it the app calls `http://10.0.2.2:3001/api/v1`, the Android emulator's alias for the
developer's machine. Signed builds use `eas.json` (`preview` APK, `production` app bundle).

A phone build needs no laptop: the **Mobile build** workflow (`.github/workflows/mobile-build.yml`,
run by hand from the Actions tab) sends a `preview` APK build to Expo's cloud. It needs the
`EXPO_TOKEN` secret and the API's https address (typed at run time or saved as the
`MOBILE_API_BASE_URL` variable; `MOBILE_WEB_URL` is optional), writes them into the profile for
that run only (and `MOBILE_SENTRY_DSN` for crash reports), links the Expo project with `eas init --non-interactive --force` while `app.json`
has no project id, and links the build page in the job summary. Expo keeps the signing key.
With the `GOOGLE_SERVICES_JSON` secret (the Firebase Android app's `google-services.json`) it adds
that file for the run, which push alerts need; Expo also needs the Firebase project's FCM V1 key
under the project's Android credentials. Without them the build works and gets no pushes.
Run it with **production** for the Play Store App Bundle (`.aab`); the release steps, listing and
store declarations are in `docs/mobile/PLAY_STORE_RELEASE.md`.

## Rules

- Lists follow the Dec 15 mockups: each group is one card of compact rows (an icon, a one-line
  title, one line of details), not a card per item. Every row or card that opens something is a
  `PressableRow`, list rows enter with `EnterRow`, and opening a row in place calls
  `animateNextLayout()` first. All of them do nothing when the phone asks for less motion.
- Swipes are shortcuts only (Dec 16): every swipe action is also a button on the row or in its
  sheet, and `SwipeRow` hands the same actions to screen readers. Alerts: right snoozes, left
  archives. Work has no swipes (17 Dec): each row has one button. `SwipeRow` uses
  gesture-handler with React Native's own Animated (no reanimated), so the root layout keeps
  `GestureHandlerRootView`. `buzz()` only confirms: a swipe past the line, and a decision after
  the server took it, never before.
- "Ask <branch> to send" (Dec 16) is the web's Request transfer: same offer rule
  (`shouldOfferStockRequest`, `transfers.manage` at the branch), same starting quantity, one open
  request per product and branch. It only asks; the other branch sends a normal transfer. The
  sheet shows an open request instead of asking twice.
- Chips under a branch on Today open what they count (Dec 17): low stock opens Stock on Low (or
  Out), overdue tasks open Daily work on Overdue, each with `?branch=` so "All branches" narrows
  to that branch; a quiet counter opens the web's Counters page. Target tabs apply the params
  once and clear them. The Stock list is paged (Previous, Page n of m, Next), not "Show more".
- Alert rows show the API's short `headline` and `summary` (`notification-phone-words.ts`, from
  `@pharmaceylon/shared`'s `notification-summary.ts`); the phone works the same words out when an
  older API leaves them off. The full title and message show once a row is opened.
- Calls go through `src/api/client.ts`: bearer token, `x-branch-id` (none means all branches),
  `Idempotency-Key` on decisions, and the shared `ApiError` from `@pharmaceylon/shared`.
- The access token stays in memory; only the refresh token is stored, in `expo-secure-store`
  (with the phone-lock flag, the first name for "Welcome back" and the picked branch). Sign-out
  revokes the session on the server where it can and always wipes all four.
- Logins send `client: "phone"`. The API refuses anyone who isn't an owner or manager, lists the
  session as "Phone" on the web's sessions page, and keeps it for 7 days without use
  (`JWT_PHONE_REFRESH_TTL_SECONDS`).
- Sessions on the profile page (phone phase 2): `GET /auth/me/sessions` and `DELETE
  /auth/me/sessions/:id`, the web's Password & sign-in routes (not `@CounterWork`), in
  `src/api/sessions.ts`; rows and names in `src/profile/sessions.ts` (`sessionLabel` from
  `@pharmaceylon/shared`, which the web uses too). The access token has no session id, so
  `authStore.currentSessionId()` reads it from the phone's own refresh token (`session-id.ts`,
  never sent or kept apart). A refresh rotates it, so the list is read between two reads of the
  id; if they differ twice, nothing is marked and nothing can be signed out. "This phone" is never
  offered (the page's Sign out is for that), and `signOutSessions` refuses it again just before
  sending. Each Sign out and "Sign out all others" (shown with two or more others) asks once more
  ("Yes, sign out"). Not kept for offline.
- Refresh through `authStore.refreshAccessToken()` only. It runs one refresh at a time and saves
  the rotated token before anything else: the API treats a refresh token used twice as stolen and
  signs the whole family out.
- The app opens on the unlock screen whenever a sign-in is kept, and locks again after time in
  the background: a minute (`LOCK_AFTER_BACKGROUND_MS`) until the person picks 1, 5 or 15 on the
  profile page (`src/auth/security-settings.ts`, Phase 1). Approve asks the phone again first
  (D2). "Hide in recent apps" (same file, off by default) blocks the app switcher preview and
  screenshots across the whole app while it is on.
  Once the tabs have been open, that lock is a full-screen Modal over them (`lockView` in
  `src/auth/app-lock.ts`, phone app review Phase 0), so a half-written order, to-do or reject
  reason is still there after unlock. Don't go back to swapping the tabs out on lock.
- Every call has a time limit (`DEFAULT_TIMEOUT_MS`, 20 s; `timeoutMs` per call). A timeout is
  an `ApiError` with status 0 and `code` `REQUEST_TIMEOUT` (`isTimeoutError`): it counts as no
  connection for banners and read retries, but a decision that timed out may have reached the
  server, so the decision screen reads it again before anything is tried again.
- `connection` (`src/api/connection.ts`) knows whether the API can be reached: every call reports
  to it, and it reads the public `/health` (no database) when the app comes back on screen,
  every 30 s while open and every 10 s while unreachable, never in the background. Tabs show the
  offline banner from it, and Approve and Reject turn off from it and look once more just before
  sending. It needs no native module.
- A decision is read fresh from its module when the screen opens and never from the offline
  copy. Approve and Reject are off with no connection, and the server checks permission,
  self-approval and staleness again (refund, transfer and write-off reviews; a purchase order's
  `expectedUpdatedAt`). A 409 or 400 reads the document again. Reasons go in `{ reason }`.
- More decisions (phone app plan Phase 2 item 6, 19 Dec): supplier returns
  (`goods_return.approve`: `GET /returns/:id`, `POST .../approve` with the review, `.../reject` with
  no reason, so Reject asks to confirm) and prepared deliveries (`prepared_receipt.approve`: found
  in `GET /purchasing/prepared-receipts?status=draft`, names from the order, `POST .../approve`
  with the review, `.../cancel` with a required reason). Approving moves nothing: sending back
  (`/returns/:id/complete`) and receiving (`/prepared-receipts/:id/post`) stay `@CounterWork()`.
  Cash collected and payment recovery are not decisions (the first records a card-machine refund
  reference or the sale that took the charge, the second has no action on the web yet), so they
  stay "Open" on the web, as do counter reports, sale incidents and offline journals. A decision
  notice with no buttons opens the decision screen from its task (`metadata.kind` + `itemId`, or
  `lateFor` on "Still waiting"). Keep `MOBILE_NATIVE_DECISION_KINDS` in `@pharmaceylon/shared` in
  step with `DECISION_KINDS`.
- Decision details (phone Phase 2): a purchase order line reads "Name × 200 · LKR 12.50 each ·
  LKR 2,500.00" (`purchaseLineText`; units × cost less the line discount, before tax) plus "last
  paid LKR 11.00" when the API's `lastPaid` differs; facts add "Spent with <supplier> this month"
  (`supplierSpendThisMonth`, issued orders). A refund adds "Sale date", "Days since sale" and
  "Refunds at this counter this week". The API withholds the money ones without `costs.view`
  (null → "Hidden (no cost access)"); an older API leaves the fields off and the phone omits them.
- Send back (phone Phase 2): `LoadedDecision.sendBack` is set only for purchase orders, the one
  kind that can go back to its raiser for changes (refunds, payouts, transfers and write-offs
  have no state their raiser can edit and resend, so they keep Approve and Reject). The button
  sits beside Reject with the same rules (off offline, hidden when you may not approve it), the
  sheet asks "What do you want to ask <first name>?" (required, 500 characters), and the post
  carries `expectedUpdatedAt`. The order goes back to draft; the question is shown on the web
  order and on the phone once it is resubmitted, never in a push.
- Phone sessions carry `client: "phone"` in the access token. Routes marked `@CounterWork()` on
  the API (selling, refunds paid out, receiving, stock moves, posting) refuse them with
  `TERMINAL_REQUIRED`; `jwt-auth.guard.spec.ts` lists every marked route.
- Tabs follow `/tenant/my-permissions` for the picked scope; the API still checks every call.
  Set `EXPO_PUBLIC_WEB_URL` to show "Forgot password?" (it opens the web's reset page).
- Today follows the web: one branch reads `sales-metrics`; "All branches" is one read, `GET
  /dashboard/today/branches?branchIds=` (Phase 1, `TodayBranchesService` on the API), sent
  through one of those branches, giving each branch's sales today, counters, stock and done
  count. A part someone can't see comes back `null` and is left out; a part that failed is named
  in `failed`. An older API without the route (404) falls back to the per-branch reads. Marking a
  row done on Work doesn't touch that read, so Today reads it again when it comes back on screen
  if it is over 15 s old. No connection fails the read so the kept copy stays on screen.
- Targets on Today (phone phase 2): `sales-metrics` carries `targets: { daily, monthly }` (null
  each with none set in Settings > Branches; `null` for a cashier's own figures) and
  `today/branches` carries `dailyTarget`, `monthlyTarget` and `monthTotal` on each branch's sales
  (the month is only read for a branch with a target). The sales card shows a still bar for
  Today and This month only when a target exists (`src/today/targets.ts`). "All branches" adds
  up only branches with a target, with their own sales, and says "2 of 3 branches". An older API
  or kept copy has no `target` on the snapshot, so the bars hide; no `CACHE_VERSION` change.
- Writes on a Daily work row go to the row's own branch (`itemBranchId`), with the
  `assignmentVersion` the phone saw; a 409 means someone changed it first, so refresh.
- The offline copy keeps `me`, `branches`, `my-permissions`, `today`, `sales-trend` (Today's
  chart, so it opens in place), `daily-work` and `notifications` in the app's document folder,
  plus the Stock list's first 5 pages of each chip with no search and its chip counts
  (`isKeptStockKey`, phone plan Phase 3). With no signal a Stock search the phone hasn't run looks
  through those kept rows on the phone (`keptMatches`, name, generic, brand, strength, SKU or
  barcode); a product's batches are not kept, so its sheet needs a connection.
- The barcode scan (`expo-camera`) reads EAN/UPC, Code 128/39, QR and GS1 DataMatrix (GTIN from
  AI 01, leading 0 dropped to the printed EAN-13), searches Stock with it and opens the product
  when exactly one matches. Only `CAMERA` is asked for; `RECORD_AUDIO` is blocked in app.json and
  the plugin's microphone is off. No picture is taken or kept. The scan changes no stock (D6).
  encrypted with AES-GCM under a key kept in the phone's secure store (`src/offline/encryption.ts`,
  Phase 1). A copy that can't be read (no key, or changed) is dropped. It is read back only when a kept sign-in opens on
  the unlock screen, dropped after 7 days or a `CACHE_VERSION` change, and deleted on sign-out.
  Nothing can be changed from it.
- Web links only open paths on `EXPO_PUBLIC_WEB_URL` (`webUrl`); without it they are hidden.
- Counter steps show "Done at the counter" and nothing else (D6).
- Work (17 Dec 2026, Daily work plan phase 1) is one list in four parts: Needs your decision
  (what the Approvals tab was), Fix first, Your work, At the counter. How a row reads (section,
  why line, facts, its one button, Today's "Top 3 for you") is decided in
  `packages/shared/src/daily-work-presentation.ts`, so the web can use the same rules later.
  Facts come from the API (`facts` on a task) when it has them. "Done today" reads
  `GET /dashboard/work/done`. Alerts asks the API to leave task notices out (`tasks=exclude`):
  tasks live on Work, and a task's push opens Work.
- Assign (phase 2): `GET .../assignees` comes back best first with `self`, `onShift`, `inToday`,
  `openTasks`; the picker shows five who can take it and "Show everyone". A note and a "Due by"
  chip (5 PM branch time, `workDueChoices`) go with the PUT, which now lives on
  `DailyWorkEscalationController` because it sends the assignee a "New task" notice
  (`event:work-assigned:`, also hidden by `tasks=exclude`). A pick closes the sheet and Work
  shows Undo for 5 s (`undoAssignment`). Any audit event in `DAILY_WORK_DONE_EVENTS` closes the
  document's task notices at once (`apps/api/src/audit/task-notices.ts`).
- "+ New" on Work (phase 3): `src/work/NewWorkMenu.tsx` lists what the person may start at the
  branch (`newMenuFor` on `/tenant/my-permissions`); `app/(tabs)/new-work.tsx` holds the
  forms. Each form starts with the five lowest products (`fillLines`): a PO from
  `reorder-suggestions?supplierId=` (priced lines only, the API refuses unpriced ones), send
  from what the other branch is short of and this one can spare, ask from what is low here and
  the other branch has. Lines can be changed, removed (Undo 5 s) and added by search. A PO needs
  a purpose (`PO_PURPOSES`, saved on `purchase_order.purpose`); the phone total is
  `poDraftTotal` (supplier discount, then 18% tax). Transfers pick batches FEFO on the phone
  (`pickBatchesFefo`), asking sends one stock request per product, and a stocktake's counters
  come from `GET /dashboard/work/people?kind=stocktake.count`. Counting stays on the desktop.
- Suggestions (phase 3b): Daily work adds `reorder.suggest` (one row per usual supplier),
  `stock_request.respond` (another branch asked this one) and `batch.expiry_plan` (one row for
  batches expiring in 31 to 90 days that may not sell in time), all read by SQL in
  `apps/api/src/dashboard/daily-work-suggestions.ts`. Their row button ("Create order", "Send",
  "Review") goes to `startRoute`: new-work with `supplier=` or `request=` filled in, or
  `/expiry-plan` (`GET /dashboard/work/expiry-plan`). Tapping the row opens the sheet, which adds
  "Not now" (snooze up to 7 days, `DAILY_WORK_DISMISS_MS`) for suggestions and "Decline" (with a
  reason) for stock requests. A send that answers a request passes `stockRequestId`.
- To-dos and routines (Daily work phase 4): "+ New" > To-do (`TodoForm` in new-work.tsx) adds a
  `todo.do` row (`POST /dashboard/work/todos`); owners and managers there (`managesBranch`, the
  API's `canManageDailyWorkAssignment`) may give it to someone (`people?kind=todo.do`) or set it
  to repeat weekly or monthly, which makes a routine (`POST /dashboard/work/routines`). Runs are
  not stored ahead: Daily work shows each routine's latest due, undone run as `routine.check`
  (`routine:<id>:<date>`), read by SQL in `apps/api/src/dashboard/work-todo-sources.ts`. The
  row's "Mark done" (`POST /dashboard/work/:itemId/done`) hides it at once with Undo for 5 s
  (`DELETE` the same path). The sheet adds "Delete to-do" and "Stop repeating", each tapped twice.
- Push alerts (Phase 3 part 2): after unlock the phone registers its Expo token with
  `POST /notifications/devices` (phone sessions only) and takes it back with `DELETE` at
  sign-out (`beforeSignOut`). The API's `NotificationPushService` pushes each new notification
  once, grouped per person, with generic words and no amounts or names (D5), and only to people
  with a phone session still signed in, push on (`pushEnabled`) and the category on. The push
  carries only the notification's id; a tap waits for unlock, reads `GET /notifications/:id`,
  and opens the decision screen for a decision (an approve action, or a task notice whose kind the
  phone decides) or the Alerts tab on that alert (`?open=`).
- "Snooze 1 h" on a push (phone phase 2): the API sets Expo's `categoryId` (`alert-snooze`,
  `push-actions.ts` in `@pharmaceylon/shared`) only on a push for one alert the Alerts tab could
  snooze: not a decision, not a task notice (`isTaskNoticeKey`), not a push for several alerts
  (`pushCategoryFor` in `notification-push-rules.ts`). The phone makes the button set at start
  (`setNotificationCategoryAsync` in `src/push/index.ts`). The button opens the app; the press
  waits in `pendingOpen` like a tap, and only after unlock is the alert read fresh and snoozed
  (`pushSnoozePlan`: decisions, task notices and archived alerts open instead), then Alerts shows
  a short line (`?notice=`). Nothing is sent from the lock screen; the push text stays generic.
- Push channels (Phase 1): decisions go to `alerts` (the old channel, so installed phones keep
  their settings), stock and expiry to `stock`, the rest to `general`, and anything in the
  person's quiet hours to `quiet` (no sound or buzz). The rules are in the API's
  `notification-push-rules.ts`; the phone makes the same four in `src/push/device.ts`. Quiet
  hours run on the pharmacy's time zone; `pushBranchIds` limits pushes to some branches, and an
  alert for the whole pharmacy (no branch) always comes. The API keeps each push's ticket and
  reads Expo's receipts every 15 min, dropping devices Expo says are gone; tickets go after a
  day.
- The phone emulator test (`.github/workflows/mobile-e2e.yml`, `scripts/mobile-e2e/`) builds
  the app, signs in as the seeded owner, turns on the lock with the emulator's PIN, opens each
  tab and unlocks again. It finds things by `testID` (`sign-in-submit`, `tab-today`, `tab-work`,
  `tab-stock`, `tab-alerts`) and on-screen words, so keep those ids when changing the screens.
- Screenshots (Phase 4): Work and the decision screen call `useBlockScreenshots(key)` from
  `src/privacy/screen-capture.ts`, which blocks screenshots, screen recording and the app
  switcher preview only while that screen is focused (tab screens stay mounted). Give each
  screen its own key. `expo-screen-capture` also asks for photo-reading permissions for its
  screenshot listener; app.json's `android.blockedPermissions` keeps them out, so don't use the
  listener or drop that list without updating the data safety answers. Never block
  `DETECT_SCREEN_CAPTURE`: on Android 14+ the library registers a screen capture callback at
  launch and the app closes without it (the Dec 14 preview build did). `app-config.test.ts`
  checks this.
- Crash reports (Phase 4) go to Sentry only when the build has `EXPO_PUBLIC_SENTRY_DSN`. They
  carry no signed-in person, screenshots or tracing, and `src/crash/scrub.ts` strips request
  contents, query strings and console lines and masks amounts, numbers and emails. Keep it that
  way: never `setUser`, never attach business data to a report.
- Update policy (Phase 4): `UpdateGate` reads the public `GET /mobile/app-status` and shows
  "Update PharmaCeylon" when `expo.version` is below `MOBILE_MIN_VERSION`. No answer means carry
  on. Raise `expo.version` in `app.json` for every store release.
- Home screen (Phase 4 item 4): long-press the icon for "Approvals" (Work) and "Stock search"
  (Stock with the search box focused, `?focus=search`), and a widget that shows only "3 decisions
  waiting" with the scope and when it was read (D5: no amounts or names). Both are Android only,
  from the local module `modules/home-screen` (no npm package). The widget reads nothing itself:
  the tabs layout writes `decisionsWaiting` (approval rows not blocked) whenever Work's read
  changes, and sign-out writes "Sign in to PharmaCeylon" and removes the shortcuts. Shortcuts are
  dynamic, set after sign-in by `shortcutsFor(visibleTabs)`. Both open
  `pharmaceylon://open/<target>`; `app/+native-intent.tsx` keeps the target in `homeOpening` and
  sends the app to its start, so the lock is never skipped, and `useHomeOpening` opens it after
  unlock, like a tapped push. `src/home` never throws when the module is missing (Expo Go, jest,
  iPhone for now).
- Languages (Phase 4 item 1, owner's choice 20 Dec 2026: Sinhala and Tamil, the web stays
  English): every word the app shows goes through `t(phrase)` from `src/i18n`, with the phrase in
  an area's `*.words.ts` list holding `en`, `si` and `ta` side by side (counted phrases give `one`
  and `other`; placeholders are `{name}`). Add each new list to `registry.ts`; `words.test.ts`
  fails while any phrase lacks Sinhala or Tamil or their placeholders differ from the English.
  The Sinhala and Tamil are drafts until a reader of each has checked them. `t` reads the
  language when a screen draws, so picking one on the profile page draws the stack again
  (`key={language}` in the root layout) and reopens the profile page. Dates from
  `@pharmaceylon/shared` go through `localDateWords`; amounts and digits stay as they are.
  Words the API sends (error messages, alert headlines, push text, names) stay English, and so
  do finished sentences from `@pharmaceylon/shared` (a Work row's why line and facts, selling
  pace, stock line hints). The lists: `src/i18n/app.words.ts` and `shell.words.ts`,
  `src/today/today.words.ts`, `src/alerts/alerts.words.ts`, `src/work/work.words.ts`,
  `src/approvals/decide.words.ts`, `src/stock/stock.words.ts` and the three under `src/owner/`
  (whole day and month names in owner dates go through `src/owner/dates.ts`). Lists built at
  import (`KIND_WORDS`, chips, menus) read their words through getters. Where the phone compares
  with the API's English, read in English with `inLanguage("en", ...)` (Work's "Done today").
  A reject reason is shown translated but sent in English, because the web reads it.
- Anything new the app sends off the phone also changes the privacy policy page
  (`apps/web/src/app/privacy/phone-app/page.tsx`) and the data safety answers in the release doc.
- Decisions (approve, reject, send back) are never retried automatically; reads retry only on no
  connection, timeouts and server errors.
- API error copy, idempotency keys and permission checks come from `@pharmaceylon/shared`, the
  same helpers the web uses. Don't copy them into the app.
- Upgrade Expo with `npx expo install expo@<version> --fix`, never by bumping `expo`,
  `react-native` or `react` alone.

## For owners (phone plan Phase 3)

"For owners" at the bottom of Today lists the owner features, one row each
(`src/owner/tools.ts`, `src/owner/OwnerToolsCard.tsx`), shown to owners and managers by their
permissions at the picked scope; the API checks every read again. Each feature is a hidden screen
in `app/(tabs)/`, its reads in `src/api/`, and its API module in `apps/api/src/owner/`. None of
them sells, dispenses, receives or moves stock (D6), and no push names an amount (D5).

- Daily summary (item 1): `app/(tabs)/digest.tsx` reads `GET /owner/digest?kind=morning|close`
  (`src/api/digest.ts`, words in `src/owner/digest.ts`): per branch where the person is owner or
  manager, the day's sales after refunds against the same weekday a week before (up to the same
  time while today runs), counter shifts closed with a cash difference, and what is waiting now.
  The API's `OwnerDigestSchedulerService` puts a summary notice in Alerts at 07:30 (yesterday)
  and at the picked close time (today; 20:00 to 23:00, default 22:00), only for owners and
  managers with a phone signed in and push on; the push says only "Your morning summary is
  ready." (D5). Its `metadata` is `{ digest, date }` (`ownerDigestOf`), so the push and the
  Alerts row open the summary on that day. The switches and close time are on the profile page
  (`phoneMorningSummary`, `phoneCloseSummary`, `phoneCloseSummaryTime`). Not kept for offline.

- Payments due (item 2, owners only): `app/(tabs)/payments.tsx` reads `GET /owner/payments-due`
  (`OwnerPaymentsService`): open and part-paid supplier invoices at the owner's branches (or the
  picked one) and the whole pharmacy's, balance = total − paid, split into overdue, due by the
  end of this week (today and six days after, pharmacy time) and later, per supplier, most
  overdue first, plus unused return credits. Read only; paying stays on the web.

- Cash by counter (item 2): `app/(tabs)/cash.tsx` reads `GET /owner/cash?date=` (today or
  yesterday on the phone; `OwnerCashService`, `tenant.management` at each branch as the web's
  Counters page): each counter's shifts opened or closed that day, and today any still open. A
  closed shift shows the server's expected cash, the count and the difference with its note; an
  open one shows what the drawer should hold so far (`expectedCash` from the till's own rows).
  Read only; counting and closing stay at the counter (D6).

- Team on shift (item 3): `app/(tabs)/team.tsx` reads `GET /owner/team` (`OwnerTeamService`,
  `users.view` at each branch): who is signed in at each counter now (open
  `terminal_staff_session` rows), everyone with a role there with how many browsers and phones
  are signed in as them, and invitations not accepted yet. "Sign out" is the web's "Sign out
  everywhere" (`POST /admin/users/:id/force-logout`, `users.manage`), asked at the member's
  branch after "Yes, sign out", never retried; it also ends their counter sign-ins, so the sheet
  says which counter locks. `canSignOut` never offers yourself, or an owner to a non-owner.
  There is no staff self sign-up in PharmaCeylon (staff join by invitation), so the plan's
  "approve sign-ups" shows pending invitations; inviting stays on the web.

- Sales lookup (item 4): `app/(tabs)/sales-lookup.tsx` uses the web Sales page's reads,
  `GET /sales/history` (`invoiceNo`, or `customerPhone` when the search is seven or more digits;
  `saleSearchOf`) and `GET /sales/history/:id`, so it shows only what `sales.view` allows. Read
  only: refunds and voids stay at the counter (D6). Not kept for offline.

- Loyalty lookup (Phase 4 item 5): `app/(tabs)/loyalty.tsx` finds the customer with the
  counter's search, `GET /customers?q=&take=20` (`customers.view`; name, phone or email as saved,
  active customers only), sent for a phone of seven or more digits as typed or a name of two or
  more characters (`customerSearchOf`), then reads `GET /customers/:id/loyalty` and the first 10
  rows of `GET /customers/:id/loyalty/ledger` (`loyalty.view`; the ledger only for a member) in
  `src/api/loyalty.ts`, with the picked branch in `x-branch-id` like the other owner reads. The
  card shows tier, points and their worth, points expiring in 30 days, progress to the next tier,
  member since and where they joined, and "Recent points" (words in `src/owner/loyalty.ts`).
  Result rows mask the phone but for the last three digits and a long number's two-digit prefix
  (`maskPhone`), since a name search lists other people. Unlike the sales lookup, that route
  matches the phone as saved, spaces included, so the empty message asks to try it as saved. Read only: enrolling, adjusting, redeeming and the SMS code stay at the
  counter (D6); none of those routes is called. The tool needs both permissions. Not kept for
  offline.

- Monthly targets (item 5): `app/(tabs)/targets.tsx` reads `GET /owner/targets`
  (`OwnerTargetsService`, `sales.view` at each branch): this month's sales after refunds against
  its target with what each remaining day needs, last month's result, and next month's target.
  "Set January target" is the web's own `PUT /analytics/branch-monthly-targets` at that branch,
  offered only with `analytics.manage_targets` there (`maySet`); this month's stays on the web.

- Weekly report (Phase 4 item 3): `app/(tabs)/weekly.tsx` reads `GET /owner/weekly?week=`
  (`src/api/weekly.ts`, words in `src/owner/weekly.ts`; `OwnerWeeklyService`, `reports.view` at
  each branch): one Monday-to-Sunday week in pharmacy time, the last complete one by default,
  back 12 weeks (`earliestWeek`) and up to the week still running ("This week so far"); any
  other `week` is a 400. Per branch, sales after refunds and their number against the week
  before, and the margin (sale lines at the batch's cost, less completed customer returns by the
  return's date, as Profitability nets them) only with `costs.view` there. Across those
  branches, the five best products by revenue after refunds; at the ones with `inventory.view`,
  the five products holding the most on-hand value (`batch_stock`, selling price) with no sale
  in the 4 weeks to the week's Sunday, with the day each last sold there (`slowMovers` is null
  without stock anywhere shown). Read only, not kept for offline, no push.

- Expiry money at risk (item 5): `app/(tabs)/expiry-risk.tsx` reads `GET /owner/expiry-risk`
  (`OwnerExpiryService`, `inventory.view`): on-hand stock (`batch_stock`) whose batch expires
  within 30, 31 to 60 and 61 to 90 days, and what is past its date, at selling price and at
  cost only with `costs.view`. Batches waiting for a real expiry date are left out. Each branch
  opens its expiry plan.

- Approval cover (item 6, owners): `app/(tabs)/cover.tsx` uses `/owner/approval-cover`
  (`ApprovalCoverService`; giving and ending need `tenant.approval_rules`, as changing who may
  approve their own requests does). An owner hands their approvals at some of their branches to
  a manager of each for up to 31 whole pharmacy days, starting today to 90 days ahead. The API
  rule beside self-approval (`coverLetsSelfApprove` in `AccessService`): while a cover runs, the
  manager's `canSelfApprove` is true at the covered branches, so they may approve requests they
  raised themselves; it grants no other permission, and lapses if the owner who gave it is no
  longer an active owner. Giving and ending are audited (`approval_cover.created`, `.ended`);
  the manager gets an Alerts notice. Ending early takes effect at once.

## Monorepo notes

The web and the desktop counter stay on React 18, so the repo root keeps React 18 and this app
has React 19 in its own `node_modules`. `metro.config.js` and `jest.config.js` both resolve
React (and the other singletons) from this app so a package hoisted to the root can't load the
second copy. npm also nests some of Expo's own packages under `node_modules/expo/node_modules`;
`babel-preset-expo` is a direct dev dependency for that reason, and `jest.config.js` adds that
folder to `modulePaths`.
