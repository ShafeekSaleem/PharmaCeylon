# P1 delivery plan and implementation progress

Baseline: merged P0 amendments through PR #56 (`b317edf`), 2026-10-22.
Epic: [#47](https://github.com/ShafeekSaleem/PharmaCeylon/issues/47).
The approved [contract](POS_V1_CONTRACT.md) and [readiness scenarios](POS_V1_OPERATIONAL_READINESS.md)
remain normative. This document tracks implementation, not a new policy approval round.

## MR 1: action classification and persistence foundation

- `apps/api/src/security/mutation-actions.ts` explicitly maps all 166 inventoried unsafe
  route templates to server-owned action profiles. `classifyMutation` rejects unknown routes
  and methods; it does not infer authority from a route prefix or a client-supplied action.
- `operation-classification.ts` returns effects, local-terminal requirements and mixed-handler
  split markers. Conditional checkout, cash/refund, supplier payment and readiness actions
  require resolved facts; missing facts fail closed. These are internal inputs for future
  verified domain adapters, **not trusted request-body booleans**. Payment adapters must not
  map every noncash method to “bank”: cheque/card/other need explicit evidence/semantics before
  using the bank-record path. Voids resolve the persisted original payment.
- Local cart/count/condition/receipt confirmations can require a local terminal without
  immediately posting a ledger movement. Consumers must check `requiresLocalTerminal` as
  well as the effects. Identity/personalization/attachment profiles preserve existing
  authentication and public-route semantics; they confer no terminal authority.
- `internal-operation-actions.ts` records reviewed service, worker and maintenance entry
  points, including differences between methods in the same service. It is a manual review
  inventory, not a call-graph analyzer or an installed service boundary.
- Three central Prisma models: `OperationalTerminal`, `TerminalEnrollment` and
  `TerminalCommandReceipt`. P2 must reuse these rather than introduce another device registry.

### Persistence invariants

The terminal belongs to one tenant/branch for its lifetime. Moving a device creates a new
branch enrollment under a new branch-scoped terminal identity; never rewrite historical
identity. Enrollment stores a public Ed25519 key as 32 lowercase hex-encoded bytes and a key
identifier, not a private key. Revocation retains the key and its history. Key rotation creates
a new enrollment and must first pass future journal/replacement recovery checks; this schema
does not authorize resetting an offline journal by rotating a key.

Composite foreign keys bind the complete tenant/branch/terminal/enrollment/key chain. A partial
unique index permits one active key per terminal. This **does not** nominate an offline seller:
multiple online terminals per branch are valid; D13 nomination/grant and D11 replacement
clearance are subsequent implementation. Enrollment/retirement workflows must also reject
new use of retired terminals and validate current staff authority.

Final command receipts retain original command, digest, result and actor. Unique identities
are tenant + enrollment + command ID and, when offline, tenant + enrollment + sequence.
Online receipts have no offline sequence. Sequences are positive safe integers and never
reset within an enrollment. Receipts are append-only; enrollment identity and revocation
cannot be overwritten or deleted through ordinary database writes. Follow-up resolution
records must preserve the original receipt, not rewrite what was originally returned.

This table is not an in-flight claim, held support-evidence inbox or grant/snapshot store.
The later executor must validate the signed envelope and canonical digest, acquire authority
and business locks, and write effects, audit and final receipt in one transaction. On unique
conflict it must fetch the original scoped receipt and compare the full identity/digest before
replaying the result; the database constraint alone does not implement exactly-once execution.
Historical storage after revocation is intentionally possible for reconciliation; it does not
authorize new operations with a revoked key. Existing user-scoped idempotency stays unchanged
until command integration is implemented. No register/till/session schema is invented here;
their trusted binding and persistence are part of MR 2/P2 integration.

The migration is additive, does not backfill or rewrite stock, and stages disabled tenant RLS
policies consistently with the existing inventory. Migration-only checks/triggers and the
active-key partial index must be preserved by subsequent migrations.

### Validation and rollout boundary

Unit tests compare the explicit registry with the route inventory and exercise remote
management, reservations, physical execution, mixed handlers, conditional effects and unknown
actions. The existing route scanner independently compares inventory against controllers.
Database tests apply the real migration history and exercise scope constraints, key rotation,
immutable history, concurrent command uniqueness, sequence uniqueness and receipt/audit
transaction rollback. CI runs both suites and the existing stock/tenant checks.

**MR 1 does not install guards, endpoints or service enforcement.** Existing checkout and web
operations behave as before. No claim of verified attendance, signature validation, business
exactly-once execution or completed P1 acceptance follows from merging this foundation.

## MR 2: terminal trust services and signed challenges

Builds on merged [MR #57](https://github.com/ShafeekSaleem/PharmaCeylon/pull/57).
`TerminalTrustService` supplies backend counter creation, enrollment, staff authorization,
command preparation/verification, session deauthorization, key revocation and terminal retirement.
`TerminalsModule` exports these services; it exposes no HTTP endpoints and does not change
existing checkout or browser behavior.

### Trusted identity and protocol

- `TerminalCounter` supplies server-generated register and drawer identities, scoped to one
  branch. Only one nonretired terminal can occupy a counter. Counter bindings are immutable;
  legacy unbound registry rows cannot pass verification.
- Enrollment uses a server-created two-minute challenge, candidate Ed25519 key possession
  and independent local-attendance verification. Subsequent signatures use the pinned public
  key in the central enrollment, never a public key supplied with an operational command.
- `TerminalStaffSession` binds the authenticated staff member and token version to the exact
  enrollment/register/drawer. Live account, membership, branch assignment and permission
  checks read the database rather than cached role claims. Identity-session authorization is
  available to branch staff; each operation separately requires its server-selected permission.
- `TerminalChallenge` retains the exact server-issued payload digest, actor, purpose, expiry
  and single-use nonce hash. Runtime parsing rejects unknown fields, malformed signatures,
  coercion, excessive payloads and altered identity/body/evidence. Shared enrollment/session
  types are additive; their two-minute challenges are unrelated to the 24-hour offline grant.
- Registry administration uses the existing `tenant.management` permission. This grants no
  D13 offline nomination or delegation. Retirement releases a counter for online replacement;
  it does not establish D11 journal recovery or old offline-grant expiry/disablement.

The counter/drawer records hold no cash balance. Staff authorization is a terminal identity
binding, **not a posted financial shift**. P2/P4 must bind actual shift opening, closing and
handover records before operational checkout uses these identities.

### Transaction and P2 integration boundary

Every service call takes the caller's Prisma transaction. Verification locks the enrollment
against revocation/session closure, rechecks current session state and consumes the nonce in
that transaction. Command/session flows re-read live actor authority after acquiring the
enrollment lock, so a logout or permission removal committed during the wait cannot authorize
the operation. Session deauthorization, revocation and retirement use the same ordering.
Callers use PostgreSQL's default READ COMMITTED isolation for these fresh post-lock reads;
a repeatable snapshot must not be substituted for current authorization.
Enrollment, revocation and session success audits share their writes.
Business adapters must pass strict server-owned operation/permission/body parsers; request
fields must never select those adapters.

The future executor must verify and execute effects/audit/final receipt in the **same**
transaction. A failure rolls back nonce consumption, allowing retry. This MR does not yet
implement business-result replay: the executor must check a scoped original receipt and
matching digest before treating a consumed challenge as a retry. Exact approval, clinical,
hours and business-limit checks also remain mandatory executor work.

`LocalAttendanceVerifier` is an integration port whose production implementation currently
denies every proof. P2 must supply independently authenticated installation/current local
session evidence bound to purpose, enrollment/key, staff, counter and payload digest;
remote or unknown attendance must fail, including for owners. A key signature alone does
not prove local use. The permissive proof authority exists only in the database test fixture;
there is no production mock/configuration bypass. Windows attendance and client enrollment
are not claimed complete by merging this backend MR.

Validation uses real Ed25519 fixtures and PostgreSQL migrations, including wrong bindings,
revocation races, concurrent nonce consumption, live permission changes, audit/downstream
rollback and online replacement. CI runs both terminal database suites. Tenant policies
remain staged/disabled consistently with the existing RLS inventory; stock is unchanged.

Local verification (2026-10-23): 35 terminal PostgreSQL tests, 53 focused API tests and
63 shared-contract tests passed. API type/tenant/stock checks, the 166-route inventory,
69-model RLS policy inventory and migrated-database/schema comparison also passed.
Review regression tests confirm an actual PostgreSQL enrollment lock wait before changing
authority on another connection. Token changes across command/session/lifecycle methods and
custom-permission removal reject without consuming a challenge, creating a binding or emitting
a success audit. The original four command/session token cases and permission-removal case
were reproduced failing before the fix.

## MR 3: transactional permissions and exact material approvals

Builds on merged [MR #58](https://github.com/ShafeekSaleem/PharmaCeylon/pull/58).
`OperationalAuthorizationModule` exports `OperationAuthorizationService` and
`ManagementApprovalsService`, reusing `AccessService` and `TerminalTrustService` rather
than adding another HTTP guard. Existing JWT/CSRF/branch/permission guards retain their order.

### Exact approvals

The initial document adapters read and lock real purchase orders, source-branch transfers and
supplier returns. They support `purchase_order.receive`, `transfer.ship` and
`goods_return.complete`, with the existing approval/execution permissions. Customer refunds
remain a separate POS workflow; legacy customer returns cannot use supplier completion.

1. `preview` returns the server-derived material identity/content under the document lock.
2. `issue` requires that displayed revision/digest, the current approval permission and existing
   self-approval settings. Its caller-generated approval UUID is a retry identity, not authority.
   Reusing it with changed document/action/reason/expiry/approver fails. Authorization and its
   success audit commit together. It does not change domain status, reservations or stock.
3. `requireForExecution` locks the current domain document and immutable evidence, then checks
   exact tenant/branch/action/document/requester/version/digest, revocation, workflow expiry and
   the approver's current account/membership/branch permission/self-approval settings. A completed,
   cancelled or ineligible document cannot execute merely because evidence exists.

No mandatory approval TTL or additional approver/executor separation is introduced. Logging
out the approver does not erase their commercial approval: current rights are revalidated
independently of the old login token. Executing staff still need a current authenticated token.
Revocation retains the original approval and material snapshot. The service returns requester
and approver attribution alongside the separately authenticated executor; the future business
executor must persist all three with terminal/session/command identifiers.

Database triggers maintain `approvalVersion` and `metadataVersion` on these three document
types, including legacy/internal writes. Header or line material changes advance the approval
revision, even when a value is later restored. Notes advance only metadata; status and normal
partial-receipt counters do not restate approved material. Line edits serialize against the
parent document lock. New evidence retains exact material JSON/digest and cannot be rewritten
or deleted through ordinary writes. Existing documents receive revision counters; **no old
approval evidence is fabricated or backfilled**. Existing RLS policies remain staged/disabled.

### Transactional operation boundary

Server-owned descriptors select the registered route, existing permission, strict body parser,
resolved product/payment facts and any exact approval requirement. They are code adapters,
never deserialized request fields. The boundary permits authorized online management and
ordinary reservations without terminal keys; bank records additionally require evidence.
Local/mixed effects require the signed command and independent attendance before mandatory
clinical and hours checks. Conditional facts and live authority are rechecked after lock waits;
owner grants cannot skip these requirements.
After mandatory evidence providers finish, the boundary revalidates the same pinned
approval/action/document again as its final asynchronous check. Approval expiry and live
approver rights can change while a provider waits even with document/evidence locks held.

The production clinical, hours and bank evidence ports fail closed until their domain providers
are installed. These ports accept exact command/context records, not caller-supplied “verified”
booleans. Test providers/mocks are confined to tests. Domain adapters must hold their business
locks and enforce current quantities, remaining receipts/refund limits, policy thresholds and
receipt idempotency. Do not turn an approval-optional workflow into a mandatory approval step.

All calls use the caller's READ COMMITTED transaction. Authorization, business effects, success
audit and final command receipt must share it; let denials/errors escape so consumed nonces
roll back. The boundary does not itself execute business callbacks or claim final-result replay.

**Rollout:** this MR exposes no new HTTP endpoints and does not redirect existing browser or
desktop workflows. Legacy approval handlers are not wired to this evidence yet; that migration
belongs with handler separation and transactional execution. Mixed adjustment/delivery/stocktake
and stock-bearing import adapters, POS refund approvals, real clinical/hours/bank evidence,
D13 delegation/activation with D11 clearance, P2 attendance/P4 shifts and P6 UI integration remain
explicit rollout work. Generic registry permissions confer none of that authority.

Validation (2026-10-23): all eight PostgreSQL integration suites passed (131 tests),
including legacy purchasing/transfer/return workflows and last-unit stock concurrency.
The authorization, authentication, access and classification checks passed (69 focused API
tests in total). API type/tenant/stock checks, the 166-route inventory, 70-model staged RLS
inventory and migrated-schema comparison passed. CI now runs the complete database suite.
Review regression coverage adds real enrolled Ed25519 commands paused inside a test evidence
provider. Expiry or approver-permission removal during that pause rejects authorization and
rolls back the consumed nonce; downstream document changes and success audit do not commit.
An unchanged approval succeeds through the same pause, with one nonce consumption/audit.
Review verification (2026-10-24): 57 P1 PostgreSQL tests, 71 focused API tests and
API type/tenant/stock checks passed. Both new unit regressions failed before the fix.

## MR 4a: separate stocktake approval and posting

Stocktake approval now records exact `stocktake.post` management evidence and changes
status to `approved` only. Posting applies stock adjustments/quarantine through the existing
StockService, then completes the count. Both transitions commit their success audit in their
own database transaction. The screen presents separate approval and posting confirmations;
it pins the displayed material revision/digest and a stable approval retry ID.

Database triggers advance material revisions for count/condition/reason/resolution, baseline
and counter-evidence changes, including internal writers and change-then-revert edits.
Material changes clear the active approval and reopen approved counts for review. Notes
advance metadata only. Completed/posted material is immutable. Every counter participates
in the existing self-approval check; posting revalidates the approver's current branch rights
independently from the executor. There is no new two-person rule or mandatory TTL.

Posting locks the document and counted batches before its final approval/authority check.
Repeated posting cannot produce a second stock effect; stock, quarantine, posting records,
completion and success audit roll back together. Legacy approved counts have no fabricated
exact evidence: review and approve them again before posting. Already posted/completed
counts retain their history. The schema change is additive and creates no new tenant model.

This is the stocktake portion of the mixed-handler split. Held adjustments/deliveries and
stock-bearing import/undo remain mixed and retain local-required classifications. The
production terminal/attendance boundary still waits for P2 and the coordinated P1 executor;
this MR does not claim signed command receipts, full P1 acceptance or offline replay.
API/web must deploy together because approval now requires the displayed revision/digest
and no longer posts inventory. Existing clients must use the separate posting action.
The daily-work queue treats authorized counts as posting work; it does not apply a counter's
self-approval block to execution of another person's valid approval. Legacy approvals still
appear as review work until fresh exact evidence exists.

Validation (2026-10-25): 75 API unit suites / 888 tests, 63 shared-contract tests,
19 web suites / 172 tests and all eight PostgreSQL integration suites / 144 tests passed.
The database suite includes an actual batch-lock wait with authority removal, identical
approval/post retries, revoked approval, material change/revert, note preservation, all-counter
self-approval, audit rollback and dashboard action routing. API and web production builds,
API/web/integration TypeScript checks, tenant/stock scanners and the unchanged 166-route
inventory passed. All 70 tenant-model RLS policies remain staged/disabled; the migrated
PostgreSQL schema matches Prisma. Database verification used a disposable PostgreSQL 16
instance; remote CI/publishing has not run for this change.

## MR 4b: held-adjustment and held-delivery approval/posting split

Both `accept` routes now record exact ManagementApproval evidence and leave stock unchanged
in a new `approved` state. Separate `post` routes execute through the existing InventoryService,
PurchasingService and StockService in caller-owned READ COMMITTED transactions. Document state,
stock/quarantine, reference/receipt, supplier invoice and success audit commit together. Repeats
return the saved posting link; signed command receipts/replay remain later executor work.

Held deliveries retain original input and a separate correction draft. Saving corrections requires
the displayed material/PO digest; approval confirms the fresh returned preview. Approved payload,
PO material revision and exception choices are revalidated at execution. A receiving-only operator
can post the approver's scoped delivery without acquiring `purchasing.approve`. Both workflows
recheck live approver/executor authority after actual stock-lock waits. Current self-approval rules
are retained; the requester may execute someone else's valid approval. Revoked/obsolete approvals
can be explicitly replaced. Notes preserve approvals; changed-and-restored material does not.

Approved deliveries block alternate receipt routes. PO-first locking serializes held creation,
approval, receipt posting, revocation and closed-order cleanup. A failed stock/audit operation
leaves the approved request intact. Existing posted history is retained without fabricated evidence.
The screens, notifications and daily-work queue distinguish approval from posting. API/web must
deploy together because `accept` now requires the preview and stable approval UUID.

Posting requires the approval ID displayed to the operator. A replaced approval invalidates a
stale posting confirmation, even if the old evidence would otherwise remain valid. Requester
notifications are sent after commit and distinguish authorization from actual stock posting.

Validation (2026-10-26): the complete API unit suite passed 890 tests, the complete web suite
passed 178 tests, and all nine PostgreSQL suites passed 167 tests before the final posting-ID
checks. The final four affected PostgreSQL suites passed 89 tests (including stale posting IDs
and the added receiving-queue regression), and the four UI regressions and API/web types passed.
The API production build passed. Migrated schema comparison has no differences; the 169-route
inventory, tenant/stock checks and 70 staged/disabled RLS policy inventory passed. The local web
build hit the Windows cross-drive dependency-junction resolver limitation; CI validates its build
from a clean installation.

The registry now covers 169 routes: three additions for held adjustment posting, held delivery
correction preparation and held delivery posting. Approval is management; physical posting is local
in policy metadata. Production terminal/attendance enforcement still awaits the coordinated P1/P2/P6
cutover. Approval-optional direct adjustments/receipts retain existing policies. No offline allocation,
new mandatory TTL or additional approver/executor separation is introduced.

## MR 4d: direct adjustments split; no route is mixed

`POST /inventory/adjustments` used to post or hold depending on the actor and the write-off
policy. It is now counter work only (`stock`): an increase (`inventory.manage`) or a write-off
the actor may post alone (`inventory.write_off`, and under the threshold or a self-approving
role) posts now; any other write-off is refused with 409 `WRITE_OFF_APPROVAL_REQUIRED` before
anything moves. The new remote `POST /inventory/adjustment-requests` (`management`) records the
held write-off for approval and moves no stock, whoever sends it; request and its audit share a
transaction, and approvers are notified after commit. The web sends a refused write-off as a
request, so the user sees the same result as before.

The direct core reads authority and the write-off policy live, then again after the batch lock,
in the caller's transaction. It is also the eleventh signed operation. Its exact body has every
key, with prices in minor units. The signed direction picks the grant. Operation descriptors may
now derive their permission from the strictly parsed body, which is checked at prepare,
authorization, execution and replay. A refused command leaves no effect, receipt or spent nonce.
The adjustment audit carries the command provenance. Direct adjustments are reviewed as back-room
stock work with no selling-hours limit, like held write-off posting.

`POST /products/import/confirm` is no longer `mixed_stock`: the `product_import` profile resolves
`legacyStockPosting` (a stock-bearing file at a branch that is not live), physical only then and
management otherwise. That makes the import/undo and adjustment portions of item 1 complete; no
route keeps a mixed classification. `mixed_stock` remains only for internal services that
contain both kinds of method. The registry has 201 routes.

Validation: PostgreSQL regressions cover direct refusal with no held row, request without stock,
the threshold for a manager who cannot self-approve, authority removal during a real batch-lock
wait, signed write-off replay and concurrency, opening stock on a new batch for a clerk who
cannot write off, refused signed write-offs, and audit-failure rollback. Unit tests cover the
strict signed body, direction-derived grants (including unknown keys) and the resolved
classifications. A web test covers the request fallback.

## MR 5: signed command execution with original-result receipts

Builds on MR 1–4c. `TerminalCommandExecutor` (`apps/api/src/terminal-commands/`) is the
executor that MR 1–3 deferred. Two endpoints expose it: `POST /terminal-commands/prepare` and
`POST /terminal-commands/execute`. The wire contract the P2 client implements is the
"Signed terminal commands" section of [API_CONTRACT.md](API_CONTRACT.md), with shared types in
`packages/shared/src/terminal-command-execution.ts`.

### What executes

A closed, frozen `SignedOperations` registry wires the five already-split physical routes:

- stocktake post;
- held adjustment post;
- held delivery post;
- import stock post;
- import undo-stock.

A request selects an adapter only through the exact signed `operation` string. Each adapter
supplies the descriptor that `OperationAuthorizationService` consumes (permission, strict body
parser, exact approval action and document). It then calls a new in-transaction domain core
(`postInTransaction` / `undoInTransaction`). The browser routes now wrap the same cores, so
each operation still has one implementation, and StockService remains the only stock writer
(`check:stock-writes` is unchanged). Signed posts pin the approval ID the command carried.
Each domain success audit records the verified command provenance: command ID, digest,
terminal, enrollment, key, register, till, work session and attendance ID. It also keeps the
existing requester, approver and executor attribution.

### Transaction and replay

One READ COMMITTED transaction per `execute`:

1. Take a transaction-scoped advisory lock on the command identity (tenant + enrollment +
   command ID).
2. Look up the receipt scoped by tenant + enrollment + command ID.
3. Then do one of the following:
   - **Replay.** Requires an active enrollment, a valid signature with the pinned key, the same
     staff user with live branch authority for `terminal.execute` and the operation
     permission, and the identical digest, operation and identity. Otherwise the result is
     `REPLAY_CONFLICT` (409) or a 403. Replay writes nothing and does not take the enrollment
     lock.
   - **Authorize and execute.** Locks the enrollment, reports a revoked or retired device as
     `TERMINAL_REVOKED`, then runs the existing boundary (session, live permission,
     challenge, signature, attendance, exact approval, evidence ports, final rechecks), then
     the domain core, then the `terminal.command_executed` audit, then the receipt insert.

Any failure rolls back business effects, both audits, the receipt and nonce consumption. The
same signed envelope can therefore be retried within its challenge window.

Identical concurrent retries serialize on the command lock and replay the committed receipt.
A retry of a committed command therefore never waits behind a long import post holding the
enrollment lock.
A defensive unique-violation path replays the original too and never re-executes. Online
receipts have `offline_sequence` NULL. Notifications move to explicit post-commit helpers.

### Rollout boundary

Nothing is activated:

- The production `LocalAttendanceVerifier` still denies every proof, and the hours evidence
  port still denied every local command at the time (MR 7 replaces it with the real branch-hours
  provider). In production, `execute` therefore fails closed with
  `LOCAL_ATTENDANCE_UNAVAILABLE` (a test proves both denials).
- Browser routes keep their current behaviour, and W1 rollout state is not consulted yet.
- P2 still owns enrollment/session HTTP endpoints, the attendance provider, PIN sign-in and the
  desktop client. This MR adds none of them.
- The MR 1 `terminal_command_receipt` table already has every field the receipt needs. The
  only migration adds the `terminal.execute` route permission. It is granted to every role,
  built-in or custom, that holds one of the four v1 operation permissions, so nobody loses
  access.

The registry gains two routes (183 in the inventory):

- `prepare` is classified `identity`: it issues a challenge and has no effect.
- `execute` is classified `stock`: every v1 operation is physical stock.

### Validation

Validation (2026-10-28, local PostgreSQL 18):

- **New `terminal-execution.int-spec.ts` (19 tests):**
  - a lost response replays an identical receipt with one stock effect, one domain audit and one
    execution audit;
  - three concurrent identical executes produce one receipt and one effect;
  - an altered committed command is `REPLAY_CONFLICT`, and an altered prepared command is
    `CHALLENGE_INVALID`;
  - owner calls are rejected for another tenant, a wrong branch header, another enrollment's
    identity, another device's signature and unverified attendance;
  - a revoked device is rejected for both execution and replay, and another staff member's
    replay is refused;
  - injected business, domain-audit, execution-audit and receipt (database trigger) failures
    each leave no stock, audit, receipt or consumed nonce, and the same envelope then succeeds
    once;
  - held write-off, held delivery, import posting (including `already_applied`) and legacy
    import undo all run end to end with replay;
  - the production providers deny the command.
- **Full suites:**
  - all 15 PostgreSQL suites (244 tests) passed, including stock last-unit concurrency, held,
    stocktake and import regressions;
  - API unit tests: 1046 of 1047 passed in the full run. `security.guards.spec.ts` (unchanged)
    exceeded its timeout on a memory-starved machine; it passes 14/14 on its own;
  - `npm run lint -w api` (types, tenant and stock-write checks) and the 183-route mutation
    inventory passed. CI runs everything again.

## MR 6: initiating authority for background writers

The two background writers that outlive their HTTP request now carry, persist and revalidate the
authority that started them.

- **Product import worker.** `product_import` gains `initiated_via` (`request` | `legacy`),
  `initiator_token_version`, `initiator_branch_id` and `initiator_permission`. `/confirm` and
  `/stage` write them from the authenticated request (the branch whose permission the route
  checked; none = any branch, catalog only). Every worker write transaction
  (`inImportTransaction`: product chunks, categories, stock posting/staging, completion) claims
  the running row and then calls `WorkerAuthority.assertCurrent` before writing. That is
  `AccessService.resolveLive` with the stored token version: active account and membership,
  current branch assignment and the permission there. Any token-version change (permission or
  role edit, password change, sign-out everywhere) stops the job at its next write; earlier
  committed chunks are kept, a `products.import_stopped` audit event is written and the runner
  marks the import failed. Owners are revalidated the same way. Rows created before this
  migration are `legacy`: a worker never writes for them (their in-memory work cannot survive a
  restart anyway). A database check binds the shape (stock imports must name their stock branch)
  and a trigger makes creator/provenance immutable.
- **NMRA register job.** Still in memory, so its durable provenance is the
  `products.nmra_import_started` audit event (user, token version, permission, row count). It
  revalidates tenant-wide `nmra.import` at the start of every write transaction: each product
  create/update chunk and each taxonomy, tag and alias write batch (CategoryTaxonomyService's writes
  run on that same transaction). Revocation stops the job at its next batch, keeps committed batches
  and fails it with `products.nmra_import_stopped`.
- **Maintenance-only writers.** `stock-projection.ts` (`rebuildBatchStock`,
  `convertLegacyStockState`) writes stock totals with no user authority, for seeds and repair.
  `scripts/check-maintenance-entrypoints.mjs`, run by `npm run lint -w api`, fails if anything
  under `src/` imports it; seeds, scripts and tests may. The internal-writer inventory
  (`internal-operation-actions.ts`) records these rules.
- **What is not a worker write.** `sweepStale`/heartbeats only move dead `running` rows to
  `failed`; GET-triggered catalog-task refresh is idempotent bookkeeping. Signed command
  execution (MR 5) already carries command provenance and revalidates in its own transaction.

No route, permission or classification changes; the 183-route inventory is unchanged. API, web
and existing clients need no change. Tests: `worker-authority.spec.ts` (unit) and
`test/integration/worker-provenance.int-spec.ts` (PostgreSQL): persisted provenance, permission
removed before the worker runs, token change between two real write chunks (first chunk kept,
nothing after), owner jobs, legacy rows, immutable/well-formed provenance, and the NMRA job's
start/stop audit and per-batch revalidation.

## MR 7: operating-hours evidence and D8 acknowledgement records

### Real hours provider

`OperatingHoursEvidence` (`terminals/operating-hours.evidence.ts`) replaces the always-deny hours
port. `MandatoryOperationEvidence.hours` delegates to it when the application module installs it
(Nest `@Optional`); a bare instance without a provider still fails closed with
`BRANCH_HOURS_NOT_CONFIGURED` (not retryable), so tests and scripts cannot silently open hours.
The pure evaluator (`terminals/operating-hours.ts`) reads, on the caller's transaction and at
authorization time:

- the branch's structured hours (`Branch.operatingHours`, validated with `validateBranchHours`)
  in the branch's own timezone; ranges belong to the day they open on, so overnight ranges run
  into the next morning;
- dated exceptions, including gazette holidays a person confirmed, which replace that date's
  weekly hours;
- the owner's mandatory weekly limits — a hard ceiling that exceptions and extensions never
  widen (`[]` = no selling);
- unrevoked online business extensions, which add routine time only.

Unset or unreadable hours, an unusable timezone or an inactive/foreign branch is **unknown** and
fails closed. Unset hours, an unusable timezone (the branch form saves it as free text) or an
inactive/foreign branch is setup someone has to fix: `BRANCH_HOURS_NOT_CONFIGURED`, not
retryable. Every save validates the hours, so stored hours that fail validation are a server
fault: `TEMPORARILY_UNAVAILABLE`, retryable. Outside a mandatory limit is
`OUTSIDE_OPERATING_HOURS`; outside routine time without an extension is
`BUSINESS_HOURS_ACK_REQUIRED`. Online commands never carry a per-command hours exception
(`operatingHoursExceptionId` must be null).

Revised D8 limits new sales and shift opening; it puts no hours limit on back-room stock work. The
five v1 signed operations (stocktake post, held write-off/delivery post, import stock post/undo)
are therefore listed in `OPERATIONS_WITHOUT_SELLING_HOURS`. Any operation not on that reviewed list
— every future checkout/shift adapter — is hours-checked by default. **Decided (Shafeek,
2026-10-29):** back-room stock posting is not limited by selling hours. New signed adapters for
back-room stock work (receiving, supplier-return completion, transfer ship/receive) join this list
after the same review; checkout, refunds and shift opening stay hours-checked.

### D8 after-hours acknowledgement records

`BusinessHoursAcknowledgements.record` (`terminals/business-hours-acknowledgements.service.ts`)
is the runtime intake for the shared `OfflineBusinessHoursAcknowledgement` DTO, for P5 sync to
call (no HTTP route yet). It parses the signed envelope with exact keys, matches identity to the
caller's tenant and branch, verifies Ed25519 against the enrollment's pinned key, refuses device
clocks more than five minutes ahead (`CLOCK_UNTRUSTED`) and bounds the window to 24 hours.
`business_hours_acknowledgement` keeps the exact envelope and the SHA-256 of its signing text,
unique per tenant + enrollment + record ID: identical uploads (including concurrent ones, under a
transaction-scoped advisory lock) replay the stored receipt. Changed content under the same ID was
`REPLAY_CONFLICT`; since MR 9 it returns a `conflict` receipt and the upload is retained. Records are stored `held` (`grant_unverified`, or `enrollment_revoked` for a
revoked/retired device, retained for reconciliation) until P3/P5 verify the grant, nomination and
prepared-manager sign-in they cite; a trigger keeps signed content immutable, forbids deletion and
lets the verification outcome change once. They never post a sale, shift, stock or cash effect
and never authorize an online command.

Tests: `operating-hours.spec.ts` (evaluator, provider codes, exempt operations, fail-closed port)
and `test/integration/hours-evidence.int-spec.ts` (PostgreSQL): unset hours, routine in/out,
gazette exception, approved/revoked extension, mandatory ceiling and no-selling, foreign tenant,
exempt stock posting; acknowledgement persistence, identical/concurrent replay, changed-content
replay, wrong device/branch/clock/window, revoked device and immutability.

## MR 8: D13 remote assignment authorization

`OfflineAssignmentService` (`terminals/offline-assignment.service.ts`) and
`OfflineAssignmentController` implement the online half of revised D13.

- **Delegation** (`offline_terminal_delegation`): owner-only, per manager and branch. The delegate
  must be assigned at the branch and hold `tenant.management` there (checked live). No role or
  permission edit creates or implies one, managers cannot delegate onward, one live delegation per
  manager/branch (partial unique index). Revoking it revokes the delegate's outstanding authorization.
- **Authorization** (`offline_terminal_assignment_authorization`): an owner, or a manager with a live
  delegation, authorizes one exact active, counter-bound enrollment at the branch and the nomination
  version they saw. Persists authorizer, authority (`owner` | `delegated_manager` + delegation),
  target terminal/enrollment/key, expected version and reason, with audit. Client-generated ID for
  idempotent retries; one outstanding per branch (partial unique index); a newer one supersedes.
  Remote callers need a live token (`resolveLive`).
- **Nomination anchor** (`offline_terminal_nomination`): one row per branch, written only by future
  activation; no row = version 0. Authorization binds to it.
- **Activation-time revalidation**: `requireCurrent(tx, …)` rechecks status, exact target, active
  enrollment, unchanged version and the original authorizer's *current* rights (owner, or live
  delegation plus branch management — a role edit can remove authority, never grant it). It does not
  consume; activation (P2/P3) does that atomically with D11 clearance. The activation contract is
  documented in API_CONTRACT.md; it needs P2's attendance and staff session, so it is not exposed.

Per-branch serialization uses a branch row lock. Triggers keep content immutable, record
revocation/consumption once and forbid deletion; staged (disabled) tenant RLS policies. Four new
`management` routes (188 in the inventory) plus a GET; shared `OfflineAssignmentView` /
`OfflineAssignmentAuthorizeRequest`. Tests: `test/integration/offline-assignment.int-spec.ts`
(PostgreSQL, 15): owner authorization and idempotent retry/ID conflict (including an ID used at
another branch), no replay after losing authority, manager without delegation,
delegated manager and supersession, nomination version binding and already-nominated target,
revoked/foreign target, stale token, owner-only/per-branch/no-onward delegation, idempotent
delegation, delegation revocation cascading, `requireCurrent` (target/version, role edit removing
authority, revoked target/authorization) and evidence immutability.

## MR 10: pharmacist registrations and clinical evidence

Revised D10 and the P1 acceptance list require qualified clinical verification that roles,
permissions and ownership cannot provide. The policy decided on 2026-11-01: an owner records
each pharmacist's SLMC registration number and its expiry date, and clinical execution needs a
current one.

- **Record** (`pharmacist_registration`, `clinical/pharmacist-registration.service.ts`). Owner-only,
  read live and again after the staff member's membership row is locked (`FOR UPDATE`). There is
  one current registration per staff member, and one current holder per SLMC number (partial unique
  indexes). A renewal revokes the row it replaces in the same transaction, with audit. Triggers keep
  content immutable, record revocation once and forbid deletion. A restricting foreign key to
  `tenant_membership` blocks deleting a membership that has registrations. Staged (disabled)
  tenant RLS policy.
- **Check** (`assertQualified`). The staff member must have a current registration (unrevoked, not
  past `expires_on` in the branch's timezone), an active account and membership, and a role at the
  branch. The registration is share-locked: a revocation that commits during the wait is seen, and a
  later one waits for the clinical transaction. A renewal that commits during the wait is found by
  one fresh read. Refusals are `PHARMACIST_REQUIRED`. Revocation times never precede the recording,
  even across API instances whose clocks differ.
- **Port.** `MandatoryOperationEvidence.clinical` now delegates to the provider for the signed
  session's staff member and returns the registration relied on. `OperationAuthorizationService`
  passes it on, and the executor puts it in `CommandProvenance.pharmacistRegistrationId`, which
  domain cores already copy into their success audit. A bare instance still fails closed. `pharmacistEvidenceId` had to stay null
  online (`INVALID_COMMAND`) until co-sign evidence existed; MR 10c adds it for prescriptions.

Two new `identity` routes plus a GET (203 in the inventory with #94 and #95). When it merged, no signed operation carried a clinical
effect yet; MR 10a below adds the first. Still open:
- **Pharmacist PIN co-sign.** Resolved by MR 10b below (after #93 merged): checkout calls
  `assertQualified` for the co-signer on its own transaction, and the approver list offers only
  registered pharmacists.
- **Checkout.** Online checkout checks the dispenser directly (MR 10b). A signed checkout command
  through the port comes when checkout is split. Prescription recording reaches the port through
  MR 10a, and the desktop now uses it.
- **Web POS self-dispense.** Before go-live and during a fallback, a seller with
  `sales.approve_controlled` selling controlled items on the web POS without a co-sign is still
  trusted by that permission (MR 10b checks it at a counter, and on any checkout at a live branch).
  Closing it needs the web POS to ask for a co-sign when the seller isn't registered, and a way to
  record registrations first, or no one there could sell controlled items.
- **Web.** The Users & Roles screen for recording registrations is web work.

Tests: `test/integration/pharmacist-registration.int-spec.ts` (PostgreSQL, 15). They cover:
- owner recording, number normalization and audit;
- manager refusal;
- validation;
- renewal, idempotent re-recording and a number already in use;
- concurrent recording;
- immutability, delete protection and membership delete protection;
- an owner refused without a registration;
- expired and revoked registrations;
- wrong-branch and deactivated accounts;
- a real lock wait in both directions (revocation during the check, and revocation waiting for a clinical transaction);
- a renewal committing during the wait, and revocation times under API clock skew;
- the evidence port, including returning the registration, rejecting co-sign evidence and failing
  closed without a provider.

## MR 10a: prescriptions as a signed clinical operation

`POST /api/v1/prescriptions` was classified `clinical` with no signed adapter, so the clinical
port had no caller. It is now the twelfth v1 signed operation:

- **Adapter** (`terminal-commands/signed-operations.ts`). Strict exact-key body with the browser
  DTO's limits, trimmed text and real `YYYY-MM-DD` dates. Permission `prescriptions.create`; no
  approval. `OperationAuthorizationService` sees the `clinical_dispensing` effect and calls
  `MandatoryOperationEvidence.clinical`, so the signed session's staff member must hold a current
  registration (MR 10). The executor puts the registration in `CommandProvenance`, and the result
  repeats it as `pharmacistRegistrationId`.
- **Core** (`PrescriptionsService.createInTransaction`). One implementation for the browser route
  and the adapter, in the caller's transaction. The customer check now reads on that
  transaction, a concurrent duplicate number is the same 400 rather than a 500, and both paths
  write a `prescription.recorded` audit; the signed one carries the command provenance.
- **Hours.** Not added to the reviewed back-room list, so recording is hours-checked like any
  other counter work.
- **Not changed.** The browser route keeps its behaviour and is not restricted to terminals
  (coordinated enforcement comes after #93 and W1). `pharmacistEvidenceId` stays `null`: a
  cashier's session with a pharmacist co-signing by PIN is the co-sign work after #93, which
  follows the 2026-11-01 decision to handle prescriptions inside Sell. MR 10b has since moved the
  desktop onto this command and refuses the browser route at live branches, and MR 10c adds the
  co-sign evidence.

Tests: `terminal-command.executor.spec.ts` (registry and body parser) and
`test/integration/terminal-execution.int-spec.ts` "prescriptions through signed commands". They
cover:
- a registered pharmacist recording once, a concurrent replay and the audit provenance;
- owner and manager refusal without a registration, leaving no effect, receipt or spent nonce;
- a revocation landing between prepare and execute;
- approval evidence refused;
- an injected audit failure rolling back the prescription and receipt, followed by a successful retry.

## MR 10b: SLMC gate on the counter co-sign and prescription recording

P2 #93 merged after MR 10 and 10a with its co-sign and prescription capture built on the older
paths, so the counter applied no SLMC check. This closes that gap (2026-11-03). The desktop half
touches P2's dispensing flow (`apps/pos-desktop/src/main/checkout/dispensing.ts`).

- **Co-sign** (`sales.service.ts`). When checkout carries `pharmacistApproval`, the co-signer is the
  dispenser, whoever is selling. `PharmacistApprovalService.verifyApproverPin` still checks the PIN
  and `sales.approve_controlled` first, outside the transaction, so wrong PINs keep counting
  towards the lockout. The checkout transaction then calls `assertQualified` for the co-signer
  before any batch is locked: the same share lock as the evidence port, so a revocation committing
  first refuses the sale and a later one waits for it. The refusal is 403
  `APPROVER_NOT_QUALIFIED` and names the co-signer. Before this, a seller who could dispense alone
  had any co-sign ignored without its PIN being checked.
- **Seller dispensing alone.** Authority is `sales.approve_controlled` at the branch from the
  tenant's grants, the permission a co-signer needs (`PharmacistApprovalService.hasApproverRole`),
  instead of a fixed list of roles. The seller needs their own current registration as well, on
  every checkout: at a counter or on the web POS, at every branch, whatever its desktop POS state
  (decided by Shafeek 2026-11-04; before that the web POS trusted the permission before go-live and
  during a fallback). Without one the refusal is 403 `SELLER_NOT_QUALIFIED`, asking for a co-sign.
  The web POS then opens its pharmacist PIN dialog, so a registered pharmacist co-signs and the
  sale goes through. An owner, manager or pharmacist with no registration recorded now needs that
  co-sign for controlled medicines. Owners record registrations with
  `POST /admin/pharmacist-registrations`; there is no web screen for it yet.
- **Provenance.** `sale.dispenser_registration_id` (migration `20261103000000`) is written in the
  same transaction. A composite foreign key to `pharmacist_registration (tenant_id, user_id, id)`
  pins it to `dispensed_by`, and a check stops it existing without a dispenser. Both are added
  `NOT VALID` and validated by `20261103000100` in its own transaction, so deploying doesn't scan
  `sale` while checkouts are blocked. The `sale.posted`
  and `sale.pharmacist_approved` audits carry `pharmacistRegistrationId` and `slmcNumber`.
- **Approvers.** `GET /sales/pos/approvers` lists only people `assertQualified` would accept now,
  using `PharmacistRegistrationService.qualifiedAt` (no lock; checkout checks again). Both read the
  same rules (`branchToday`, `qualifiedAccount`), so the picker can't drift from the check. The web
  PIN dialog's empty state says nobody has a current registration, not that nobody is assigned. Owners
  without a registration or a role at the branch drop out. Refund approvers are unchanged.
- **Prescriptions at the counter.** The desktop records through the signed
  `POST /api/v1/prescriptions` command with `SignedCommandService`, as refunds do. The view comes
  from the signed body and the receipt's `prescriptionId` and `rxNumber`, with no second read.
  `PHARMACIST_REQUIRED` is explained (a registered pharmacist switches in and records it). An
  unanswered command says the prescription may already exist and waits to be confirmed; the
  counter's list of unconfirmed actions reloads after each attempt, so its confirm button shows.
- **Resends.** `APPROVER_NOT_QUALIFIED` and `SELLER_NOT_QUALIFIED` are given only after checkout has
  looked up the key, so the desktop takes them as final when confirming an unanswered sale
  (`definite-refusal.ts`). Otherwise a sale whose co-signer's registration lapsed before it was
  confirmed would stay pending for good: only that co-signer may confirm it.
- **Browser route.** Unsigned `POST /prescriptions` refuses with 403 `PRESCRIPTION_AT_COUNTER` at a
  branch live on PharmaCeylon POS outside a fallback, the D-W5 pattern (`PIN_SET_AT_COUNTER`). It
  still works before go-live and during a fallback, unchecked, until the web carries clinical
  evidence (W5).

Rollout note: no screen records registrations yet (MR 10, "Web"). Until an owner records them
through `POST /admin/pharmacist-registrations`, nobody can co-sign controlled items, on the web POS
or at a counter.

Still open when this merged: a cashier couldn't record a prescription at the counter, because a
signed command took no co-sign evidence. MR 10c closes it.

Tests:
- `sales.checkout-controlled.spec.ts`: the check runs on the checkout's transaction after the PIN;
  an unqualified co-signer gets `APPROVER_NOT_QUALIFIED` with nothing after it run; other failures
  pass through; a named co-signer dispenses for a seller who could dispense alone; self-dispense at
  a counter, on the web at a live branch, before go-live, during a fallback and when the branch
  can't be read; authority from the tenant's grants; no check without controlled lines; fail
  closed without the service.
- `pharmacist-approval.service.spec.ts`: the approver list is filtered for a controlled co-sign
  and not for refunds.
- `prescriptions.service.spec.ts`: the browser route at a live branch, before go-live, during a
  fallback and after it ends.
- `test/integration/pharmacist-registration.int-spec.ts` "controlled checkout co-sign"
  (PostgreSQL):
  - no, expired and revoked registrations refused, with no sale and no stock moved, and the
    approver list empty;
  - a registered co-signer accepted, with the sale's registration and the audit provenance;
  - a revocation in progress making checkout wait, then refusing it;
  - the database refusing a sale whose registration belongs to someone else;
  - a seller dispensing alone on the web: checked before go-live, at a live branch and during a
    fallback, and the registration kept with the sale in each;
  - the unsigned prescription route refusing at a live branch and recording otherwise.
- `test/integration/terminal-enrollment.int-spec.ts`: a seller dispensing alone at a real counter
  session, refused without a registration and accepted with one, attributed to the counter.
- Desktop: `checkout-service.spec.ts` clears an unanswered co-signed sale refused with
  `APPROVER_NOT_QUALIFIED`. Web: `pos-pharmacist-pin-modal.spec.tsx` covers the empty state.
- Desktop `dispensing.spec.ts` and `signed-commands.spec.ts`: the exact signed body, with no
  approval or co-sign evidence and no browser route; the receipt kept; `PHARMACIST_REQUIRED` as a
  final refusal; an unanswered command left to confirm.

## MR 10c: a pharmacist's PIN co-sign on the signed prescription command

The last open SLMC item on #47 (2026-11-04). Before this, recording a prescription at the counter
needed the signed-in person's own registration, so a cashier held the sale while the pharmacist
switched in. Now the cashier records it with a registered pharmacist's PIN, as checkout's co-sign
works.

- **Shape.** The PIN cannot go in a signed body, digest, receipt or log, so it is spent online
  first. `POST /terminal-commands/pharmacist-cosigns` (`identity`, `@CounterRoute()`) takes
  `{ workSessionId, operation, body, pharmacistUserId, pin }` and issues a `pharmacist_cosign_evidence`
  row (migration `20261105000300`). The row is bound to the tenant, branch, counter session, the
  person signed in there, the operation and a digest of the exact body, and lives 5 minutes. The
  command carries only its ID as `pharmacistEvidenceId`. The command's own digest can't be the
  binding, because it contains that ID.
- **Issuing** (`terminal-commands/pharmacist-cosigns.service.ts`). The caller's open session and
  live grants are checked first, so nobody outside a counter session can spend guesses at a PIN.
  `PharmacistApprovalService.verifyApproverPin` then checks the PIN outside a transaction, as at
  checkout. A wrong PIN is committed towards the co-signer's own lockout, and the refusal codes are
  the same (`APPROVER_PIN_INCORRECT`, `_LOCKED`, `_SWITCHED_OFF`). Then one transaction re-checks the
  session and issues the co-sign, which needs the co-signer's current registration at the branch
  (`APPROVER_NOT_QUALIFIED`). The co-signer is picked from `GET /sales/pos/approvers`, which lists
  only registered pharmacists.
- **Spending** (`clinical/pharmacist-cosign.service.ts`). `MandatoryOperationEvidence.clinical`
  sends a command with `pharmacistEvidenceId` to `PharmacistCosignService.consume`, inside the
  execution transaction. It locks the row and requires the exact session, staff member, operation
  and body, unspent and unexpired (`COSIGN_INVALID`). It checks the co-signer's registration with
  `assertQualified` (same share lock, so a revocation committing first refuses it), then marks the
  row spent by this command with the registration relied on. A refusal rolls everything back, so a
  co-sign is spent only by a command that succeeds, and only once. A lost-response resend replays
  the receipt, which the executor looks up before authorizing, so the spent co-sign isn't needed
  again; this is the attendance-proof pattern.
- **Permissions (differs from the brief).** A cashier has no `prescriptions.create` by default, so a
  co-sign alone would not have let them record. The descriptor now has
  `cosign: { permission: "sales.pos_use" }`. A co-signed command needs that grant from the signed-in
  person, and the co-signer needs `prescriptions.create`, checked with their PIN, as checkout asks
  the co-signer for `sales.approve_controlled`. `operationPermission(descriptor, body, cosigned)`
  is used at every check: prepare, verification, authorization, the executor's live recheck and
  replay. The authorization service refuses a co-sign the executor didn't declare and a co-sign on
  an operation that takes none (`INVALID_COMMAND`).
- **Provenance.** `CommandProvenance` gains `pharmacistUserId` (whose registration) and
  `pharmacistEvidenceId`. Both audits that carry it (`prescription.recorded`,
  `terminal.command_executed`) therefore name the co-signer and the registration separately from
  the actor, the cashier. The receipt's result shape is unchanged: its `pharmacistRegistrationId`
  is the co-signer's. Issuing writes `pharmacist_cosign.issued`, and wrong PINs write
  `sale.pharmacist_pin_failed`, as checkout does.
- **Retention.** Co-signs are spent once and are otherwise immutable and never deleted (trigger).
  They have a `pc_tenant_isolation` policy, and RLS stays disabled as for every staged table.
- **Desktop.** The prescription sheet's record form lists the registered pharmacists under
  "Recorded with", plus "I'm recording it myself". Choosing a pharmacist asks for their PIN (or
  login password if they have none), and the button becomes "Co-sign and save". Desktop main sends
  the PIN once to the co-sign route, then signs a command carrying only its ID. The PIN is cleared
  after every attempt and kept nowhere on the counter. `PHARMACIST_REQUIRED` now points to the
  co-sign and offers "Choose a pharmacist" as well as a hold. `APPROVER_NOT_QUALIFIED` marks that
  pharmacist, and `COSIGN_INVALID` asks for the PIN again. A resend refused with `COSIGN_INVALID`
  is final (`definite-refusal.ts`).
- **Not changed.** The unsigned browser `POST /prescriptions` and checkout's co-sign. A co-signer's
  `prescriptions.create` is checked when the co-sign is issued, not again when it is spent; their
  registration is checked both times.

Tests:
- int `terminal-execution` "prescriptions through signed commands (clinical)" › "a cashier recording
  with a registered pharmacist's PIN co-sign":
  - "records with the co-signer's registration, keeps both people in the provenance and replays a
    lost response without the spent co-sign"
  - "still refuses a cashier recording alone, whose role has no prescriptions.create"
  - "refuses an unregistered, expired or revoked co-signer with APPROVER_NOT_QUALIFIED and records
    nothing"
  - "counts a wrong PIN towards the co-signer's own lock, and a locked PIN refuses the right one"
  - "spends a co-sign once, only on the counter session and exact body it was given for, and keeps
    it"
- int `pharmacist-registration`: "takes co-sign evidence only through its provider, and fails
  closed without a provider".
- unit `operation-authorization.service.spec.ts` "a pharmacist's PIN co-sign (P1 #47)":
  - "asks the signed-in person for the co-sign grant instead of the operation's, and spends the
    co-sign"
  - "refuses a co-sign the caller didn't declare, one on an operation that takes none, and one on
    remote work"
  - "routes a co-signed command to the co-sign provider and fails closed without one"
- unit `terminal-command.executor.spec.ts`:
  - "prepares a co-signed prescription with the co-sign grant and its evidence ID, and nothing
    else co-signed"
  - "lets a pharmacist co-sign exactly the shared contract's co-signable operations"
- Desktop main:
  - `dispensing.spec.ts`: "gets a registered pharmacist's co-sign with their PIN first, then signs
    only its ID", "explains a co-signer without a registration or a stale co-sign, and sends no
    command after a wrong PIN"
  - `signed-commands.spec.ts`: "records with a pharmacist's co-sign: the PIN goes to the co-sign
    only, the signed command carries its ID", "clears a resent co-signed command refused for its
    co-sign, which proves it never ran"
- Desktop renderer `Dispensing.spec.tsx` "recording a prescription at the counter":
  - "records with a registered pharmacist's PIN, sent once with the details and then cleared"
  - "records as the signed-in person by default, with no co-sign"
  - "explains PHARMACIST_REQUIRED and offers a pharmacist's co-sign or a hold"
  - "marks a co-signer without a registration, and asks for the PIN again after any refusal"
- Desktop renderer `sell-model.spec.ts`: "tells the counter to record a prescription with a
  registered pharmacist's PIN, or hold the sale".

## MR 10d: registers show the pharmacist who checked each prescription

After MR 10c a cashier can type a prescription in with a pharmacist's PIN, so "who recorded it"
no longer says who verified it. Inspectors and the dangerous-drugs register care about the
pharmacist who checked it (2026-11-05).

- **Data: stored on the prescription.** Migration `20261105300000` adds `prescription.checked_by`
  and `checked_registration_id`, written by `PrescriptionsService.createInTransaction` from the
  signed command's provenance (`pharmacistUserId`, `pharmacistRegistrationId`) in the same
  transaction. A composite foreign key to `pharmacist_registration (tenant_id, user_id, id)` pins
  the registration to the checker, and a check needs both or neither. Both are added `NOT VALID`
  and validated by `20261105300100` in its own transaction, as `sale.dispenser_registration_id` was.
  Reading the audit provenance at list time was the alternative; a column keeps the register a
  plain indexed read and survives audit retention.
- **Backfill.** The same migration fills prescriptions already recorded at a counter from their
  `prescription.recorded` audit: the co-signer when the provenance names one, otherwise the
  recorder (before MR 10c the registration was always the recorder's own). Only a registration
  that belongs to that person is copied.
- **Browser route.** The unsigned `POST /prescriptions` checks no registration, so `checkedBy` stays
  `null` and the register says "Not checked".
  *Superseded by #295 (2026-12-03):* the browser route now checks the recorder's registration or a
  pharmacist's PIN co-sign and stores `checkedBy`; see `API_CONTRACT.md`, "Prescription recording
  on the web". The earlier browser-route notes in this log describe P1 as shipped.
- **Reads.** Every prescription response carries `recordedBy` and `checkedBy` (with the
  registration's `slmcNumber`): the counter's search, the register, one prescription, the
  browser route's response and the customer profile's prescription history.
- **Web.** The Prescriptions register gets "Recorded by" and "Pharmacist checked by" columns, the
  second with the SLMC number beside the name, as the Prescriber column shows the doctor's
  registration. The customer profile's Prescriptions tab gives both on each row.
- **Desktop.** Unchanged: the counter's prescription lookup shows no recorder.
- **Not changed.** There is no prescription or controlled-drug register report or export yet;
  when one is built it should take these two fields.

Tests:
- int `terminal-execution` "prescriptions through signed commands (clinical)":
  - "records once for a registered pharmacist, replays the original result and audits the
    registration" (the pharmacist recording alone is the checker);
  - "records with the co-signer's registration, keeps both people in the provenance and replays a
    lost response without the spent co-sign" (the co-signer is the checker; the register, the
    lookup and one prescription show both people);
  - "backfills who checked a prescription recorded before this was stored, from its audit
    provenance" (both provenance shapes, a registration that isn't the checker's never copied, and
    the database refusing a mismatched or half-set pair).
- int `pharmacist-registration` "the unsigned prescription route at a branch live on PharmaCeylon
  POS": "records before go-live and during an owner's fallback, when the web POS is in use"
  (`checkedBy: null`).
- Web `prescriptions/page.spec.tsx` "the prescription register": "shows who recorded each
  prescription and which pharmacist checked it, with their SLMC number", "says a prescription
  recorded on the web was not checked by a registered pharmacist".

## P6 #52 slice: transfer approval, dispatch and receipt

Transfers already reserved on approval and moved stock on ship/receive; what was missing was the
exact approval and the shared cores. Now:

- **Approve (remote, `reservation`)** issues `ManagementApproval` evidence for action
  `transfer.ship` at the source branch (exact lines, route and expected date; version/digest from
  `GET /transfers/:id` `approvalReview`) and reserves stock. No ledger row is written. A
  self-approving requester gets the same evidence on create. Re-approval after revocation, or of
  a transfer approved before this change, repoints `executionApprovalId` without reserving twice.
- **Dispatch (source counter, `stock`)** — `TransfersService.dispatchInTransaction` — locks the
  transfer through its source branch, requires live `transfers.manage` there, pins the caller's
  approval ID to `executionApprovalId`, locks the batches, then revalidates the approval
  (`requireForExecution`, which catches revocation, approver rights and material edits through
  the transfer revision trigger), consumes the reservation and issues `transfer_out`. A second
  dispatch is a no-op (`effect: "already_applied"`).
- **Receive (destination counter, `stock`)** — `receiveInTransaction` — locks through the
  destination branch and requires live `transfers.manage` there. In-transit is dispatched −
  received (`inTransitQty`). Signed receipts count each line with `receivedQtyBefore`, so a
  distinct second command for the same arrival is a 409, never a second receipt.
- **Waived approval**: with `approvalRequiredForBranchTransfers = false` a transfer is created
  approved with no evidence and dispatches with `approvalId: null`.
  `OperationDescriptor.approval.waived` lets the signed adapter accept a null
  `approvalEvidenceId` only while that holds, re-read after evidence providers. Turning approval
  back on makes such transfers need approval before dispatch.
- Migration `20261029100000_transfer_dispatch_receive_split` adds `execution_approval_id`,
  `approved_at`, `dispatched_by/at`, `received_at`, and a transfer-only revision trigger that
  treats those as bookkeeping rather than material. No historical approval is backfilled.
- Signed operations `POST /api/v1/transfers/:id/ship` and `/receive` call the same cores; the
  success audits (`transfer.shipped`, `transfer.received`) carry requester/approver/executor and
  `command` provenance. Routes and their classifications are unchanged.
- Both signed transfer operations are in `OPERATIONS_WITHOUT_SELLING_HOURS`: dispatch and receipt
  are back-room stock work, so they are not limited to selling hours (D8).

Tests: `test/integration/transfers.int-spec.ts` (approval without stock effect, stale/self
approval, pinned/revoked/edited dispatch, concurrent dispatch, destination authority, partial
receipt, signed dispatch/receipt end to end with replay, concurrent retries, a source counter
refused at the destination, waiver on/off, rollback on an injected audit failure).

## P6 #52 slice: sale refunds prepared remotely, executed at the counter

The remote half of W4 #66 Phase D. A refund used to be one till action; now it can be prepared
and authorized off-site and executed at the counter:

- **Prepare** (`POST /sales/:id/refund-requests`, `management`) locks the sale, prices the lines
  against its remaining returnable quantity at what the customer paid, and stores an immutable
  `SaleRefundRequest` (lines, amount, method, reason, whether the tenant threshold applied). One
  open request per sale. Nothing moves.
- **Approve** (`management`) issues exact `sale_refund.execute` evidence over the stored content
  (`returns.approve`, existing self-approval rules). The content cannot change afterwards
  (database trigger): cancel and prepare again.
- **Execute** (`refund`) — `RefundRequestsService.executeInTransaction`, shared by the browser
  route and the signed operation `POST /api/v1/sales/refund-requests/:id/execute` — locks the
  sale then the request, pins the approval ID, re-checks the original-sale limit and price under
  the lock, controlled-item authority, the live approval (after locking the batches) and a
  threshold lowered since preparation, then runs the till refund's `applyRefund`: goods return,
  stock back (held lines quarantined), negative payments, sale status and `sale.refunded` audit
  with requester/approver/executor and command provenance. The request is marked executed in the
  same transaction, so retries replay and distinct attempts report `already_applied`.
- `SalesService.refundSale` (the till) now uses the same lock/plan/apply steps and locks the sale
  row, as does `voidSale`; previously two concurrent refunds could both pass the returnable check.
- Migration `20261029110000_sale_refund_requests` adds the table (staged tenant policy, RLS off)
  and widens `management_approval_shape` with the `sale_refund` pair.
- Web: the sale detail page prepares and approves a refund and shows it "waiting at the counter";
  it has no execute button.

Tests: `test/integration/refund-requests.int-spec.ts` (limits, no effect on prepare/approve,
stale/self approval, signed execution with replay and `already_applied`, concurrent signed and
browser executions refunding once, pinned/revoked approval, a lowered threshold, the limit after a
till refund, immutability, rollback on an injected audit failure, till-vs-prepared serialization).

Refund execution is not in `OPERATIONS_WITHOUT_SELLING_HOURS`: like a sale, it is checked against
selling hours (and fails closed when they are unknown).

Daily work lists prepared refunds as `sale_refund.approve` (approvers) and, once approved or under
the threshold, `sale_refund.execute` (waiting at the counter). Cashiers and pharmacists execute
them with their `sales.refund` and the `terminal.execute` counter default.

Not done: a dedicated refund approvals queue screen and approval notifications.
## P6 slice: prepared receipts and supplier returns (approval vs counter execution)

Epic P6 [#52](https://github.com/ShafeekSaleem/PharmaCeylon/issues/52) with its P1 signed adapters.

- **Prepared receipts** (new `PreparedReceipt`, `draft → approved → posted | cancelled`). A buyer
  prepares a delivery remotely from the supplier's note; an approver records exact
  `prepared_receipt.post` evidence. The material binds the delivery (lines, batches, exception
  choices), the PO revision and every PO line's received counters, so a delivery booked in
  between or an order edit makes the approval stale instead of counting goods twice. A
  database trigger advances the revision on any material change (including change-then-restore
  and internal writers) and clears the approval; notes are metadata. Posting is the counter's
  step: `postInTransaction` locks PO then receipt, requires the displayed approval ID, verifies
  the evidence, and books the goods in through `PurchasingService.receiveGoods` (StockService,
  tolerances, price variance, cost/expiry conflicts, damaged quarantine, placeholder invoice
  unchanged), received on the branch's business date. After the batch-lock wait it re-verifies
  live approver/executor authority against the already-verified, still-locked document
  (`ManagementApprovalsService.recheckAuthority`), because receiving has by then moved the PO's
  received counters itself. Direct `purchase-orders/receive` stays approval-optional and local.
  While any prepared receipt is open, draft or approved, direct receiving, held posting and
  holding refuse (`RECEIPT_PREPARED`), and preparing refuses while a held delivery waits: a
  draft approved later would otherwise pin counters that already include the same goods.
- **Supplier returns.** `approve` records exact `goods_return.complete` evidence and changes no
  stock; a self-approving create/submit records it in the same transaction. The return's
  "current approval" is the latest `management_approval` row (no new column, so
  `pc_document_approval_revision` is untouched). `completeInTransaction` requires that approval
  ID, rechecks under the return lock and again after the batch locks, then issues stock and
  raises the debit note together. Legacy approved returns have no evidence and must be approved
  again; nothing is backfilled.
- **Signed adapters.** `POST /api/v1/purchasing/prepared-receipts/:id/post`
  (`{ preparedReceiptId }`, `purchasing.receive`) and `POST /api/v1/returns/:id/complete`
  (`{ goodsReturnId }`, `returns.process`) join the closed registry, sharing the browser cores.
  The success audits carry command provenance; receipts replay the original result. Every
  counter role already holds `terminal.execute` (#84), so no further grant is needed. Both are
  back-room stock work, so they join `OPERATIONS_WITHOUT_SELLING_HOURS` (MR 7, D8).
- **Web.** The order screen prepares, approves and cancels prepared deliveries and shows the
  requester/approver/executor evidence; returns approve against `approvalReview`. Posting a
  prepared or held delivery, direct receiving and return dispatch appear only at a known
  not-live branch; live, fallback or unknown branches show the counter handoff.

Validation (2026-10-29, disposable PostgreSQL 18): all 16 PostgreSQL suites (266 tests),
including the new `receiving-returns.int-spec.ts`: approval without stock/receipt/invoice,
post pinned to the approval, material edit and intervening receipt make it stale, notes keep it,
concurrent posts/dispatches apply once, self-approval rules, revoked evidence, approver rights
removed during an actual batch-lock wait, injected audit failure rollback and signed execution
end to end with replay and failure rollback. API unit suite 88/1068 + new material spec,
`lint -w api` scanners and the 189-route inventory. After merging develop with MR 6–8 and the
transfer slice (2026-10-29): 20 PostgreSQL suites / 320 tests, API unit 95/1132, web 44/326,
`lint -w api` and the 193-route inventory.

## Supplier-payment evidence provider (2026-10-30)

The real `MandatoryOperationEvidence.bankPayment` provider now resolves private immutable
supporting documents for the explicit online `/purchasing/payments/evidenced` adapter. Upload
requires current `suppliers.pay`, a branch and exact bank-transfer/cheque/card payment material
with explicit invoice allocations. Private bytes, digests, uploader and invoice material are
retained; public image URLs and caller-provided verification flags confer no authority. This
records evidence supplied by staff, without claiming independent bank/provider confirmation.

Recording requires the same uploader's current branch permission and exact persisted material.
Invoice locks precede evidence locks, outstanding balances are checked before writing, and
payment/allocation/settlement, evidence consumption, idempotency and audit share a transaction.
Final checks occur after sequence/audit/idempotency waits. One evidence record returns its
original payment on concurrent/lost-response retries, even under a different retry key; another
binding cannot reuse that key or document. Immutable DB history retains consumed/revoked proof.
Unused incorrect bindings may be revoked and reuploaded; consumed proof stays with the payment.
Cash/other are excluded, and the provider fails closed without this exact operation adapter.

The existing ledger and supplier-page payment/void endpoints remain compatible. The new route
is an explicit integration path; W5's complete attachment UI and legacy caller migration,
local-cash adapters and coordinated physical enforcement remain outstanding. No new approval,
two-person or mandatory evidence-expiry policy is introduced. Independent attendance, clinical
evidence, P2 and production cutover remain deferred. Full endpoint details are in the
[API contract](API_CONTRACT.md#private-supplier-payment-evidence-p1).

Validation includes real PostgreSQL replay/concurrency, all three methods, changed bindings,
tenant/branch/uploader isolation, immutable/revoked evidence, permission changes during invoice
and later sequence waits, audit-failure rollback and legacy supplier-ledger regression coverage.

## MR 9: sale-incident and external-card attempt records

`OfflineSupportRecords` (`terminals/offline-support-records.service.ts`) is the intake for the
rest of the shared `OfflineSupportRecord` stream: `OfflineSaleIncident` notes and
`ExternalCardAttemptRecord` events. `record()` dispatches on the signed `kind`, including D8
acknowledgements, so P5 sync has one entry point. There is no HTTP route yet, so the route
inventory is unchanged. The wire contract is in
[API_CONTRACT.md](API_CONTRACT.md#offline-support-records-p1-sync-intake).

- **Shared checks** (`terminals/support-record-intake.ts`, also used by the hours service):
  exact-key parse, identity bound to the caller's tenant and branch, device clock at most five
  minutes ahead, uploader live at the branch, transaction-scoped locks, Ed25519 against the
  enrollment's pinned key, SHA-256 of the signed payload.
- **One record-ID space** per tenant + enrollment across all three kinds. Incidents and card events
  share `offline_support_record` (unique ID); every kind takes the same record lock and the lookup
  reads both support tables.
- **Conflicts are retained.** The readiness contract says changed-content ID reuse conflicts and
  retains evidence for repair. A changed upload now returns a `conflict` receipt rather than
  throwing, so the caller's transaction commits it to `offline_support_conflict` (one row per
  distinct content, immutable). The original keeps its receipt. This also changes the D8 path:
  MR 7 threw `REPLAY_CONFLICT` and dropped the upload.
- **Card attempts.** Each state change is its own record; several share an `attemptId`. Each state
  carries exactly its own fields (database check too). Events of one attempt are serialized by an
  attempt lock taken before the record lock. An event whose checkout draft, reviewed-sale digest,
  amount, provider reference, linked sale or approval (code and time) disagrees with an earlier
  event of the attempt is held
  as `attempt_mismatch`, so one attempt cannot be charged differently or linked to two sales
  unnoticed. Earlier events are not changed; P5 verification reads the whole attempt.
- **No card numbers.** Descriptions, provider references and approval codes are refused when they
  may contain a card number (`containsCardNumber` in shared, for the desktop to check before
  signing): any Luhn-valid span of 13–19 digits made of whole space- or dash-separated groups, or
  any 13–19 digit window inside one unbroken group longer than 16 digits, so neighbouring digits
  cannot hide one. Some long references are refused too; a refused record is rewritten, a stored
  PAN could never be removed. Audit payloads carry IDs, category/state and amount, never free text or codes.
- **Held, never effective.** Records are `held` (`sale_unverified`, `payment_unverified`,
  `attempt_mismatch`, or `enrollment_revoked` for a revoked or retired device) until P3/P5 verify
  the sign-in, shift, sale and card-machine result they cite. Signed content is immutable and never
  deleted; the outcome moves once. They post no sale, payment, stock, cash or refund effect.

Not done here, and blocked: verifying held records and refusing dependent sale/shift commands
until their evidence is accepted (P3 grants and sign-ins, P4 shifts, P5 sync and drain gates), the
online incident review queue (P5/W-epics), and resolution linkage.

Tests: `offline-support-records.spec.ts` (parsers: every card state's exact fields, amounts,
digests, approval time, card numbers, sizes) and `test/integration/support-records.int-spec.ts`
(PostgreSQL): held persistence and replay with no sale/payment/stock/return effect, a full attempt
lifecycle, every mismatch kind, concurrent events of one attempt, concurrent identical uploads,
conflicts within and across kinds (including a D8 acknowledgement ID), wrong signature, branch,
clock, uploader token and kind, revoked device, audit-failure rollback, immutability and the
per-kind database shape. `hours-evidence.int-spec.ts` now checks D8 conflict retention.

## P3 #49 slice: held evidence verified against issued grants; D11 cutoff

Supplies the P3 half of the #47 readiness item "P3/P5 acknowledgement/grant/manager
verification" and of D11 replacement clearance. Contract:
[API_CONTRACT.md](API_CONTRACT.md#held-offline-evidence-verification-p3).

- **D8 acknowledgements (MR 7) are verified.** `HeldEvidenceVerifier.verifyHoursAcknowledgement`
  binds a held acknowledgement to a grant issued to that exact enrollment (version, nomination,
  device), to the original outage, and to a manager in the grant's `authorizedStaff` with
  `acknowledge_business_hours` and the same preparation and PIN version. The window must stay
  inside the grant's lifetime and inside its mandatory windows. The record moves once to
  `accepted`, or to `rejected` with the reason in `held_reason`. That is the move the MR 7 trigger
  already allows, so there is no migration.
- **Support records (MR 9) get the same grant check.** It covers the sign-in they cite, their work
  session and the staff they name. A failure rejects the record. A pass leaves it `held` for P5's
  sale and card-machine verification. Records held as `enrollment_revoked` or `attempt_mismatch`
  are left for P5 reconciliation.
- **D11, P3's half.** `OfflineActivationClearance` locks the branch nomination and computes the
  old counter's authority cutoff from what was issued (`grant-cutoff.ts`). The cutoff is a
  confirmed revocation or retirement, the latest grant's `expiresAt`, or none if it was never
  issued a grant. Replacement clears only once the cutoff has passed **and**
  `journalRecoveryEvidence` (P5's half) is supplied. P5's half still returns false, so replacement
  still fails closed with `OFFLINE_RECOVERY_EVIDENCE_REQUIRED`. One behaviour changes: a still-enrolled old counter whose
  grants have all expired (or that never had one) now reports that reason instead of
  `PREVIOUS_STILL_ACTIVE`.
- **Issuance cannot race a replacement.** `isNominated` takes a share lock on the nomination row
  that clearance locks for update. An issuance overlapping an activation either completes first,
  so clearance sees its grant, or gets a write conflict (raw 40001, now retried). The retry then
  finds the counter no longer nominated.

Not done here: P5's journal recovery and review, P5 sync and its HTTP intake, and refusing
dependent sale/shift commands until their evidence is accepted. The sign-in and outage evidence
is trusted as P5 hands it over; verifying the journal signatures it comes from is P5's job.

Tests: `held-evidence-verification.spec.ts` (window coverage, exact-key parsing, cutoff instant) and
`test/integration/held-evidence.int-spec.ts` (PostgreSQL, grants issued through
`issueOfflineAuthority`):
- an accepted acknowledgement, decided once and immutable;
- refusals for an unknown grant, another enrollment's grant, version and nomination mismatches, a
  window past expiry, an unprepared manager, a manager without the capability, PIN version and
  preparation mismatches, another counter's sign-in, a sign-in before the grant, and the wrong
  outage;
- a mandatory window respected and one overridden;
- support records held with no business effect, and rejected for each staff, session, window,
  grant and credential failure;
- D11 before expiry, after expiry without and with P5's half, and a revoked old counter;
- an issuance racing an activation.

## Remaining P1 MRs, in order

### MR 4c: product-import stock staging and separate posting

`POST /products/import/stage` is the remote catalog/staging path. It writes products and a
durable `ProductImport.stagedStock` draft, never batches, ledger, running stock or reservations.
The existing `/confirm` keeps legacy not-live imports working, but independently stages stock
when the branch is live, including checkout fallback. Worker stock transactions share-lock the
branch and refuse legacy posting after go-live. The web uses `/stage` for live/fallback or unknown
rollout state and `/confirm` only for known not-live branches.

The draft has a database-maintained material version. Bulk replacement requires the displayed
version and cost access; internal material writes and change-then-revert advance the version too.
The first posting freezes all material and its staging actor. The counter posts the whole draft
or a category at a time, binding that version. Each chunk creates batches and calls StockService
once; saved row/batch identities prevent duplicate receipt on retries and concurrent requests.
Stock effects, posted markers/counters and actor audit share one transaction. Posted chunks retain
their original identities; corrections use ordinary local stock adjustments, not draft replacement
or deletion. Read/post responses redact saved cost without `costs.view`; stock-only executors
can post the server-held values without seeing costs.

Management `/undo` refuses imports with posted stock. `/undo-stock` retains guarded cancellation
of untouched legacy imports and is classified physical. Both paths revalidate live import permission
after document/product/batch locks and again after cascading deletes, so a permission revocation
during a child-row wait rolls back deletion, stock, status and audit. StockService now owns the
legacy ledger deletion too; no import-service stock-write exemption remains. History suppresses
physical web undo for live/fallback branches and requests switching branches for a legacy import
belonging elsewhere. API and web must deploy together for the legacy undo route change.

This is a handler/data split, like MR 4a/4b, not the signed terminal executor. New physical routes
have local policy classifications; production proof/attendance enforcement still waits for the
coordinated P1/P2 cutover. P2 remains outside this change. W5/W8 own the full draft editor, counter
execution screens and onboarding handoff. The additive migration preserves existing import/stock
history; no historical command receipt or terminal executor identity is fabricated.

Validation: PostgreSQL regressions cover staging, categories, retry/concurrency, rollback,
scope, cost redaction, material history, legacy behavior and real cascade lock-wait permission
removal in both undo modes. Focused API import/policy tests and rollout-aware web caller tests
cover strict row validation and management-versus-physical route selection.

MR #61 review fixes (2026-10-27): supplier-price choices are hydrated from the current held
delivery and reset across order/receipt lifecycles. Corrections send the choice only when explicitly
changed. Approvers can confirm the current saved document without rebuilding its form, including
when costs are redacted. Corrections retain omitted supplier notes, exact costs and exception choices
on the server; unchanged costs are not rounded through the form. Confirmation displays the saved
document and explains that unsaved form edits are excluded. Regression validation passed 56 real
PostgreSQL tests across held approvals and purchasing, the complete 181-test web suite before the
final opt-out case, all four final modal regression tests, API/web type checks and tenant/stock checks.

MR #60 review fixes (2026-10-26): persisted approval material uses deterministic document-sized
encoding without incoming-command size limits. Existing digest encoding is preserved, and signed
terminal commands retain their bounds. PostgreSQL regressions cover list/detail, issuance and
execution validation for 500-batch custom and 750-batch full counts. Approved counts offer explicit
fresh approval even with an existing evidence ID, allowing recovery after approver rights change;
prior evidence is retained and current self-approval rules still apply. Review validation passed:
50 PostgreSQL workflow/approval tests, 50 focused API tests, 2 UI recovery tests, API/web types,
tenant/stock scanners and the 166-route inventory.

1. **Separate approval from execution:** done. Stocktakes are split in MR 4a, held requests in
   MR 4b, import staging/undo in MR 4c, and direct adjustments and the import confirm
   classification in MR 4d; no route remains mixed. Remote commercial management and normal
   reservations are retained.
2. **Transactional command execution:** done for the five split physical operations (MR 5).
   Still open:
   - further adapters as more handlers are split (sales/refunds, cash); transfers, prepared
     receipts, supplier returns (P6 slices above) and direct adjustments (MR 4d) are done;
   - ~~persisted provenance for import/background workers and maintenance writers~~ (MR 6);
   - ~~aligning the error body with the shared `TerminalApiError` (`correlationId`/`retryable`)~~
     (`TerminalErrorFilter` on every terminal controller; API_CONTRACT.md "Errors");
   - restricting browser routes to terminals once W1 rollout and P2 are ready.
3. **Readiness evidence and integration:** hours acknowledgements (intake and persistence done in
   MR 7; grant/sign-in verification needs P3/P2), assisted handover, incident
   and card-attempt records (intake and persistence done in MR 9; verification and dependency
   gating need P3/P4/P5), dependency ordering, failure/alternate-path tests and coordinated
   P2/P6 rollout, including attendance/mandatory-evidence providers, D13 authorizations/delegation
   and local activation with D11 clearance, and actual financial-shift binding.
   P5 owns offline business replay and discrepancy settlement.

Production enforcement waits for a usable enrolled desktop client and integrated evidence.
The first MR's declarations do not silently disable browser operations or introduce an owner bypass.
