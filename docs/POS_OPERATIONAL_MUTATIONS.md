# P0 operational mutation inventory

P1 implementation tracking: [first MR and remaining delivery](POS_P1_IMPLEMENTATION.md).
The API now has an explicit route-profile registry and reviewed internal-entry inventory;
its tests check coverage and conditional effects. These declarations are not installed guards.
Stocktake and held-request approval now record authorization without stock effects; their
separate posting routes remain physical. Product import now has management staging/replacement
and catalog undo, with separate physical stock posting and legacy stock undo. No route is classified mixed:
`/products/import/confirm` resolves `legacyStockPosting` (stock-bearing file at a not-live
branch) and is management-only otherwise, since live/fallback imports always stage. The web uses
the management `/stage` path outside known not-live branches. Direct adjustments are physical
(`stock`) and refuse write-offs that need approval; the remote `adjustment-requests` route
records them for approval without moving stock.

Baseline: develop `4a2fa3a`, 2026-10-19, with 166 unsafe routes. The current inventory has
203, including the two pharmacist-registration routes, the write-off request route, held-workflow splits, rollout/hours, four import-split routes, counter policy,
counter alerts, the two signed terminal-command routes, the four D13 assignment routes and the
five P6 prepared-receipt routes, four refund-request routes and three supplier-payment
evidence routes. Evidence upload is `attachment`, unused-proof revocation is `management`,
and explicit evidence-backed recording is conditional `supplier_payment`. The provider accepts
only bank-transfer/cheque/card material on the new recording route; cash/other and legacy
payment/void routes retain their existing behavior until coordinated caller migration.
Exact methods, paths and source files are
recorded in [POS_MUTATION_ROUTES.json](POS_MUTATION_ROUTES.json).
The inventory includes non-operational mutations to make exclusions explicit. P0 classifies
future enforcement; existing routes are not protected by the new terminal boundary yet.
Revised 2026-10-21: Shafeek approved remote online management/authorization with local
physical execution, superseding D10's blanket desktop-only restriction. Offline capability
creates no stock reservation. Runtime enforcement remains P1/P2/P6 work.
Refined 2026-10-27 by web decisions D-W1 (owner web-POS fallback), D-W2 (opening stock) and D-W3
(stocktake count entry); see [POS_V1_REVIEW.md](POS_V1_REVIEW.md). They apply to branches whose
desktop POS is live. D-W3 needs one future classification change, noted on the `stocktakes/*`
row; the route registry is unchanged for now.

`node scripts/pos/check-mutation-inventory.mjs` detects route additions/removals in CI.
After reviewing any change, regenerate with `--write` and update this classification. The scanner
understands current literal Nest route decorators, including multiple controllers in one file;
it fails on unsupported decorator shapes. It is not a service-write analyzer. Service/background
changes still require the review below, including new mutations disguised behind GET endpoints.

## Required boundary by route family

Classify the complete server-side effects of each action, not whole route prefixes or HTTP
methods. Online remote management uses existing authenticated branch/role permissions.
Physical stock, branch cash, executed refunds and clinical dispensing require an enrolled
locally attended terminal with current staff/branch/clinical authority, including for owners.
Remote desktop sessions may manage/approve; they may not perform local physical execution.
Revised D13 assignment authorization may be remote online; activation remains signed,
online/local on the exact enrolled target with separate authorization, D11 clearance and audit.

Mixed handlers that both approve and physically post must be split. Until split they inherit
local execution restrictions. Remote approval can create normal business reservations or
commercial commitments; it cannot automatically post on-hand stock, cash or an executed refund.
The sale/shift journal, revised D8 bounded business-hours acknowledgement, prepared-manager
assisted close and nonfinancial support records are explicit narrow offline protocols. General
offline approvals, refunds/voids and stock operations remain blocked.

| Exact route family (prefix under `/api/v1`) | Classification and consequence |
| --- | --- |
| `sales/checkout`, `sales/:id/void`, `sales/:id/refund` | Local checkout/executed void or refund. Add separate online remote return/refund preparation/authorization; keep original-sale limits. P6: `sales/:id/refund-requests` (prepare) and `sales/refund-requests/:id/approve` / `cancel` are `management` and move nothing; `sales/refund-requests/:id/execute` is the counter's `refund` (signed operation), sharing the till refund's lock/plan/apply steps. Offline sale uses its distinct signed journal protocol. D-W1: while an owner-started, time-limited and audited web-POS fallback is active at one live branch, browser checkout there works as before desktop POS, and its sales are labelled fallback sales. SH1 #530: `sales/:id/notes` (a note on a finished sale) is `management` and `sales/:id/receipt-reprints` (a counter recording that it printed the receipt again) is `local_record`; neither moves a sale, stock or cash. `sales/:id/void-approvals` (a manager approving a void with their PIN at the counter) is `management` and moves nothing; the counter's signed `sales/:id/void` spends it, in the seller's own open shift only. |
| `sales/holds`, `sales/holds/:id`, `sales/holds/:id/recall` | Local POS cart writes/recall tied to till/session; current holds reserve no stock and are not a snapshot/journal. |
| `sales/pos/me/pos-pin`, `sales/pos/me/pos-pin/clear` | Staff credential administration; online authenticated self-service, not sale approval. No offline credential changes. |
| Future signed offline `shift_open` / `shift_close` commands | Approved D7b lifecycle exception on the nominated terminal's same till: local cash-count handover and new shift, prepared staff only. Not existing HTTP routes; sync them in the same durable command sequence as sales. No stock/outage/expiry reset; D9 adds no sale-count/value caps. |
| `inventory/*` | Online remote adjustment requests (`adjustment-requests`)/review/approve/reject. Local actual counts/condition confirmation and stock posting (direct `adjustments`, also a signed command), expiry confirmation, quarantine/release (**signed** `batches/:id/quarantine` and `release-quarantine`, P6 #173). Held accept authorizes exact material; the separate signed held post executes stock. |
| `transfers/*` | Online remote draft/review/approve/reject/cancel and ordinary reservation/release. Local source dispatch and destination receiving, each with its branch authority. No new offline reservations. P6 split: `approve` issues exact `transfer.ship` evidence and reserves (`reservation`); `ship` is the source post pinned to that approval and `receive` the destination post pinned to the dispatch (both `stock`, both signed operations). P6 #52 decision 2: `close-short` is a manager's web decision (`management`) about units still on the way: never left the source (back into the source batch, sending branch only) or lost in transit (written off as lost at the source). |
| `stock-requests`, `stock-requests/:id/cancel`, `stock-requests/:id/decline` | UI1 #205 Phase 4 "Request transfer": online remote only, no stock, reservation or money effect. A branch asks another for a product (`transfers.manage`), the asking branch cancels, the branch asked declines with a reason. Sending is an ordinary `POST /transfers` with `stockRequestId`, which keeps the transfer rules above (approval, reservation, counter dispatch). Not a counter route; nothing offline. |
| `counter-work/mismatches`, `counter-work/mismatches/:id/dismiss` | P6 #52 decision 1, both `management`. The counter's "something doesn't match" note moves nothing; it holds the approval it names (deliveries, transfers out) until a corrected version is approved or the approver dismisses it on the web. A transfer in is never held. |
| `stocktakes/*` | Online remote planning/scheduling/review/recount request/approval. Local physical count capture/confirmation and post/complete, including legacy completion. Stocktake approval now persists exact management evidence only; `post` applies stock/quarantine and completes. Preserve event timing to avoid double counting offline sales. D-W3: `start`, `submit` and `complete` stay `local_record` and `post` stays `stock`; W5 #67 made all four signed counter operations, and the browser routes for the first three refuse at a live branch (`TERMINAL_REQUIRED`). While a count is open, the counter, phones and the web enter attributed count lines: `PATCH :id/lines` is `count_entry` (an attributed draft entry, no stock effect). |
| `returns/*` | Online remote supplier-return preparation/review/approval/rejection and commercial credit records. Local actual goods departure and stock posting. Customer return inspection/disposition and refund execution remain local sales workflows. P6: `approve` (and a self-approving create/submit) records exact `goods_return.complete` evidence only; `complete` is pinned to the latest approval and is the physical step (stock out + debit note), also a signed command. |
| `purchasing/*` | Online remote PO drafts/edit/issue/review/approve/reject, invoices/debit notes and bank-payment records with evidence. Local receipt/batch/quantity/condition confirmation, held-delivery receipt posting and branch cash payout. Held prepare/accept are management-only; held post is physical. P6 prepared receipts: `purchase-orders/:id/prepared-receipts`, `prepared-receipts/:id` (PATCH), `/approve` and `/cancel` are `management`; `prepared-receipts/:id/post` is `stock` (also a signed command). P6 #174 supplier cash payouts: `cash-payouts` (prepare), `cash-payouts/:id/approve` and `/cancel` are `management` and move no money; `cash-payouts/:id/execute` is branch cash (`supplier_payment`, signed operation, `suppliers.pay`, till cash out). Execute refuses when expected drawer cash is below the payout (`INSUFFICIENT_DRAWER_CASH`). #294: at a live branch outside a fallback the legacy `payments` route (and the supplier page's `suppliers/invoices/:id/payments`) refuses cash and other (`TERMINAL_REQUIRED`) and bank, cheque and card without a document (`PAYMENT_EVIDENCE_REQUIRED`, use `payments/evidenced`). Direct `purchase-orders/receive` stays the approval-optional local `stock` path; it, held posting and `hold-delivery` refuse while any prepared receipt is open (draft or approved). |
| `suppliers/*` | Online remote supplier/master/price management. Legacy invoice payments use the same evidence/authority rules: bank-payment record remote, actual branch cash local. |
| `products/*` | Online remote catalog/prices/eligibility/categories/tags/aliases/NMRA/barcode and catalog-only import/analyze/preview/selection. Import confirm/undo creating/removing batches or stock requires local execution; split mixed jobs. Preserve historical snapshot identities. D-W2 (live branches): an import's stock rows may be staged remotely as a no-effect draft; posting them is the local step. PD1 #559: `products/barcodes/unknown` (a counter reporting a code no product has) is `local_record`; it adds a line to the catalog work list and moves nothing. |
| `catalog-tasks/*` | Online remote catalog refresh/apply/dismiss/reopen, including bulk safe apply, with permissions and provenance. A stock-bearing side effect requires local execution. |
| `customers/*`, `prescriptions` | Online remote administrative customer contact editing with existing permissions/privacy. Prescription clinical verification, qualified sign-off and dispensing remain local and online; administrative permission is not clinical authority. `POST prescriptions` is `clinical` and a signed terminal command: the session's staff member must hold a current SLMC registration, or a registered pharmacist co-signs with their PIN (`POST terminal-commands/pharmacist-cosigns`); the registration relied on, and whose it is, are recorded in the command provenance. `prescriptions/:id/check` (a pharmacist's check of a recorded one) is `clinical` and signed the same way. `prescriptions/:id/correct`, `/cancel` and `/customer` are `management`: they move no stock or money and never stand in for a check, which a correction clears. `prescriptions/:id/notes` (a note for the team) is `management` and changes nothing the pharmacist checked. |
| `customers/:customerId/loyalty/*`, `loyalty/settings` | C1 #397, all `management`: online remote membership (enrol with consent, leave), points corrections with a reason, the owner's hand-set tier and Settings › Customer loyalty. None moves stock or cash. Enrol is also a counter route. Spending points is a checkout tender (phase 3b), at an enrolled online counter only. |
| `customers/:customerId/loyalty/redemption-codes`, `…/:codeId/verify` | C1 #397 phase 3b, `local_record`: the member's SMS code for spending points, sent and checked at an enrolled online counter and bound to that counter's staff session. Records only: points leave in the checkout that uses the code (`loyalty_points` tender), and a refund puts them back as points, never cash. |
| `customers/:id/payments`, `…/payments/:paymentId/void`, `customers/:id/credit` | Customer payments against credit, conditional `customer_payment`: card and mobile wallet are online remote records; cash is branch cash. At a live branch the browser routes refuse cash, and reversing a cash payment, with `TERMINAL_REQUIRED`; the counter takes cash into the signer's open shift drawer, and hands a reversed cash payment back out of it, by signed command (`customers.collect_payment`, `customers.void_payment`). `customers/:id/credit` (credit allowed and limit) is `management` and moves nothing. A payment above what is owed is refused; a retried `requestId` records once. |
| `admin/*`, `staff-invitations/*` | Online identity/access administration; remote management allowed with existing permissions. Changes invalidate sessions/grants according to revocation policy; cannot retroactively undo disconnected sales. `admin/pharmacist-registrations` (record, revoke) is owner-only `identity`: it records qualification evidence that clinical execution checks, and dispenses nothing. |
| `auth/*` | Authentication/self-profile/password/avatar/session management, allowed online from permitted clients; never confers terminal authority by itself. OB1 D2: `auth/practice` (create, reset, delete: owner-only `management`; enter, leave: `identity`) makes a separate sample workspace and swaps the session into and out of it. Its sample opening stock goes through `StockService` into the practice tenant only and never touches the real pharmacy. |
| `tenant/*` | Online remote tenant/branch/settings management. Settings version future grants, never rewrite signed historical grants or rebind enrolled identity. Revised D13 separates remote online assignment authorization from exact-target local online activation. W1: `branches/:branchId/pos-rollout/live` and `/fallback` (POST and DELETE) are the owner-only desktop POS switch and web-POS fallback (D-W1, D-W7), classified `management`; going live is refused until the go-live checklist passes. |
| `onboarding/*`, `setup/readiness/*`, `setup/first-steps/*`, `data-import/*`, `setup/go-live` | Online setup/configuration; existing permission checks retained. Must not add stock/dispensing operations under this exemption. D-W2 (live branches): opening stock is staged as a no-effect draft; confirming and posting it is local (`setup/readiness/confirm` for `opening_inventory` already requires a local terminal). New staging routes must be inventoried as management, and their posting routes as stock. OB1 D3: `setup/go-live` re-runs the go-live check and then calls the same owner-only desktop POS switch as `branches/:branchId/pos-rollout/live`, which keeps its own counter checks. |
| `analytics/branch-monthly-targets`, `dashboard/layout`, `dashboard/work/:itemId/assignment`, `dashboard/work/:itemId/priority`, `dashboard/work/:itemId/escalate`, `dashboard/work/:itemId/snooze`, `dashboard/work/todos`, `dashboard/work/todos/:id`, `dashboard/work/routines`, `dashboard/work/routines/:id`, `dashboard/work/:itemId/done` | Non-operational planning/personalization and daily-work queue coordination (`management`; snooze is `personalization`); remote writes allowed with existing permissions (`tenant.management` plus branch owner/manager for assignment/priority; anyone who can see the task for escalate and for their own snooze; phone Work phase 4: anyone for their own to-do, owners/managers for another person's to-do and for routines, and Mark done for a to-do or routine run the caller's own Work list shows). No stock, money, or source-document approval effects. |
| `notifications/*` | Non-operational user state/preferences; remote writes allowed. Acting on an alert still invokes an operational endpoint. M2 #398: `notifications/devices` (POST, DELETE) registers and removes a phone's push token, phone sessions only; it moves no stock or money. |
| `owner/approval-cover`, `owner/approval-cover/:id/end` | Phone plan Phase 3: an owner names a manager to approve their own requests at chosen branches for a set time, and ends it early. Online access administration (owners with `tenant.approval_rules`), audited; it moves no stock or money. Each approval it allows still goes through that request's own protected route and the existing approval checks. |
| `uploads/image` | Attachment storage only; remote allowed with current restrictions. Linking an upload to an operational record still requires its protected route. |

Approval evidence must bind exact tenant/branch/material-document version/content and action.
Administrative notes use separate metadata revisions; approved partial-execution counters must
not rewrite original approved material content. Never hide quantity/amount changes in metadata.
Material changes require fresh approval. Keep requester, approver and executor separately,
preserve existing self-approval policy, and allow an authorized on-site approver to execute
where permitted. Resolve and revalidate evidence transactionally, with domain quantity/refund
limits and idempotency. See [the normative D10 matrix](POS_V1_CONTRACT.md#revised-d10-remote-management-local-physical-execution).

## Internal writers, workers and alternate entry points

| Source | Required follow-up |
| --- | --- |
| `sales/sales.service.ts`, `sales/held-sales.service.ts`, `sales/pharmacist-approval.service.ts` | Bind actor, enrollment/session, command and approval evidence throughout checkout, cart recall, void and refund. Same authority in service calls, not just controllers. |
| `inventory/stock/stock.service.ts` | Single ordinary stock writer; retain sorted batch locks and current availability checks. Snapshot generation/refresh must not reserve stock. Proposed sync posts through this service or persists an explicit stock discrepancy, never bypasses checks to hide a shortage. Existing `scripts/check-stock-writes.mjs` remains required. |
| `transfers/transfers.service.ts` | `reserve`, `releaseReservations`, `consumeReservations`, ship and receive keep their existing business reservations. Preserve source/audit history for snapshot reconciliation. `dispatchInTransaction` / `receiveInTransaction` are the only dispatch/receipt cores, shared by the browser routes and the signed adapters. |
| `inventory/inventory.service.ts`, `returns/returns.service.ts`, `purchasing/purchasing.service.ts` | Adjustments, quarantine, goods receipts/free goods, returns and holds respect normal availability. Snapshot-era differences become reconciliation evidence. Audit requester, approver and executor separately; remote authorization cannot implicitly execute physical effects. |
| `stocktakes/stocktakes.service.ts`, `inventory/stock/stock-balance.ts` | `allowReservedShortfall` still concerns existing business reservations. A count taken during disconnection must be compared with offline sales and their times to avoid counting the same physical change twice. |
| `product-import/product-import.service.ts` | Import creates products, batches and stock via StockService; catalog-only stages permit remote management; stock-bearing confirm and undo require local execution authority. Undo directly deletes stock-ledger rows and eligible batches/products. Outstanding journal/snapshot references require retained identities/tombstones or explicit review so later offline sales remain interpretable. |
| `product-import/import-job-runner.ts`, `product-import/product-import-jobs.ts` | Async work outlives HTTP request. Persist initiating staff/branch/command and approval provenance, plus device/session for stock-bearing execution. Revalidate complete effect authority before commits; remote catalog jobs cannot acquire stock-posting authority. Record job/command linkage. Startup/interval stale-job sweeps and heartbeats update job status only; must never repost stock or discard offline journals. No Bull/Redis queue is currently used here. D-W2 staging of stock rows must write nothing through StockService; only the later local post does. **Done (MR 6):** `product_import` persists `initiated_via`/token version/branch/permission and every worker write transaction revalidates it through `WorkerAuthority`; legacy rows are never written by a worker. |
| `nmra/*`, `products/*`, `catalog-tasks/*` services | Registry/barcode merges, bulk catalog changes and automated task actions cannot rewrite signed historical snapshot eligibility/pricing or mutate stock without authorized context. Current online catalog may change normally; sync must preserve historical evidence. **MR 6:** the in-memory NMRA job audits its initiator at start and revalidates `nmra.import` inside every write transaction (product chunks and each taxonomy/tag/alias batch). |
| `purchasing/ledger/*`, `suppliers/*` services | Trace both payment paths and debit-note/invoice mutations. Evidence-backed bank-payment recording may be remote; actual drawer cash requires local execution. Internal calls inherit these rules. |
| `inventory/stock/stock-projection.ts`, Prisma seeds and migrations | Projection repair, reservation backfill and seed synchronization are maintenance-only. Require explicit maintenance context; preserve offline journals, receipts, snapshot references and open discrepancy cases during repair. **MR 6:** `scripts/check-maintenance-entrypoints.mjs` (part of `npm run lint -w api`) fails if anything under `src/` imports these modules; only seeds, scripts and tests may. |
| `apps/api/scripts/*`, repository maintenance scripts | Reconciliation tooling is read-only unless explicitly a migration/seed. New direct writes must be inventoried and reviewed as maintenance operations. |
| `apps/mobile/App.tsx` | Current mobile app is a display shell, with no operational calls. Bearer-auth API access is still a possible alternate path: P1 must allow authorized online management and deny physical execution without verified local context, regardless of claimed client headers. |
| `apps/web` API proxy/callers | Existing browser operational UI uses the same API routes. P1/P6 retain remote management/catalog editing and approvals, add version/status/actor feedback, and hand physical execution to the local desktop. API checks remain authoritative; split mixed handlers before exposing remote approvals. |
| `apps/pos-desktop/src/shared/ipc-contract.ts` | Current bridge exposes readiness/API probe/printer/test receipt, no checkout. Future IPC commands validate strict inputs; signing/authority remain in main, not preload/renderer. |

Search performed: all controllers and `setInterval`, `setTimeout`, `Cron`, `Processor` uses
under API source, plus StockService call sites and mobile shell. The import runner is the
current scheduled/background write path found. This is a baseline audit, not a promise that
future workers or GET side effects are automatically covered by the route scanner.

## Additional entry points required by the readiness amendment

These are future protocol requirements, not additions to the 166 existing-route baseline.
Inventory actual routes when P1/P2/P5/P6 introduce them; do not claim the route scanner verifies effects.

| Action | Boundary |
| --- | --- |
| Assignment authorization / activation | Remote authenticated owner/delegated-manager online request versus signed local online target confirmation; no grant on authorization alone |
| Business-hours acknowledgement | Prepared manager, own PIN, signed bounded evidence tied to grant/outage; mandatory restrictions and expiry cannot be overridden |
| Assisted absent-cashier shift close | Prepared manager's explicit capability and reason, original cashier/session retained with counting actor and variance |
| Sale incident / payment-attempt evidence sync | Signed append-only evidence, idempotent record ID/digest, no stock/refund/cash mutation; online manager recovery for corrections. Intake and held persistence: `OfflineSupportRecords` (P1, no route yet) |
| Stock discrepancy settlement | Remote review/authorization with exact count/timeline linkage; local physical execution and exactly-once movement/existing-settlement accounting |

See [POS_V1_OPERATIONAL_READINESS.md](POS_V1_OPERATIONAL_READINESS.md) for scenarios, trust
boundaries, readiness feedback and release evidence. Worker/internal writers inherit these rules.

## W7 counter alert settings

`PUT /tenant/settings/counter-alerts` is `management`: tenant-wide alert types and recipient
roles, versioned and audited together, with no stock/cash/grant effects and no delivery.

## W7 branch counter policy

`PUT /tenant/branches/:branchId/counter-policy` is `management`: it stores versioned branch
preferences only, with no stock/cash/grant/nomination effects. Tenant and exact branch settings
authority are enforced separately from the selected header branch; update and audit commit
together. It does not activate the terminal boundary or offline trading.

## UI1 pharmacy brand

`PUT /tenant/appearance` is `management`: the owner-only pharmacy brand (accent, sidebar and
status colours, counter theme default and lock), versioned and audited together. It has no
stock/cash/grant/nomination effects and changes only how pages and receipts are drawn.

## UI1 quick keys

`PUT /tenant/branches/:branchId/quick-keys` is `management`: the branch's ordered list of up to
six products the counter's Sell page puts on Ctrl + 1–6, versioned (the save names the version
it loaded) and audited together. It has no stock/cash/grant/nomination effects; counters only
read the list with the POS catalog.

## P1 offline-counter assignment (revised D13)

Four routes, all `management`: `POST /terminals/offline-assignment/delegations`,
`…/delegations/:delegationId/revoke`, `…/authorizations` and
`…/authorizations/:authorizationId/revoke`. They record owner delegation and online assignment
authorization only — no nomination, grant, stock or cash effect, no terminal proof. Activation on
the exact target is a separate local signed step: `…/activate/challenge` is `identity` (issues a
challenge) and `…/activate` is `local_record` (signed, attended, on the exact target; writes the
nomination, no grant). Contract: [API_CONTRACT.md](API_CONTRACT.md).

## P2 desktop enrollment and staff sessions

`POST /terminals/counters`, `PATCH /terminals/counters/:registerId` (rename, stop or resume using) and
`DELETE /terminals/counters/:registerId` (only a counter nobody has used) are `management`: they change what
the branch calls its tills, never stock, money or a sale, and are audited. The other fifteen routes are `identity`:
enrollment challenge/code-challenge/finish, enrollment code issue/revoke, revoke, retire,
attendance proofs, staff-session challenge/finish/end, the caller's own PIN set/prepare, and PIN
sign-in's challenge and finish (`POST /terminals/pin-sessions/challenge`, `POST /terminals/pin-sessions`,
D-W5).
`POST /terminals/sessions/:workSessionId/test-receipt` is `local_record` (go-live evidence recorded
at the counter). `POST /terminals/sessions/:workSessionId/check-in` (W6 #68 Phase B) is
`local_record` too: the counter's once-a-minute last-seen and app version on its own open session,
telemetry that moves no stock, money or grant and is never evidence. `POST /sales/checkout/resolve` is `local_record`: someone at the counter looks up
an earlier checkout from it and, when nothing landed, seals that key; it posts no sale. They
bind or remove a device or staff identity and move no stock, cash or grant. Contract:
[API_CONTRACT.md](API_CONTRACT.md#desktop-enrollment-and-staff-sessions-p2).

## P2b till shifts

`POST /terminals/sessions/:workSessionId/shifts` (open) and
`POST /terminals/sessions/:workSessionId/shifts/:shiftId/close` are `local_record`: counted cash
recorded at the counter on the caller's own staff session, D7b's online form. They move no stock
and no cash of their own. Sales, refunds and payouts attach to the open shift inside their own
operations. Contract: [API_CONTRACT.md](API_CONTRACT.md#till-shifts-p2b-103).

## P5 offline journal intake

`POST /terminals/offline-journal/sync` is `checkout`, never clinical (D2 keeps prescription and
controlled lines out of the snapshot). It uploads the nominated counter's device-signed journal:
each accepted `ordinary_sale` is a sale that already happened at the enrolled counter, with its
stock effect posted or (approved D1) held by a discrepancy case and batch block, and its cash on
the replayed shift; `shift_open` / `shift_close` replay D7b's offline shift records. A revoked or
retired counter may upload to recover old evidence, which is kept for review and writes no
effect. Contract: [API_CONTRACT.md](API_CONTRACT.md#offline-journal-sync-p5-51).

## P5 offline journal recovery (D11)

`POST /terminals/offline-journal/recovery/chain`, `…/report`, `…/status` and
`…/:recoveryId/complete` are `local_record`: a counter whose journal is not the server's reads
the accepted chain back, reports the difference with its unmatched entries as device-signed
evidence, and confirms it applied an approved recovery. None posts a sale, moves stock or cash,
or issues a grant; unmatched entries are evidence only. `POST /offline-journal-recoveries/:id/approve`,
`POST /offline-journal-recoveries/:id/close` and `POST /offline-journal-recoveries/missing-journal`
are `management`: an owner or delegated manager approves a recovery, closes one that will never
complete, or signs off the offline counter's journal so another counter can be activated, from
anywhere; none changes a counter. Contract:
[API_CONTRACT.md](API_CONTRACT.md#offline-journal-recovery-p5-51-d11).

## P5 refused offline journal entries

`POST /offline-journal-reviews/:id/settlements`, `settlements/:id/approve` and
`settlements/:id/cancel` are `management`: a manager decides, from anywhere, whether a journal
entry the server rejected is recorded as it happened or not honoured, and approving it exactly
settles it. Nothing moves stock: a recorded sale waits on an offline stock case, resolved at the
counter below, and a not-honoured card sale's payments are kept as collected, not sold. Prepare
takes an `Idempotency-Key`. Contract:
[API_CONTRACT.md](API_CONTRACT.md#refused-offline-journal-entries-p5-51-slice-4).

## P5 counter store restore

`POST /terminals/offline-journal/restore/report` and `…/status` are `local_record`: a counter
that restored its encrypted store from one of its own backups reports the restore, device-signed,
and asks whether it was acknowledged. Neither accepts a journal entry, moves stock or cash, or
issues a grant. `POST /offline-counter-restores/:id/acknowledge` is `management`: an owner or
delegated manager acknowledges the restore after checking receipts, cash and stock since the
backup, from anywhere; until then the counter is issued no offline authority. Contract:
[API_CONTRACT.md](API_CONTRACT.md#counter-store-restore-p5-51).

## P5 offline stock case resolution

`POST /offline-stock-cases/:id/resolutions`, `resolutions/:id/approve` and `resolutions/:id/cancel`
are `management`: a manager prepares, exactly approves or cancels a resolution plan from anywhere,
and nothing moves. `POST /offline-stock-cases/resolutions/:id/execute` is `stock`: it is the
route the signed operation names, and the browser handler always refuses `TERMINAL_REQUIRED`;
the count, correction and posting run only through `POST /terminal-commands/execute` at the
enrolled counter, with the plan's exact approval. Contract:
[API_CONTRACT.md](API_CONTRACT.md#offline-stock-case-resolution-p5-51).

## P1 signed terminal commands

`POST /terminal-commands/prepare` is classified `identity`: it issues a single-use command
challenge for an authorized staff session and has no business effect.
`POST /terminal-commands/pharmacist-cosigns` is classified `identity`: it checks a registered
pharmacist's PIN and binds their co-sign to one clinical command at this counter session (P1 #47).
It moves nothing itself; the signed prescription that spends it is `clinical` on its own route.
`POST /terminal-commands/execute` is classified `stock`. It runs only the closed v1
signed-operation registry:

- stocktake post;
- held adjustment post;
- held delivery post;
- import stock post;
- import undo-stock;
- prepared receipt post (P6);
- supplier return complete (P6);
- direct adjustment (P1: increases need `inventory.manage`, write-offs `inventory.write_off`;
  a write-off that needs approval is refused, never held).

Each of these remains classified as `stock` on its own route. Execution reuses those routes'
domain cores and StockService, and commits effects, audit and the original-result receipt
together. Adding an operation to the registry needs the same classification review as a new
route. The production attendance provider still denies every command, so these routes do
not activate the terminal boundary. (The hours provider is real since MR 7; these back-room stock
operations are reviewed as not selling-time restricted.) Contract: [API_CONTRACT.md](API_CONTRACT.md).
