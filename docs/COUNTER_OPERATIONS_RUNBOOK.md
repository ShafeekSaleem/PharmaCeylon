# Counter operations runbook (Curalio POS for Windows)

Part of P7 #53. How a branch sets up, runs and recovers its desktop counters. Written for the
owner, branch managers and whoever supports them. It summarises what the product does today and
points to the documents that decide the rules; where they differ, those documents win:
[POS_V1_CONTRACT.md](POS_V1_CONTRACT.md), [POS_V1_OPERATIONAL_READINESS.md](POS_V1_OPERATIONAL_READINESS.md),
[POS_P5_IMPLEMENTATION.md](POS_P5_IMPLEMENTATION.md), [POS_LOCAL_SESSION_LIMITS.md](POS_LOCAL_SESSION_LIMITS.md).
Building and releasing the app is in [DESKTOP_RELEASE.md](DESKTOP_RELEASE.md).

Web paths below are in the back office; desktop pages are in the counter app's left menu.

## 1. Preparing the counter computer

- **Windows 10 or 11, 64-bit.** The receipt printer is installed in Windows first.
- **One Windows account for the counter**, used every day. The app's local data is encrypted
  under a key only that Windows user on that computer can read (DPAPI). Signing in as a different
  Windows user shows an empty counter; reinstalling Windows loses the data unless it was synced.
- **A separate administrator account**, held by the owner or manager. Installing and updating the
  app needs it (the app is installed for all users, in Program Files).
- **No remote-control software** (AnyDesk, TeamViewer, Chrome Remote Desktop, RustDesk, VNC and
  the like). The counter refuses physical actions while a known tool runs, but a renamed one is
  not detected. Finding one on a counter is an incident (section 12).
- **Power and network:** a UPS is strongly advised. A Windows restart or power cut during an
  outage stops offline selling until the internet is back (section 7).
- **Install** from the current release: check the SHA-256 in the release notes
  (`Get-FileHash .\Curalio-POS-Setup-<version>.exe`), then run it as the administrator. Until the
  installer is signed, Windows SmartScreen warns: *More info → Run anyway*.

## 2. Enrolling the computer as a counter

The counter must be enrolled at the computer itself, never over a remote connection.

1. **Web, Settings → Counters:** the counter (till) exists for the branch. A branch manager can
   enroll directly; anyone else needs a one-time **enrollment code** from this page.
2. **At the computer:** open Curalio POS. *Set up this counter* walks through five steps:
   server address (pre-filled when the release carries one), sign in with your own account (manager, or a
   code), choose the branch, counter and this computer's name, test the counter (printer, cash
   drawer, scanner, offline selling), then staff sign-in. Every check can be skipped.
3. **The test receipt** counts for the branch's go-live checklist, recorded under a person's name.
   Choosing the counter signs you out, so a receipt confirmed in the test step is kept on the
   computer and recorded when the same person signs in there, within 7 days. Anyone else, or a
   step that was skipped: **This counter → Receipt printer** asks about it, or prints another.
4. Check **This counter → Ready for an outage?** Anything not green says what to do.

## 3. Going live at a branch

**Web, Settings → Desktop POS** holds each branch's state: *not live*, *live*, or *owner
fallback*; only the owner changes it. The web has no till (removed under P7 #53): selling
happens only on the counters, and `/pos` on the web says "Checkout has moved". When a branch is
live, its counter work (stock adjustments, counts, prescriptions) is done at the counters too. If
the counters can't do that work, the owner starts the **web fallback** with an end time and an
optional reason: the web can post that branch's counter work again, a banner shows on every page,
and it ends by itself at the time set. Starting and ending it are audited. If the counters can't
sell, use offline selling and the paper log. This is the only rollout control.

## 4. Preparing staff (PINs)

- Each person signs in **once, online, at this counter** with email and password and sets their
  own PIN. From then on they sign in with the PIN, also offline. PINs are personal: never shared.
- A PIN change, or a new counter, needs preparing again. **Web, Users** lists the counters each
  person is prepared on and whether they need preparing again.
- New staff, PIN setup and PIN reset need the server; they cannot be done during an outage.
- **Offline manager cover:** at least one prepared manager per offline counter, so the closing
  time acknowledgement and assisted shift close (section 7) are possible in an outage.

## 5. The branch's offline backup counter

One counter per branch may keep selling ordinary items during an internet outage.

1. **Web, Settings → Offline selling:** the owner, or a manager the owner delegated, authorizes
   the exact counter, with a reason. Authorizing alone changes nothing on the counter.
2. **At that counter, online:** branch staff with activation permission activate it on
   **This counter → Offline backup counter**. The counter then holds a signed offline grant and a
   copy of the branch's ordinary-item stock and prices.
3. The counter renews the grant and stock automatically while online. **Ready for an outage?**
   shows the grant's expiry, the saved stock's age, prepared staff and managers, disk, backups,
   trusted time and anything unsent.

Limits that do not bend: the grant expires **24 hours after the last online renewal**; an outage
can only start on saved stock at most **15 minutes old**; no prescription or controlled items,
discounts, price overrides, refunds, stock operations or new staff offline. Release builds carry
the server's offline-grant key; a build without it cannot sell offline (its release notes say so).

## 6. Every day: shifts and cash

- **Cash & shift:** open a shift with the counted opening float. One open shift per till.
- **Handover on the same till:** the outgoing cashier closes with a cash count; the incoming one
  opens their own shift. Shifts and sign-ins survive an app restart.
- **Absent cashier:** a prepared manager may close that cashier's shift with their own PIN, a
  reason and the actual count. The original cashier, expected cash and variance stay on record.
- **Web, Settings → Counters → Cash by shift** shows expected, counted and difference per shift,
  as of each counter's last sync.
- Before closing the app at night, check Sell has no sale waiting for confirmation.

## 7. During an internet outage

- The offline backup counter switches to *Selling from last-known stock* by itself. Other
  counters stop taking new sales until they are online again.
- Staff check the actual product, batch, expiry and condition before handing goods over: saved
  stock is not proof the item is still there.
- Payments: cash, and card on the separate card machine. Record what the card machine did; if
  unsure, check the machine before anything else. Never charge a card twice to be safe.
- **Routine closing time:** a prepared manager can acknowledge, with their PIN, a reason and an
  end time, to keep serving a queue. It never overrides mandatory closing times or the grant's
  expiry.
- Staff can add a note to a sale (for example "three entered, two handed over"). It changes no
  money or stock; it is reviewed online later.
- **Windows restart, power cut or sleep during an outage:** time on the counter can no longer be
  trusted, so offline selling stops until the internet is back (decided 2026-11-17). Saved sales
  stay on the computer and upload later. Meanwhile use the **paper log**: write each sale (items,
  quantities, prices, cash taken), sell ordinary items only, and ring them up as normal sales
  once online; keep the sheet (decided 2026-11-19). Train staff on this before go-live.

## 8. When the internet comes back

- The offline counter **pauses new checkouts** while it sends what it recorded, resolves any sale
  or card payment with no confirmed outcome, and installs fresh stock. Other counters carry on.
- The counter shows progress and what it waits for. A sale or card payment it asks about must be
  confirmed by the person who knows what happened; do not dismiss it to get going faster.
- A failed connection during this keeps the counter paused; it continues by itself when it can.
- **Web dashboard → Counters** shows each counter's unsent offline sales (count and value) and
  last report; **Settings → Counters** shows each counter's last upload and where its journal
  stopped. These are facts for review, not limits on selling.

## 9. Stock differences after an outage

If offline sales took stock the server no longer had (another counter sold it, it was moved or
written off), the server keeps the sale and opens a **stock case** for a manager instead of
deleting anything. Only the affected batches are blocked from sale until the case is settled;
unrelated stock is untouched.

- Review open cases on the web (Settings → Counters, *stock cases*) and on the counter's
  **Counter work** list. The case shows the batch timeline: sales, receipts, counts.
- Settle with a physical count **at the branch, at a counter** (physical effects are always
  executed locally), or link the stocktake that already counted it. A late offline sale that a
  later count already reflected is not deducted twice.

## 10. Backups and restoring a counter

- The counter backs itself up: at start, after offline records change, hourly after other
  changes, before a database upgrade and before an app update. It keeps the newest 12 and one per
  day for 7 days, in the app's `backups` folder, encrypted for this Windows user only and without
  any PIN. **This counter → Ready for an outage?** shows when the last backup was taken.
- **Restoring** is offered at start-up only when the local data cannot be opened or holds no
  counter; never over a working one. Choose the newest backup.
- After a restore, staff prepare their PINs again (backups hold none), and the counter cannot
  sell offline until the owner or a delegated manager acknowledges the restore in **Web,
  Settings → Offline selling → Restored counters**, saying how receipts, cash and stock since the
  backup were checked. Online selling continues meanwhile.
- If the counter's offline records disagree with the server's (an old backup), it sends a
  **journal recovery** for approval in the same place. Unmatched sales are kept as evidence;
  the approver records how their stock and cash were settled.
- **If the original computer still exists**, take it out of service: revoke or retire its
  enrollment in Settings → Counters, wipe or disconnect it, and keep its data if readable.

## 11. Replacing a counter computer

1. Prepare and install the new computer (section 1) and **enroll it online** (section 2). It can
   sell online at once.
2. **Revoke or retire** the old computer's enrollment in Settings → Counters.
3. If the old computer was the **offline backup counter**, offline selling on the new one waits
   until the old computer can no longer sell: its last grant has expired (at most 24 hours), and
   either its records were recovered or the owner or a delegated manager signs off the missing
   journal in **Settings → Offline selling → Offline counter journal** (possible only after that
   expiry). Then authorize and activate the new computer (section 5). There is no automatic
   replacement.

## 12. Remote access, unusual activity and incidents

- What the counter can and cannot prove about who is at it is in
  [POS_LOCAL_SESSION_LIMITS.md](POS_LOCAL_SESSION_LIMITS.md): it refuses Remote Desktop and known
  remote-control tools for physical actions, but cannot prove a person inspected goods, and does
  not resist a hostile local administrator. Do not describe it as more than that.
- Every physical action names the signed-in person, the counter and the approval it executed; a
  disputed action is reviewed from that audit record.
- **Web, Settings → Counter alerts** chooses who hears when a counter needs a person (for example
  a counter gone offline, or an incident note recorded on a sale). Alerts are for review and never
  cap sales.
- Remote-control software found on a counter: remove it, change the Windows password, review the
  audit trail for actions since it was installed, and tell the owner.

## 13. Updating the app and rolling back

- New versions download by themselves. **This counter → App updates → Install and restart**
  installs one, once nothing is waiting to reach the server; it backs up first and Windows asks
  for the administrator. Do it at a quiet moment, never during an outage.
- A bad release is rolled back by releasing a fixed, higher version, not by installing an older
  one. Details: [DESKTOP_RELEASE.md](DESKTOP_RELEASE.md), *App updates on the counter* and
  *Rolling back*.

## Quick reference: who does what

| Task | Who | Where |
| --- | --- | --- |
| Create a counter, enrollment code | Branch manager or owner | Web, Settings → Counters |
| Enroll a computer | Manager, or anyone with a code | At the computer |
| Prepare a PIN | Each staff member, online | At each counter they use |
| Go live, owner fallback | Owner | Web, Settings → Desktop POS |
| Authorize the offline counter | Owner or delegated manager | Web, Settings → Offline selling |
| Activate the offline counter | Branch staff with activation permission, online | At that counter, This counter |
| Closing-time acknowledgement, assisted close | Prepared manager, own PIN | At the counter |
| Settle a stock case | Manager, physical count at the branch | Counter work / web review |
| Acknowledge a restore, approve a journal recovery, sign off a missing journal | Owner or delegated manager | Web, Settings → Offline selling |
| Install an app update | Anyone at the counter, with the administrator | This counter → App updates |
