# Branch pilot plan: Curalio POS for Windows

Part of P7 #53. How the first branch moves to the desktop counters, what is tried there, what is
measured, and how the pilot ends. The acceptance boxes it produces evidence for live in
**T1 #275 → "Windows release and branch pilot"**; a box is ticked only with the evidence linked.
Day-to-day procedures are in [COUNTER_OPERATIONS_RUNBOOK.md](COUNTER_OPERATIONS_RUNBOOK.md);
building and releasing in [DESKTOP_RELEASE.md](DESKTOP_RELEASE.md).

There are no invented numeric pass marks (P0). The pilot measures, and the owner decides with
the numbers in front of them.

## 0. Decisions only the owner can make

| Decision | Needed before |
| --- | --- |
| Production API host, its HTTPS address and the offline-grant key pair | Gate A |
| Which branch pilots, and its start date | Gate B |
| How long the pilot runs | Exit review |
| Buying a code-signing certificate (decided 9 Dec 2026: pilot unsigned, sign before rollout) | Rollout to a second branch |

## 1. Gates before the pilot starts

**Gate A: the server is production-ready** (Phase 9 of
[PHASE_6_7_PRODUCTION_HARDENING.md](PHASE_6_7_PRODUCTION_HARDENING.md)):

- [ ] The API and web back office run on the production host over HTTPS, with the API's
      `OFFLINE_AUTHORITY_KEY_ID` / `OFFLINE_AUTHORITY_PRIVATE_KEY` set.
- [ ] A database backup has been **restored** on a scratch database and the app started on it.
- [ ] An upgrade has been rehearsed on a copy of representative data, including the rollback
      steps for the server release.
- [ ] Production email and monitoring (API up, errors, disk) reach the owner.
- [ ] Postgres RLS stays off unless its own rollout gate has passed
      ([RLS_CANARY_RUNBOOK.md](RLS_CANARY_RUNBOOK.md)).

**Gate B: the release is ready**

- [ ] Repository variables `POS_API_BASE_URL`, `POS_OFFLINE_AUTHORITY_KEY_ID`,
      `POS_OFFLINE_AUTHORITY_PUBLIC_KEY` are set; a `pos-v<version>` release was built from them and
      its notes say the offline key is built in.
- [ ] The release was installed over the previous one on a test PC and checked
      (DESKTOP_RELEASE.md, *Releasing a version*), then published, and the API's
      `DESKTOP_RELEASE_*` point at it.
- [ ] T1 items that do not need the branch have evidence: the packaged Windows smoke checks
      (enrollment, sign-in, lock, switch, shift, restart, printing, update, recovery), and the
      restart / reboot / power-cut / clock-rollback tests on a spare PC (section 4, drills 9–10).

**Gate C: the branch is ready**

- [ ] At least **three counters**: two normal online counters and one nominated offline counter
      (T1: "at least two online terminals and one nominated offline seller").
- [ ] Each PC prepared per the runbook section 1: one counter Windows user, separate
      administrator, no remote-control tools, printer installed, UPS on the offline counter.
- [ ] A second internet route for the branch (for example a mobile hotspot) is available, so a
      long outage can be ended rather than waited out.
- [ ] Staff trained: PIN sign-in, shifts and handover, the outage rules, the **paper log** for a
      power cut during an outage, and when to call the manager.
- [ ] A spare PC is available for the replacement drill.

## 2. Timeline

| Phase | Length | What happens |
| --- | --- | --- |
| Set-up | 1–2 days before | Install, enroll, test receipts, every staff member prepares their PIN on each counter they use. Owner authorizes the offline counter; staff activate it. Readiness all green |
| Online only | First week | Branch goes **live** (Settings → Desktop POS). All selling on counters, online. Offline selling exists but no outage is staged. Daily check of shifts, cash and sync |
| Drills | Second week | The planned drills in section 4, at quiet hours, with the owner or support present |
| Normal running | Until the exit review | Real trade, real outages if any. Weekly review of the measurements in section 3 |
| Exit review | — | Section 5 |

There is no web till to fall back to (removed under P7 #53, owner's decision of 10 Dec 2026). If
the counters cannot sell, the branch uses offline selling and the paper log; if they cannot do
their stock work, the owner starts the web fallback (runbook section 3), and the time it was
needed is recorded.

## 3. What is measured

Collected weekly into the evidence log (section 6) from the back office and the counters:

| Measure | Source |
| --- | --- |
| Share of normal trade the offline scope covers: ordinary, non-prescription, non-controlled sales as a share of all sales, by value and count | Sales report, split by item type |
| Snapshot freshness and refresh reliability: how often the offline counter's saved stock was older than 15 minutes when checked, failed renewals | This counter readiness; Settings → Counters |
| Real outages: count, duration, sales made offline, sales on paper, time to drain after reconnect | Counter sync status; paper logs |
| Shift and cash reconciliation: shifts with a variance, size, explained or not | Settings → Counters → Cash by shift |
| Stock cases: opened, time to settle, units involved, cause | Stock cases review |
| Preparation success: staff who could not sign in when needed, and why | Staff reports, readiness |
| Recovery time for each drill and each real incident | Drill records |
| Web POS fallback use: how often, how long, why | Desktop POS audit |
| Updates: versions installed, time to install across counters, failures | Settings → Counters (versions) |

If outage continuity is poor, the fix is better backup connectivity and a scope review with the
owner, **never** quietly allowing offline prescriptions or other excluded operations.

## 4. Drills

Each drill is run once at the branch (or on the spare PC where noted), with the result, times and
anything unexpected written in the evidence log. Each maps to T1 boxes.

| # | Drill | How | Expect |
| --- | --- | --- | --- |
| 1 | **Full branch outage** | Unplug the branch router at a quiet time for 20 minutes | Offline counter sells ordinary items from saved stock; other counters stop new sales; on reconnect the offline counter pauses, uploads, resumes; other counters never paused |
| 2 | **Offline counter only cut off** | Disconnect only the offline counter's network | Same as 1 for that counter; the other counters keep selling online. A unit sold on both sides becomes a stock case, not a deleted sale |
| 3 | **Intermittent connection** | Toggle the offline counter's network every ~30 s for 5 minutes, including during a card payment | No duplicate charge, no lost sale, no restarted outage timer |
| 4 | **Closing time during an outage** | Run drill 1 across the branch's routine closing time | Selling stops at closing time until a prepared manager acknowledges with a reason; mandatory closing (if configured) cannot be overridden |
| 5 | **Card approved, then the app crashes** | During an offline card sale, approve on the card machine, then end the app in Task Manager | On restart the payment is shown for recovery; completing it creates one sale, never a second charge |
| 6 | **Absent cashier** | A manager closes another cashier's shift with their own PIN, a reason and a count | Original cashier and variance kept; incoming cashier opens a separate shift |
| 7 | **Owner web fallback** | Owner starts the fallback for 15 minutes; post one stock adjustment from the web; let it end on its own | Banner on every page, `/pos` still says checkout has moved, start and end audited, the web refuses counter work again by itself |
| 8 | **Off-site approval, on-site execution** | Owner approves a transfer or refund from outside the branch; the branch executes at a counter. Then edit a quantity (needs approval again) and edit only a note (does not) | Separate requester, approver and executor records |
| 9 | **App restart vs Windows restart** (spare PC) | During an outage: restart the app; then restart Windows; then cut the power | App restart: outage continues. Windows restart / power cut: offline selling stops until online, saved sales upload later; paper log used meanwhile |
| 10 | **Clock and disk faults** (spare PC) | Set the Windows clock back an hour during an outage; fill the disk to near full | Changing the Windows clock changes nothing: offline time is the last server-signed time plus uptime, so expiry stays where it was. Readiness warns about disk space before it runs out |
| 11 | **App update** | Publish a patch release; install it on one counter with a sale left unconfirmed, then after confirming it | Update waits and says why; then backs up and installs; Windows asks for the administrator; counter reopens on the new version |
| 12 | **Restore from backup** (spare PC) | Enroll the spare PC, sell, then damage or remove its data folder and restart | Restore offered; after restore, PINs prepared again; offline selling waits for the owner's acknowledgement |
| 13 | **Replace the offline counter** (spare PC) | Treat the offline counter as lost: enroll the spare PC, revoke the old enrollment, wait out the grant, sign off the missing journal, authorize and activate | New PC sells online at once; offline only after the sign-off; old PC cannot sell offline after its grant expired |

## 5. Exit review and what follows

At the end of the agreed period the owner reviews the evidence log and decides:

- **Go:** offline counters at more branches. Before the second branch goes live, the installer
  is signed (owner decision of 9 Dec 2026).
- **Change first:** issues found become bug issues linked from T1 (not new boxes in a dev epic),
  fixed, and re-checked at the pilot branch.
- **Stop:** the branch goes back to *not live* in Settings → Desktop POS; its stock work can be
  posted from the web again. Selling stays on the counters: the web till is gone.

**The web POS code was removed** under P7 #53 (from W2 #64). It was planned for after the pilot;
on 10 Dec 2026 the owner asked for it to be done straight away. `apps/web/src/app/(app)/pos` now
holds only the "Checkout has moved" page; its hooks, constants and the web uses of `POS_ROLES`
are gone, and the `/sales/pos/*` API the desktop uses is kept.

## 6. Evidence log

One entry per drill, incident and weekly measurement, kept as comments on T1 #275 (or a linked
document), so each T1 box can point at its evidence.

```
Date / time:
Branch, counter(s), app version:
Drill # or incident:
People present:
What was done:
What happened (times, screenshots, sale / shift / case numbers):
Matches the expectation? If not, bug issue #:
Recovery time:
T1 box(es) this supports:
```
