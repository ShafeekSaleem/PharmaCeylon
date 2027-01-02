# PharmaCeylon API contract (pilot, v1)

## Product-import stock staging (P1 / D-W2)

- `POST /products/import/stage`: same multipart upload, mapping/category decisions and
  Idempotency-Key as `/confirm`, with no physical stock effect. `/confirm` retains legacy
  not-live behavior but auto-stages at desktop-live branches, including checkout fallback. Its
  classification is resolved, not mixed: physical only for that legacy not-live stock posting.
- `POST /products/import/manual` (W5 #67, D-W2 "by entry"): `{ label?, rows }`, the same rows as
  `stock/replace` (at least one), typed in on the web with no file. Requires `products.import` and
  `costs.view` at the selected branch; every product must already exist in the tenant (a product the
  pharmacy doesn't sell yet is added to its products first). Creates a completed, staged import
  (`label` or "Opening stock entered by hand") with no stock effect and returns the draft view
  (`importId`, `version: 1`, rows). It is then replaced, listed in Counter work and posted at the
  counter exactly like a staged import file. `management`; audited `products.import_stock_entered`.
  Accepts an optional `Idempotency-Key` (scope `manual_stock_draft`): a resend of the same body
  returns the first draft and stages nothing, the key with any other body is **400**, and identical
  saves sent together serialize on the key, so one draft is staged. The web sends one key per draft
  as entered.
- `GET /products/import/:importId/stock`: selected-branch draft, version, rows, staging actor
  and first posting time. Requires current `products.import`; saved `costPrice` is null without
  `costs.view`. Row `postedBatchId` is the durable posting result.
- `POST /products/import/:importId/stock/replace`: `{ version, rows }`, at most 20,000 rows.
  Requires `products.import` and `costs.view`. Large drafts may send that JSON document as a
  multipart `file` (20 MB limit). Each row has `rowNumber`, `productId`, `name`, `categoryName`
  (string or null), positive integer `qty`, nonnegative numeric `costPrice`/`sellingPrice`,
  `batchNo`, and `expiryDate` (midnight UTC ISO string or null). Unknown fields and client
  posting identities are rejected. Replacement is allowed only before any row is posted.
- `POST /products/import/:importId/stock/post`: `{ version, categoryName? }`; omit the category
  to post all remaining rows, or send null for the uncategorized group. Physical execution
  requires `products.import` at the selected branch. It uses saved costs, preserving redaction
  for cost-hidden executors. Repeating a selection/version returns its saved batch identities
  without additional stock or audit. Any failure rolls back the entire selected chunk.
- `POST /products/import/:importId/undo` is management-only and refuses posted stock.
  `POST /products/import/:importId/undo-stock` is the physical legacy cancellation path, with
  the import's branch selected. Prior trade/reservations block it. Posted D-W2 drafts retain
  their ledger and require ordinary counter adjustments for corrections.

The history API returns `stockStaged`, pending `unitsStaged` and `stockUndo`. It disables web
stock undo at live/fallback branches and when the selected branch differs. Import job results
describe the original import; the draft/history endpoints supply current posting state.
API and web deploy together for the legacy undo route change. Both physical import routes can
also run as signed terminal commands with original-result receipts (see "Signed terminal
commands" below).

**Job authority (P1 MR 6).** `/confirm` and `/stage` record who started the job: the user, their
access-token version, the selected branch (none = any branch, catalog only) and
`products.import`. The background worker rechecks exactly that before every write transaction.
If the starter's permission was removed, a role or password changed, they signed out
everywhere, or the branch/account was deactivated, the job stops: `GET /products/import/jobs/:id`
reports `status: "failed"` with an explanatory `error`, products/stock committed by earlier
chunks are kept, and a `products.import_stopped` audit event is written. Start a new import for
the rest. `POST /products/nmra-import/confirm` behaves the same way for `nmra.import`
(`products.nmra_import_started` / `products.nmra_import_stopped`). Independent attendance, full desktop screens and enforcement on the browser
routes remain the later coordinated P1/P2/P6 cutover.

## Product prices and barcodes (PD1 #559)

Counters, offline snapshots and reports keep charging the price on each **batch**. The product
holds the price people set, and a change is carried to the batches in the same transaction.

- `GET /products/:id/prices`: `sellingPrice` (every branch), `maxRetailPrice` (NMRA maximum for
  later deliveries), and per active branch `ownPrice`, the effective `price`, `unitsHeld` and
  `stockPrices` (what the stock on the shelf sells at now). `marginPercent` and `lastCost` are null
  without `costs.view`. `GET /products/:id/prices/history` lists changes, newest first.
- `PATCH /products/:id/prices` (`products.price`, owner and manager by default):
  `{ sellingPrice?, maxRetailPrice?, branchPrices?: [{ branchId, sellingPrice | null }], applyTo?,
  maximumAppliesTo? }`. `applyTo` is `stock` (default: everything held now and every later
  delivery) or `deliveries`. A null branch price returns the branch to the shared price; a null
  maximum clears it. A price over the maximum is **400** `PRICE_OVER_MAXIMUM`. A first maximum
  also covers the stock held now; a revised one covers only later deliveries, unless
  `maximumAppliesTo: "stock"`. No batch is ever priced above the maximum it arrived under.
- `GET /products/barcodes/lookup?code=`: `{ code, match: { code, quantity, label, product } | null }`.
  `quantity` is how many sellable units one scan stands for.
- `POST /products/:id/barcodes` `{ code, quantity?, label?, isPrimary?, moveHere? }`,
  `PATCH|DELETE /products/:id/barcodes/:barcodeId` (`products.manage`). One code belongs to one
  product per tenant: a taken code is **409** `BARCODE_TAKEN` with `owner: { id, name, isActive }`,
  and `moveHere: true` takes it from there. A register row nobody sells never blocks a shop
  product. UPC-12 and the same code with a leading zero are one code.
- `GET /products/barcodes/clashes`: products still showing a code another product owns.
  Counters and offline snapshots get `barcode: null` for such a product, so a scan finds the owner.
- `startingPrice` on purchase order lines and `GET /inventory/stock` rows: what new stock sells for
  at the branch unless another price is typed (the branch's own price, else the product's, never
  above its maximum). Naming a code a product already has keeps its quantity and label.
- `POST /products` no longer needs a `sku` (the next `ITM-00001` is given) and accepts
  `extraBarcodes: [{ code, quantity }]`, `sellingPrice` and `maxRetailPrice`; the two prices need
  `products.price`. `Product.barcode` mirrors the main code.
- `GET /products` and the export take `view`: `medicine`, `other`, `low`, `no_barcode` or `no_price`.
  `q` matches when every word is found somewhere in the name, generic name, maker, strength, codes
  or other names. Rows carry `price` (what this branch charges) and `stockPrices`.
- `GET /products/summary`: `{ total, reference, medicines, otherItems, lowOrOut, noBarcode, noPrice }`
  for the selected branch.
- Own codes and labels: `GET /products/barcodes/queue` (products with no code, most in stock first),
  `POST /products/barcodes/own` `{ productIds }` makes an EAN-13 starting 20 for each one without a
  code (`products.manage`), `GET /products/labels?ids=` returns what a label can say at the branch.
- Unknown scans: `POST /products/barcodes/unknown` `{ code }` from a counter (`sales.pos_use`) answers
  `{ recorded, product }`; `GET /products/barcodes/unknown` lists them and
  `POST /products/barcodes/unknown/:id/ignore` hides one. A row goes when a product gets the code.
- Quick edit: `GET /products/quick-edit`, `/counts` and `/prices` read; `POST /products/quick-edit`
  takes up to 50 `rows` (`sellingPrice` + `priceWas`, `reorderLevel`, `barcode`) and answers one
  result per row. `priceWas` that no longer matches refuses that row with `PRICE_MOVED`.
- `GET /products/category-guess?name=&genericName=`: the category a new product probably belongs
  in, or null. Sending `genericName` says it is a medicine.
- `POST /products/reference/:id/add`: takes a register row into the shop's products with its price,
  barcodes, pack and category in one step. A row that needs a look first is **409**
  `REFERENCE_REVIEW`; send `acknowledgeWarnings: true` to go ahead.
- `PATCH /products/:id` also takes `prices` (the body of `PATCH …/prices`, needs `products.price`)
  and `barcodeChanges: { remove: [barcodeId], add: [{ code, quantity?, label?, isPrimary?, moveHere? }] }`.
  Details, prices and barcodes are saved together or not at all. `unitHolds` is how many tablets or
  capsules one sold unit holds (10 in a strip of 10); it is shown to people and never divides stock.
- `GET /products/:id/detail` includes `insights`: units and amount sold in 30 days at the branch
  (amount only with `sales.view`), the usual supplier, and per branch the quantity, the next batch
  to expire, days of stock left and what is on order.

Single reference for the web team. The machine-readable contract is the **OpenAPI document** served by the API.

The desktop/offline v1 contract and revised D10 remote-management/local-execution boundary are defined in
[POS_V1_CONTRACT.md](POS_V1_CONTRACT.md) with the
[operational mutation inventory](POS_OPERATIONAL_MUTATIONS.md). P0 adds shared contracts
and fixtures; existing endpoints below retain their current behaviour until P1–P6 implement them.
The approved [operational-readiness amendment](POS_V1_OPERATIONAL_READINESS.md) adds revised D8
business-hours acknowledgement, D13 remote authorization/local activation, payment/incident evidence
and recovery gates. These describe future interfaces, not live API endpoints.

## Base URL and prefix

- Local API default: `http://localhost:3001`
- All REST routes are under **`/api/v1`** (global prefix).

## OpenAPI / Swagger

- **Swagger UI**: `{API_ORIGIN}/api/v1/docs`  
  Example: `http://localhost:3001/api/v1/docs`
- Disable in a given process with `OPENAPI_ENABLED=false` (see `apps/api/.env.example`).

Controllers are annotated incrementally; sales routes include the richest operation docs. Regenerate or extend decorators on other modules as endpoints stabilize.

## Auth and branch context

- **`POST /api/v1/auth/login`**: JSON body `{ "email", "password" }`, plus `"client": "phone"` from the owner and manager phone app (M2 #398). A phone login is refused with 403 unless the person is an owner or manager, is listed as `kind: "phone"` in `GET /auth/me/sessions`, keeps that mark when it rotates, refreshes for up to `JWT_PHONE_REFRESH_TTL_SECONDS` (default 7 days) without use, and its refresh is refused once the person is no longer an owner or manager. `AppUser.email` is **globally unique**; the server loads the user by email and derives `tenantId` from that row (subdomain-based routing can be added later without changing this contract).
- Browser flow uses **httpOnly cookies** and **CSRF** (`X-CSRF-Token` echoing the `pc_csrf` cookie). See existing web `auth-client` / API security modules.
- Branch scoping uses **`x-branch-id`** on requests that require a branch (same as today).

### Password recovery

Three `@Public()`, individually throttled endpoints. No branch header, no tenant context — the requester is signed out and `AppUser.email` is globally unique, so the emailed token is the only credential (same shape as staff invitations).

| Endpoint                                   | Throttle | Notes                                                              |
| ------------------------------------------ | -------- | ------------------------------------------------------------------ |
| `POST /api/v1/auth/password-reset/request` | 5 / min  | Body `{ "email" }`. Always `200 { ok: true }`.                      |
| `GET /api/v1/auth/password-reset/:token`   | 20 / min | Pre-flight check. Returns `{ email (masked), expiresAt }` or `400`. |
| `POST /api/v1/auth/password-reset/confirm` | 10 / min | Body `{ "token", "newPassword" }`.                                  |

**Semantics**

- **The request endpoint never reveals whether an account exists.** Unknown addresses and suspended accounts return the same `{ ok: true }` and send nothing. Clients must not word their UI in a way that reintroduces the leak.
- Tokens are stored as a **SHA-256 hash**; the raw value exists only in the email. Single-use, 30-minute TTL, and issuing a new one retires any outstanding tokens for that user.
- Confirm applies the tenant's `passwordMinLength` / `passwordRequireNumberOrSymbol` policy, clears `failedLoginAttempts` / `lockedUntil`, then **hard-revokes every session** (`tokenVersion` bump) — the user is signed out on all devices and must sign in again.
- Every failure mode (expired, spent, forged) returns one identical `400`.

## Idempotency (money / stock mutations)

Send optional header **`Idempotency-Key`** (max 128 characters, trimmed). Keys are scoped per **`tenantId` + `userId` + operation scope** so two users do not collide.

| Operation        | Scope (internal)   | HTTP                                              |
| ---------------- | ------------------ | ------------------------------------------------- |
| POS checkout     | `checkout`         | `POST /api/v1/sales/checkout`                     |
| Goods receipt    | `receive_goods`    | `POST /api/v1/purchasing/purchase-orders/receive` |
| Transfer ship    | `transfer_ship`    | `POST /api/v1/transfers/:id/ship`                 |
| Transfer receive | `transfer_receive` | `POST /api/v1/transfers/:id/receive`              |
| Prepared refund  | `sale_refund_execute` | `POST /api/v1/sales/refund-requests/:id/execute` |
| Supplier cash payout | `supplier_cash_payout_execute` | `POST /api/v1/purchasing/cash-payouts/:id/execute` |
| Product import   | `product_import`   | `POST /api/v1/products/import/confirm`            |
| Supplier payment | `supplier_payment` | `POST /api/v1/purchasing/payments`                |
| Write-off request | `held_adjustment_request` | `POST /api/v1/inventory/adjustment-requests` |
| Stock adjustment | `stock_adjustment` | `POST /api/v1/inventory/adjustments`              |
| Opening stock by hand | `manual_stock_draft` | `POST /api/v1/products/import/manual` (optional) |
| Refused-entry decision | `offline_journal_settlement_prepare` | `POST /api/v1/offline-journal-reviews/:id/settlements` |

**Semantics**

- First request with a key performs the mutation and records the key → resource id.
- Retries with the **same** key return the **same** resource (replay).
- Reusing a key for a **different** logical operation (e.g. different PO on receive, different transfer id on ship/receive) returns **400** with a clear message—do not silently post twice.
- `checkout` keys can be sealed: `POST /sales/checkout/resolve` records scope `checkout_sealed`
  for the seller's key once nothing landed under it, and checkout then refuses that key with 409
  `CHECKOUT_SEALED` ("Desktop enrollment and staff sessions", "Unconfirmed sales").
- `stock_adjustment` keeps the first request's body with the key (`idempotency_record.request_body`) and replays only an identical body at the same branch; any other body is the 400. `held_adjustment_request` compares against the held adjustment's saved payload. `offline_journal_settlement_prepare` keeps `{ reviewId, decision, reason }` and replays the settlement only for the same entry, decision and reason.

## Private supplier-payment evidence (P1)

These online endpoints require `suppliers.pay`, a selected branch (`x-branch-id`) and current
branch authority. They add an explicit evidence-backed recording path; the existing ledger
and supplier-page payment/void endpoints keep their existing behavior until a coordinated
client cutover. Actual branch cash remains a local physical action. This slice does not
activate terminal or attendance enforcement.

- `POST /api/v1/purchasing/payment-evidence`: multipart `file`, `evidenceId` (client UUID for
  retry), and `payment` (JSON). The file must be a PDF, JPEG, PNG or WebP, at most 5 MB.
  Bytes are stored privately with an immutable SHA-256 digest, uploader, tenant and branch.
  Public upload URLs and client claims such as `verified: true` are not accepted.
- `GET /api/v1/purchasing/payment-evidence/:id`: authorized attachment download with
  `Cache-Control: private, no-store`; no public file URL is issued.
- `POST /api/v1/purchasing/payment-evidence/:id/revoke`: exact body `{ "reason": "..." }`,
  at most 500 characters. The uploader or a currently authorized tenant manager can revoke
  unused evidence. Consumed evidence stays retained; correct the original ledger payment
  through its normal workflow. Identical file bytes can be rebound after revoking an unused
  incorrect upload; one active/consumed document cannot support multiple payment records.
  This is deliberate: one proof backing two payments is how a payment gets recorded twice.
  Where a bank statement lists several supplier payments, upload a per-payment page, extract or
  screenshot for each one.
- `POST /api/v1/purchasing/payments/evidenced`: exact body `{ "evidenceId": "...", "payment": ... }`.
  Accepts `Idempotency-Key` in scope `supplier_evidenced_payment`. Returns the normal payment
  row plus `evidenceId` and `evidenceDigest`. Identical retries, including a later different key,
  return the already linked payment without another settlement or success audit.

The exact `payment` object requires all seven fields below and rejects unknown fields:

```json
{
  "supplierId": "supplier-uuid",
  "paidOn": "2026-10-30",
  "amount": "25.00",
  "method": "bank_transfer",
  "reference": "BANK-123",
  "notes": null,
  "allocations": [{ "invoiceId": "invoice-uuid", "amount": "25.00" }]
}
```

Methods are `bank_transfer`, `cheque` and `card`; `cash` and `other` are excluded. Money is
positive decimal text with at most two decimal places. Require a nonempty reference (at most
100 characters), `notes` as text (at most 1000 characters) or null, and 1–250 distinct explicit
invoice allocations summing to the payment amount. No implicit oldest-due allocation is used.
The upload response returns canonical payment material (normalized UUIDs/money/text and sorted
allocations); use that material unchanged when recording.

Upload and recording bind the supplier, method, date, amount, reference, notes and allocations
to the exact branch invoices and their material identity/total. Recording locks invoices and
evidence, checks current outstanding amounts, uploader ownership and live permission, then
commits payment, allocation, settlement, document consumption, idempotency and success audit
together. Authority and binding are rechecked after later database waits. Changed/revoked,
wrong-tenant/branch/uploader or consumed-for-another-write evidence is refused with 403
`PAYMENT_EVIDENCE_REQUIRED` and a message naming the cause. An invoice whose number, date or
total changed after upload makes the evidence unusable: revoke it and upload again. Reusing an
idempotency key for another binding returns 409. Upload intake itself never settles an invoice.
The document is an attributed supporting record; it does not assert independent bank settlement
verification. W5 still owns the complete attachment/review UI and legacy caller migration.

## Signed terminal commands (P1, desktop contract v1)

How an enrolled desktop counter executes a physical operation and recovers its original
result. The P2 desktop client is built against this section and the shared types in
`packages/shared/src/terminal-command-execution.ts` (`TerminalCommandPrepareRequest`,
`TerminalCommandExecuteRequest`, `OnlineCommandReceipt`, `SignedOperationBody`,
`SignedOperationResult`). Enrollment and staff-session binding use the existing
`TerminalTrustService` protocol (`terminal_enrollment` / `terminal_session` challenges), exposed
over HTTP by P2; see "Desktop enrollment and staff sessions" below. PIN sign-in belongs to P2.

**Attendance.** `attendanceProofId` must name a proof recorded through
`POST /terminals/attendance-proofs` for this command's challenge (purpose `command`). Without one
the server answers `LOCAL_ATTENDANCE_UNAVAILABLE`. The browser routes for these operations are
unchanged and are not yet restricted to terminals.

**Operating hours (P1 MR 7, revised D8).** After attendance, the server checks the branch's
selling hours for operations that sell or open a shift: the structured weekly hours (W7), dated
exceptions including confirmed gazette holidays, the owner's mandatory limits and unrevoked
business extensions, in the branch's timezone at authorization time. Back-room stock operations
(stocktake post, held write-off post, held delivery post, import stock post and undo, transfer
dispatch and receipt, prepared receipt post, supplier return completion, direct adjustments, and
quarantine/release)
are reviewed as not selling-time restricted; every other operation,
including any added later and not reviewed, is hours-checked. Online commands never carry an
hours exception: `operatingHoursExceptionId` must be `null` (`INVALID_COMMAND` otherwise). The
online remedy for after-hours selling is a business extension approved on the web; the
device-signed D8 acknowledgement is offline-outage evidence only.

### Endpoints

Both take a Bearer staff token and `x-branch-id`, pass the normal guard chain, and return 200.
The route permission is `terminal.execute`. By default it goes to owner, manager and inventory
clerk, and to every role holding one of the v1 operation permissions. It is only a gate: each
command also needs its own operation permission, and both are rechecked live inside the
transaction.

- `POST /terminal-commands/prepare` — body `{ workSessionId, operation, body,
  approvalEvidenceId, pharmacistEvidenceId, operatingHoursExceptionId }` (exactly these keys).
  Checks the staff session, the operation's permission and the strict body, then returns an
  unsigned `OnlineTerminalCommand` with a server-issued `commandId`, single-use `serverNonce`
  and a 2-minute `issuedAt`/`expiresAt` window. No business effect.
- `POST /terminal-commands/execute` — body `{ command: Signed<OnlineTerminalCommand>,
  attendanceProofId }` (exactly these keys). Returns an `OnlineCommandReceipt`, for the first
  execution and for every replay.
- `POST /terminal-commands/pharmacist-cosigns` — body `{ workSessionId, operation, body,
  pharmacistUserId, pin }` (exactly these keys). A registered pharmacist co-signs one clinical
  command for the person signed in at this counter. Returns `{ pharmacistEvidenceId,
  pharmacistUserId, pharmacistRegistrationId, expiresAt }` (below, "Pharmacist co-sign").

### v1 operations

| `operation` | `body` (exact keys) | `approvalEvidenceId` | Permission |
| --- | --- | --- | --- |
| `POST /api/v1/stocktakes/:id/post` | `{ stocktakeId }` | the stocktake's current approval | `stocktakes.review` |
| `POST /api/v1/stocktakes/:id/start` | `{ stocktakeId }` | `null` | `stocktakes.use` |
| `POST /api/v1/stocktakes/:id/submit` | `{ stocktakeId }` | `null` | `stocktakes.use` |
| `POST /api/v1/stocktakes/:id/complete` | `{ stocktakeId }` | `null` | `stocktakes.review` |
| `POST /api/v1/inventory/held-adjustments/:id/post` | `{ heldAdjustmentId }` | the request's current approval | `inventory.write_off` |
| `POST /api/v1/purchasing/held-deliveries/:id/post` | `{ heldDeliveryId }` | the delivery's current approval | `purchasing.receive` |
| `POST /api/v1/products/import/:importId/stock/post` | `{ importId, version, selection, categoryName }` | `null` | `products.import` |
| `POST /api/v1/products/import/:importId/undo-stock` | `{ importId }` | `null` | `products.import` |
| `POST /api/v1/transfers/:id/ship` | `{ transferId }` | the transfer's `executionApprovalId`; `null` only while approval is waived (below) | `transfers.manage` |
| `POST /api/v1/transfers/:id/receive` | `{ transferId, dispatchApprovalId, lines: [{ transferItemId, qty, receivedQtyBefore }] }` | `null` | `transfers.manage` |
| `POST /api/v1/sales/refund-requests/:id/execute` | `{ refundRequestId }` | the request's `executionApprovalId`; `null` when it needs no approval (below) | `sales.refund` |
| `POST /api/v1/purchasing/cash-payouts/:id/execute` | `{ cashPayoutId }` | the payout's `executionApprovalId` (always issued on approval) | `suppliers.pay` |
| `POST /api/v1/customers/:id/payments` | `{ customerId, amountMinor, allocations: [{ saleId, amountMinor }], reference, notes }` (cash; `allocations` empty pays the oldest first, otherwise they add up to `amountMinor`) | null | `customers.collect_payment` |
| `POST /api/v1/customers/:id/payments/:paymentId/void` | `{ customerId, customerPaymentId, reason }` (a cash payment) | null | `customers.void_payment` |
| `POST /api/v1/sales/:id/void` | `{ saleId, reason, reversalConfirmed }` | the manager's approval of this sale and reason (`POST /sales/:id/void-approvals`) | `sales.pos_use` |
| `POST /api/v1/purchasing/prepared-receipts/:id/post` | `{ preparedReceiptId }` | the prepared delivery's current approval | `purchasing.receive` |
| `POST /api/v1/returns/:id/complete` | `{ goodsReturnId }` | the return's latest approval | `returns.process` |
| `POST /api/v1/inventory/adjustments` | `{ kind, movementType, productId, batchId, newBatch, qty, reason, fromQuarantine }` | `null` | `inventory.manage` to add stock, `inventory.write_off` to write it off |
| `POST /api/v1/inventory/batches/:id/quarantine` | `{ batchId, qty, reasonCode, reason }` | `null` | `inventory.quarantine` |
| `POST /api/v1/inventory/batches/:id/release-quarantine` | `{ batchId, qty, reason }` | `null` | `inventory.release_quarantine` |
| `POST /api/v1/inventory/batches/:id/confirm-expiry` | `{ batchId, expiryDate }` (`YYYY-MM-DD`) | `null` | `inventory.manage` |
| `POST /api/v1/prescriptions` | `{ rxNumber, patientName, doctorName, doctorRegNo, issuedOn, validUntil, customerId, notes }` | `null` | `prescriptions.create`, plus a current SLMC registration; with a pharmacist's co-sign, `sales.pos_use` and the co-signer's registration (below) |
| `POST /api/v1/prescriptions/:id/check` | `{ prescriptionId, revision }` | `null` | as for recording one: a registered pharmacist's own registration, or their co-sign |
| `POST /api/v1/offline-stock-cases/resolutions/:id/execute` | `{ resolutionId, counts: [{ batchId, countedQty }] }` (`counts` empty unless the plan is `count_and_correct`) | the plan's `executionApprovalId` (always required) | `inventory.manage` ([P5 #51](#offline-stock-case-resolution-p5-51)) |

Direct adjustments: every key is present. `movementType` is `adjustment_in`/`adjustment_out` for
a `correction` (which also needs a `reason`) and `null` otherwise. `batchId` is `null` only with
`newBatch: { batchNo, expiryDate: "YYYY-MM-DD", costPriceMinor, sellingPriceMinor, supplierId }`,
which only an increase may carry; prices are LKR minor units. `reason` and `batchNo` are exact,
trimmed text; `fromQuarantine` is a write-off option. The grant follows the signed direction. A
write-off that needs approval is refused (`WRITE_OFF_APPROVAL_REQUIRED`) with no effect, receipt
or spent nonce; it goes through a held request instead (**held over-limit write-off**, below).
Each command is its own adjustment: a
retry of the same command replays the original result (`stock_adjustment.posted` with `batchId`,
`movementType`, `qty`, `stockReferenceId`), and a distinct command adjusts again. The
`inventory.adjustment` audit carries the command provenance.

Quarantine and release (P6 #173): every key is present on both signed bodies. `qty: null` means
"all available to hold" (quarantine) or "all held" (release), matching the browser routes. `reason`
is exact trimmed text (max 512) or `null`; it is required (non-null, non-empty after trim) when
`reasonCode` is `other`. `approvalEvidenceId` must be `null`. A batch with nothing left to hold, an
expired batch on release, or a missing batch is refused before stock moves. Results are
`batch.quarantined` and `batch.quarantine_released` with `stockReferenceId`; a retry replays the
original receipt. The `batch.quarantined` / `batch.quarantine_released` audits carry command
provenance when posted through a signed command. **Offline (counter client):** quarantine and
release are not offline journal commands (`docs/POS_OPERATIONAL_MUTATIONS.md` — general stock
operations stay blocked offline). The desktop never queues them on the sale journal; it posts
through `SignedCommandService`, which calls `POST /terminal-commands/prepare` and `execute` only
while `terminalConnectivity` in `packages/shared/src/terminal-contracts.ts` is `online`
(`partial_outage` until the API is reachable, the staff session is authenticated and journal sync
is complete — see `packages/shared/test/terminal-contracts.test.cjs`).

**Held over-limit write-off:** over-threshold or unauthorised direct write-offs at the counter are
refused (`WRITE_OFF_APPROVAL_REQUIRED`) with no held row. The web holds the request
(`adjustment-requests`, management). After `accept`, the item appears in Counter work; posting is
signed `held-adjustments/:id/post` with the displayed approval. Error states match other held
documents: stale approval on post, permission on prepare/execute, insufficient stock leaves the
approval intact.

Prescriptions (clinical): a current SLMC registration recorded by an owner
(`admin/pharmacist-registrations`) at the branch, with an active account and a role there, is
needed. It is either the signed session's staff member's own (`pharmacistEvidenceId: null`), or a
registered pharmacist's who co-signed with their PIN (`pharmacistEvidenceId` set; "Pharmacist
co-sign" below). No role, permission or ownership substitutes for it: an owner or manager with no
registration and no co-sign is refused with `PHARMACIST_REQUIRED`, with no effect, receipt or spent
nonce, and so is a command prepared before the registration was revoked. Every key is present:
`rxNumber`, `doctorRegNo`, `validUntil`, `customerId` and `notes` may be `null` (a `null`
`rxNumber` is allocated `RX-#####` from the branch sequence). Text is exact and trimmed with the
browser route's limits, dates are `YYYY-MM-DD`, and `validUntil` may not precede `issuedOn`.
Result: `{ type: "prescription.recorded", prescriptionId, rxNumber, pharmacistRegistrationId }`,
the registration relied on (the co-signer's when co-signed).
Each command is its own prescription, and a retry replays the original result. The
`prescription.recorded` and `terminal.command_executed` audits carry the command provenance:
`pharmacistRegistrationId`, `pharmacistUserId` (whose registration that is) and
`pharmacistEvidenceId` (the co-sign spent, or `null`), separately from the actor, who is the
session's staff member. A `null` `validUntil` means the doctor wrote none: the pharmacy's rule
(`prescriptionValidityMonths`) sets it as it is recorded.

**Checking a recorded prescription** (`POST /prescriptions/:id/check`) is the same clinical evidence
for one nobody has checked: recorded on the web before #295, or corrected since. `revision` is the
one on the counter's screen, so a check covers the details the pharmacist saw: 409
`PRESCRIPTION_CHANGED` after a correction, `PRESCRIPTION_ALREADY_CHECKED`, `PRESCRIPTION_CANCELLED`.
Result: `{ type: "prescription.checked", prescriptionId, rxNumber, pharmacistRegistrationId }`. Audit
`prescription.checked`. It can't be undone; only a correction clears it.

**Hours.** Both follow a counter sale's rule, not the selling-hours check of other signed
operations: a mandatory limit refuses them (`OUTSIDE_OPERATING_HOURS`), while routine closing time
and hours nobody has set yet don't, because the sale they belong to goes ahead then too.

**Pharmacist co-sign** (P1 #47). A cashier records a prescription with a registered pharmacist's
PIN, without the pharmacist switching in:

1. `POST /terminal-commands/pharmacist-cosigns` with the exact body the command will carry, the
   pharmacist (from `GET /sales/pos/approvers`, which lists only registered pharmacists) and their
   PIN. The caller's open counter session (`workSessionId`), `terminal.execute` and `sales.pos_use`
   are checked first (`SESSION_INVALID`, `PERMISSION_DENIED`). The PIN is then checked as at
   checkout: the co-signer needs `prescriptions.create` at the branch, and a wrong PIN counts towards
   their own lockout and is **403** `APPROVER_PIN_INCORRECT`, `APPROVER_PIN_LOCKED` or
   `APPROVER_PIN_SWITCHED_OFF` (no PIN set: their login password, as at checkout). Last, the
   co-signer needs a current registration at the branch, or **403** `APPROVER_NOT_QUALIFIED`. The
   co-sign issued is bound to the tenant, branch, counter session, the person signed in there,
   the operation and a SHA-256 of `canonicalJson({ operation, body })`. It expires after 5 minutes
   and is audited (`pharmacist_cosign.issued`, with the co-signer and registration).
2. `prepare` and `execute` the command with `pharmacistEvidenceId` set to it. A co-signed command
   needs `sales.pos_use` from the signed-in person instead of `prescriptions.create`; everything
   else (terminal proof, attendance, hours, live authority) is unchanged. Inside the execution
   transaction the co-sign is locked and must match the command's session, staff member, operation
   and body and be unspent and unexpired, or **403** `COSIGN_INVALID`. The co-signer's registration
   is checked again with the same share lock as any clinical check (`APPROVER_NOT_QUALIFIED`), and
   the co-sign is marked spent by this command with the registration relied on. A refusal rolls all
   of it back, so only a command that succeeds spends a co-sign; a second command cannot use it.
3. A lost response is resent identically and replays the original receipt; the receipt is looked up
   before any clinical check, so the spent co-sign is not needed again. `COSIGN_INVALID` and
   `APPROVER_NOT_QUALIFIED` on a resend prove the command never ran.

The PIN is used only by step 1. It is not stored, and not part of the co-sign, the signed body, the
request digest, the receipt or any audit. Co-signs are retained: they are spent once, otherwise
immutable, and never deleted (database trigger). The browser `POST /prescriptions` takes its own
PIN co-sign in the body, checked on the request like checkout's (#295, "Prescription recording on
the web").

Import posting: `selection: "all"` posts every remaining staged row and needs
`categoryName: null`; `selection: "category"` posts one category (`categoryName: null` means
uncategorised rows). `version` is the displayed staged-stock version.

Transfers: dispatch is signed at the **source** counter (`x-branch-id` and the command identity =
source branch) and receipt at the **destination** counter (both = destination branch); the
enrollment is branch-bound, so a source device cannot book stock in at the destination. Dispatch
carries `approvalEvidenceId: null` only when the transfer is approved with no evidence and the
tenant has `approvalRequiredForBranchTransfers = false` — re-read in the transaction; anything
else needs the exact approval (`APPROVAL_REQUIRED` / `APPROVAL_INVALID`). Receipt pins the
dispatch with `dispatchApprovalId` (the transfer's `executionApprovalId`, `null` if waived) and
counts each line once: `receivedQtyBefore` is the line's `receivedQty` the counter saw, and a
mismatch is **409** (never a second receipt). Results: `{ type: "transfer.dispatched",
transferId, approvalId, dispatchedQty, effect }` and `{ type: "transfer.received", transferId,
dispatchApprovalId, status, receivedQty }`.

Prepared refunds: the counter executes a request prepared remotely (stock back, money out). It
needs approval evidence when the request was prepared at or over
`approvalRequiredReturnThreshold`, or the threshold has since been lowered to its amount;
otherwise `approvalEvidenceId` must be `null`. Cash movement is resolved from the request (its
`refundMethod`, or the sale's payments), so a cash refund is classified as branch cash. Result:
`{ type: "sale_refund.executed", refundRequestId, approvalId, goodsReturnId, amountMinor,
refundedTo: [{ method, amountMinor }], effect }` (LKR minor units). A request executes once: a
later distinct command gets `effect: "already_applied"` with an empty `refundedTo`.

Supplier cash payout execute always requires the pinned `executionApprovalId` as
`approvalEvidenceId` (management action `supplier_cash_payout.execute`). Result:
`{ type: "supplier_cash_payout.executed", cashPayoutId, approvalId, supplierPaymentId,
supplierPaymentNo, amountMinor, effect }`. `supplierPaymentNo` is the ledger's per-tenant payment number
(`PAY-00001`, unique per tenant, allocated in the same transaction); a replay returns the same one.
The cash-payout view carries it too, as `supplierPaymentNo` (null until executed). Cash leaves the executor's open till shift; replay returns the same receipt
with `effect: "already_applied"`. Before posting the ledger payment the server update-locks the open
shift and refuses with 409 `INSUFFICIENT_DRAWER_CASH` when expected cash is below the payout amount.
A payout of exactly the expected balance is allowed.
`pharmacistEvidenceId`
must be `null` for every v1 operation except prescriptions (a pharmacist's co-sign, above), and
`operatingHoursExceptionId` must be `null` for every v1 operation. Any other operation,
key, type or coercion is `INVALID_COMMAND`.

### Work waiting at the counter (P2b)

`GET /api/v1/counter-work` (`x-branch-id`; `terminal.execute`; a `@CounterRoute()`) lists what was
approved on the web and waits for this branch's counter to execute. It is read-only and projects
the existing documents (no model of its own): approved prepared receipts and held deliveries on a
receivable order, approved transfers leaving this branch (approval present, or waived by
`approvalRequiredForBranchTransfers`), transfers on their way here, refund requests the refund list
calls `readyAtCounter` (plus open ones whose approval was revoked), approved stocktakes, approved
held write-offs, **held write-offs still `awaiting_approval` or recently `rejected`**
(`COUNTER_REJECTED_HELD_WRITE_OFF_VISIBLE_DAYS` in `@pharmaceylon/shared`; read-only;
`heldAdjustmentStatus`, no pinned `approvalEvidenceId`; display-only — do not POST
`held-adjustments/:id/post` or treat `operation` as executable when `task.nextAction.executable`
is false), approved supplier returns, staged import
stock not yet posted, and approved offline stock case plans (`stock_case`, P5 #51; `reference` is the
sale's invoice number). Each kind is listed only to a caller holding that operation's own permission
at the branch; `amount` on purchasing, write-off and supplier-return items is `null` without
`costs.view`.

Each item: `{ kind, id, reference, subject, lineCount, amount, readyAt, requested, approved,
dispatched, approval: { evidenceId, approvedVersion, currentVersion, state, changes }, operation,
task, heldAdjustmentStatus? }`, newest first. `requested` / `approved` / `dispatched` are `{ name, at }` or `null`.
`state` is `matches` (the pinned approval's version and material digest equal the document now),
`changed` (something moved since approval, e.g. the order under a held delivery; `changes` names
what, in words), `revoked`, or `not_needed`. Execution itself still goes through
`POST /terminal-commands/prepare` and `POST /terminal-commands/execute` with
`task.signedExecution.operation`, which re-checks everything.

Response headers: `X-PharmaCeylon-Counter-Work-As-Of` (ISO snapshot time for the whole list) and
`X-PharmaCeylon-Counter-Work-Contract-Version` (`1` today), exposed through CORS on the API.
`task.freshness.asOf` duplicates the snapshot time for same-origin and counter clients. Types and
the W11/P6 coverage matrix live in `@pharmaceylon/shared` (`counter-work.ts`) and
[COUNTER_WORK_COVERAGE.md](COUNTER_WORK_COVERAGE.md).

**`task` (additive, contract v1).** Aligns Counter work with W11 daily-work kinds and P6 operation
screens without a second task store:

- `stage`: `ready_for_execution` when approval is usable, otherwise `blocked_approval` when
  `approval.state` is `changed` or `revoked`.
- `dailyWorkKind`: the shared `DailyWorkKind` for this executable step (e.g. `held_delivery.post`,
  `sale_refund.execute`).
- `destination` / `destinationStatus`: the P6 desktop screen (`receiving`, `held_write_off`, …) and
  whether that screen is `available` or `planned` in the shipped client (refund is `available`;
  other kinds are `planned` until P6 Stage 2).
- `nextAction`: `{ label, executable }` — human text for the card/header; `executable` is false when
  approval is blocked or the P6 screen is still `planned`.
- `blocker`: `null`, or `{ code, message }` on the row. Only `APPROVAL_STALE` and
  `APPROVAL_INVALID` appear here (list rows are executable documents or broken approval).
  `PERMISSION_DENIED`, `ONLINE_REQUIRED`, `TERMINAL_REQUIRED` and the rest surface only at
  prepare/execute, not as row blockers.
- `freshness`: `{ asOf, evidenceAt, stale }` — `asOf` matches the list response header;
  `evidenceAt` is the approval timestamp when known (`approved.at`), otherwise `null` (never
  `readyAt`); `stale` is true when approval no longer matches.
- `offline`: `list` and `execution` are `online_only`; while `terminalConnectivity` is
  `partial_outage`, the client may show the last successful list as **read-only** keyed off
  `freshness.asOf` and must not invent central completion or refresh approval offline.
- `signedExecution`: `{ operation, approvalEvidenceId, dispatchApprovalId, bodyIdKey }` — the
  operation route, evidence to pin on prepare/execute, and the exact body key for this document id
  (retry and stale-evidence display only; full bodies still come from prepare). For every kind
  except `transfer_receive`, `approvalEvidenceId` is the management evidence when
  `approval.state` is `matches`, otherwise `null`. For `transfer_receive`,
  `approvalEvidenceId` is always `null`; the dispatch approval is `dispatchApprovalId`
  (the transfer's `executionApprovalId`, or `null` when waived).
- `executeErrors`: when `blocker` is set, the `prepare` and `execute` phases that would refuse with
  the same `code` (no new error codes).

**Error states at execution** (unchanged terminal filter codes): missing or withdrawn permission
`403` `PERMISSION_DENIED` (items the caller cannot execute are omitted from the list);
stale/changed approval `APPROVAL_STALE`; revoked or missing evidence `APPROVAL_INVALID` /
`APPROVAL_REQUIRED`; document no longer on this branch `404` / domain not-found bodies; remote or
non-counter callers on physical routes `TERMINAL_REQUIRED` / `REMOTE_SESSION_DENIED`; offline
attempts `ONLINE_REQUIRED`. Management approval and review remain web handoffs and never appear as
executable counter rows.

### Envelope, canonical bytes and digest

```text
Signed      = { algorithm: "Ed25519", keyId, payload, signature }        // exactly 4 keys
payload     = { contractVersion: 1, kind: "online_operation", commandId,
                identity: { tenantId, branchId, terminalId, enrollmentId, keyId },
                session:  { registerId, tillId, workSessionId, staffUserId },
                operation, issuedAt, expiresAt, serverNonce, body,
                approvalEvidenceId, pharmacistEvidenceId, operatingHoursExceptionId }
signingText = "PharmaCeylon:terminal:v1:command\n" + canonicalJson(payload)
signature   = base64url(Ed25519(UTF-8(signingText))), no padding (86 chars)
requestDigest = lowercase hex SHA-256 of UTF-8(signingText)
```

- Sign the payload returned by `prepare` **verbatim**. Do not add, drop or change any field.
  The server verifies with the public key pinned at enrollment; `keyId` must equal
  `identity.keyId`.
- `canonicalJson` is `terminalSigningText` in `@pharmaceylon/shared`: object keys sorted in JS
  default string order, no whitespace, `JSON.stringify` for strings/booleans/null, safe
  integers only (no floats or `-0`), plain objects/arrays only. Quantities are base units and
  money is LKR minor units. Limits: depth 16, 10,000 values, 32,768-char strings, 128-char keys,
  131,072 encoded bytes.
- `requestDigest` is also the challenge digest and the value an attendance proof must bind. The
  signature is not part of it.
- `attendanceProofId` (1–128 chars) is opaque to P1. P2's provider must bind it to purpose
  `command`, the terminal identity, the staff user, register/till and `requestDigest`.

### Receipt and replay

```text
OnlineCommandReceipt = { contractVersion: 1, kind: "online_command_receipt", receiptId,
  commandId, identity, workSessionId, operation, requestDigest, actorUserId,
  recordedAt /* epoch ms */, replayed, result }
```

`result` is a compact per-operation summary (`SignedOperationResult`), not the screen view.
It is stored with the receipt and returned identically every time; only `replayed` differs.
`effect: "already_applied"` means a *different* command found the work already done, so it
had no second effect.

The server handles `execute` in one READ COMMITTED transaction:

1. Strict parse. The signed tenant and branch must equal the caller's tenant and `x-branch-id`.
2. Take a transaction-scoped lock on this command identity (tenant + enrollment +
   `commandId`). Only requests carrying the same command wait on each other.
3. Look up the receipt by tenant + enrollment + `commandId`.
4. **Receipt found: replay.** All of the following must hold:
   - the enrollment is active (otherwise `TERMINAL_REVOKED`);
   - the signature verifies with the pinned key;
   - the caller is the original staff user with a current token;
   - the caller still has the branch assignment, `terminal.execute` and the operation's
     permission (otherwise 403, usually `PERMISSION_DENIED`);
   - branch, terminal, key, operation and `requestDigest` match.

   The server returns the stored receipt with `replayed: true` and writes nothing. No
   attendance proof, live challenge, open staff session or time limit is required, and replay
   does not wait for the enrollment lock. A content difference is `409 REPLAY_CONFLICT`.
5. **No receipt: execute.** The server locks the enrollment row, which serializes execution
   per terminal; a revoked enrollment or retired terminal is `TERMINAL_REVOKED`. It then
   verifies the session, live permission, challenge,
   signature, attendance, exact approval and evidence ports, then rechecks them after lock
   waits. It runs the same domain core the browser route uses (StockService only). The
   domain success audit records requester, approver and executor plus terminal, session,
   command and attendance provenance. Then it writes `terminal.command_executed` and inserts
   the receipt (`offline_sequence` NULL). Any failure rolls back all of it, including nonce
   consumption.
6. Notifications run only after commit, and their failure never affects the receipt.

Identical concurrent retries wait on the command lock and then replay, giving one effect,
one audit chain and the same receipt. A retry of an already-committed command never queues
behind other work on the terminal. A replay that overlaps a revocation still being committed
may succeed, because it is read-only and runs without the enrollment lock.

**Client rules:**

- Persist the signed envelope before sending `execute`, and keep it until you get a receipt or
  a definitive error.
- After a timeout, 5xx or dropped connection, resend the identical envelope.
- Allow at least 130 seconds for a response. A retry sent while its original is still running
  (a large import post can take up to the server's 120-second transaction limit) waits for that
  original, then returns its receipt. Retrying sooner is harmless: the request is still
  uncertain, so resend the same envelope again.
- `CHALLENGE_EXPIRED` / `CHALLENGE_INVALID` for that envelope means it was definitively not
  executed, because the receipt lookup runs first. Prepare a new command if you still want the
  operation.

**Sequences:** online commands carry none. Their identity is the server-issued `commandId`, and
ordering per terminal is the server's lock order. Offline sequences belong to P5: positive,
unique per tenant + enrollment, strictly increasing and never reset; see
[offline journal sync](#offline-journal-sync-p5-51).

### Errors

Every error from a terminal route (`/terminals/*`, `/terminal-commands/*`) is the shared
`TerminalApiError`, guard refusals included (`TerminalErrorFilter`):

```text
TerminalApiError = { contractVersion: 1, code, message, correlationId, retryable }
  + statusCode (the HTTP status) + any fields of the refusal's own (PIN_LOCKED: lockedUntil)
```

- `code` and `message` are what the refusal always sent. A refusal with no code of its own
  gets one by status: 400 `BAD_REQUEST`, 401 `AUTHENTICATION_REQUIRED` (the access token was
  refused: refresh it, then send again), 403 `FORBIDDEN`, 404 `NOT_FOUND`, 409 `CONFLICT`,
  429 `RATE_LIMITED`, other 4xx `REQUEST_REFUSED`, 5xx `SERVER_ERROR`. A DTO's list of problems
  becomes one message joined with `; `. A fault that is not an HTTP refusal is 500
  `SERVER_ERROR` with the message `Internal server error`.
- A domain refusal from the core a signed command runs keeps that core's code (for example
  `COST_CONFLICT`).
- `correlationId` is a UUID minted for this error (the API has no request ID). The server logs
  one `terminal.error` line with the same ID, status, code, method and route pattern, never
  the message; with `STRUCTURED_HTTP_LOG=true` the access-log line carries it too. Quote it
  when reporting a problem.
- `retryable` comes from `TERMINAL_ERROR_RETRYABLE` in `@pharmaceylon/shared`, one row per code.
  It is true only for `TEMPORARILY_UNAVAILABLE`, `RATE_LIMITED` and `SERVER_ERROR`: resending
  the identical request may succeed. Every other code, and any code not in the table, is a
  decision about the request as sent. The client may still fix the cause and send a new
  request, such as a freshly prepared command.
- `retryable` says the server decided nothing, not that a resend is harmless. After a 5xx the
  first attempt may still have committed. A signed command (`/terminal-commands/execute`) is
  safe to resend because it replays from its receipt. Any other terminal route is resent only
  where its own contract says a repeat replays; otherwise read the current state first (for
  example, list the enrollment codes before issuing another).

Errors raised before routing (malformed JSON, an unknown path) keep the platform body
`{ statusCode, message, error }`. So does every route outside the terminal modules.

| HTTP | `code` | Meaning |
| --- | --- | --- |
| 400 | `INVALID_COMMAND` | Malformed or unknown operation, bad keys or evidence IDs, non-canonical body. Definitive. |
| 403 | `IDENTITY_MISMATCH` | Tenant, branch, terminal, key, operation or staff mismatch, or a replay by another user. Definitive. |
| 403 | `INVALID_SIGNATURE` | Definitive. |
| 403 | `TERMINAL_REVOKED` | Revoked enrollment or retired terminal. Also blocks replay; recover in the back office. |
| 403 | `SESSION_INVALID` | Staff session closed or token version changed. Re-authorize and prepare again. |
| 403 | `CHALLENGE_EXPIRED`, `CHALLENGE_INVALID`, `CHALLENGE_USED_OR_EXPIRED` | Not executed. Prepare again. |
| 403 | `LOCAL_ATTENDANCE_UNAVAILABLE` | Attendance not proven. Not executed. |
| 403 | `PERMISSION_DENIED`, `APPROVAL_REQUIRED`, `APPROVAL_INVALID` | Not executed. |
| 403 | `BRANCH_HOURS_NOT_CONFIGURED` | Selling-hours operation at a branch whose hours are unset, whose timezone is unusable or that is inactive (or no hours provider installed). Not executed and not retryable: a manager sets the branch hours (the owner fixes the timezone), then the counter prepares a new command. |
| 403 | `TEMPORARILY_UNAVAILABLE` (`retryable: true`) | Selling-hours operation at a branch whose stored hours the server cannot read. Every save validates the hours, so this is a server fault (for example hours a newer release saved, read during a rolling deploy), not setup. Not executed; resend the identical envelope with backoff. |
| 403 | `OUTSIDE_OPERATING_HOURS` | Outside the owner's mandatory limit. Nobody can override it. Not executed. |
| 403 | `BUSINESS_HOURS_ACK_REQUIRED` | Outside routine hours with no business extension. A manager can approve an extension on the web. Not executed. |
| 409 | `REPLAY_CONFLICT` | This `commandId` already committed with different content. Definitive. |
| 400/404/409 | The domain core's own code, or `BAD_REQUEST`/`NOT_FOUND`/`CONFLICT`, with its message, e.g. "Approval changed; refresh and review before posting" | Not executed. |
| 5xx | `SERVER_ERROR` (`retryable: true`) | **Uncertain.** Resend the identical envelope. |
| network | — | **Uncertain.** Resend the identical envelope. |

Receipts are not server-signed in v1; the client trusts them over TLS. A signed `sync_response`
is reserved for P5 offline sync.

## Offline-counter assignment (P1 / revised D13)

Which enrolled counter may become the branch's offline-capable terminal is decided in two
separate steps. These endpoints are the first, online and remote-capable; they nominate nothing,
issue no grant and need no terminal proof. All need `x-branch-id`, a live sign-in and the route
permission `tenant.management`, which is never sufficient by itself. Every response is the
`OfflineAssignmentView` (`@pharmaceylon/shared`) for the branch.

| Route | Who | Effect |
| --- | --- | --- |
| `GET /terminals/offline-assignment` | branch staff with `tenant.management` | Current nomination (`nominationVersion`, 0 = none) including `activatedAt`, `activatedByUserId`, `activatedByFullName` when nominated; every active delegation plus up to 50 recent revoked delegations (newest first), recent authorizations (each with `authorizedByFullName`). Settings → Counters reads it for the Offline counter panel (W6 #68 Phase C). |
| `POST /terminals/offline-assignment/delegations` `{ managerUserId }` | **owner only** | Delegates assignment to one manager for this branch. The delegate must be assigned here and hold `tenant.management` here. Idempotent. Managers cannot delegate onward; no role edit creates a delegation. |
| `POST /terminals/offline-assignment/delegations/:delegationId/revoke` `{ reason }` | owner only | Revokes it, and revokes the delegate's outstanding authorization. |
| `POST /terminals/offline-assignment/authorizations` `OfflineAssignmentAuthorizeRequest` | owner, or a manager with a live delegation for this branch | Authorizes one exact active enrolled target at this branch and the `expectedNominationVersion` shown. Supersedes the branch's previous outstanding authorization. `authorizationId` is client-generated: resending is a no-op, reuse for anything else is 409 `AUTHORIZATION_ID_CONFLICT`. |
| `POST /terminals/offline-assignment/authorizations/:authorizationId/revoke` `{ reason }` | owner or delegated manager | Revokes an outstanding authorization. |

Refusals carry `code`: `OFFLINE_ASSIGNMENT_OWNER_ONLY`, `OFFLINE_ASSIGNMENT_NOT_DELEGATED`,
`OFFLINE_DELEGATE_INELIGIBLE` (403); `OFFLINE_TARGET_INVALID` (not an active, counter-bound
enrollment at this branch), `NOMINATION_VERSION_CHANGED`, `OFFLINE_TARGET_ALREADY_NOMINATED`,
`AUTHORIZATION_ID_CONFLICT` (409). Delegations and authorizations are retained: content is
immutable, revocation/consumption is recorded once, nothing is deleted.

**Activation (second step, P2).** On the exact target, a staff member holding
`terminal.activate_offline` (owner and manager by default; not the owner's assignment authority)
confirms from their own open staff session there:

1. `POST /terminals/offline-assignment/activate/challenge` `OfflineActivationPrepareRequest` →
   `OnlineTerminalCommand<{ authorizationId, expectedNominationVersion }>` (operation
   `POST /api/v1/terminals/offline-assignment/activate`).
2. Record an attendance proof for that command (purpose `command`) and
   `POST /terminals/offline-assignment/activate` `{ envelope, attendanceProofId }` →
   `OfflineActivationResult`.

In one transaction the server verifies the signed command and attendance, calls
`OfflineAssignmentService.requireCurrent` (authorization outstanding for this exact
terminal/enrollment/key, enrollment active, nomination version unchanged, original authorizer still
an owner or still a delegated manager with branch management), applies D11 clearance, marks the
authorization `consumed` by the activator, writes `offline_terminal_nomination` at `version + 1`
and audits `terminal.offline_activated` with authorizer and activator separately. Concurrent
activations serialize on the enrollment and branch locks; only one consumes the authorization.
D11: a branch's first nomination is cleared. Replacing a nominated terminal needs both halves,
checked with the branch's nomination row locked:

1. **P3, the authority cutoff.** The old counter must no longer be able to sell offline: it is
   confirmed disabled (enrollment revoked or terminal retired), or the latest grant the server
   issued it has expired (`now >= expiresAt`), or it was never issued one. Otherwise 409
   `D11_CLEARANCE_REQUIRED` reason `PREVIOUS_STILL_ACTIVE`, with `authorityCutoffAt` (epoch ms)
   saying when its last grant expires.
2. **P5, the missing-journal sign-off.** The owner or a delegated manager signed off the old
   counter's journal ([journal recovery](#offline-journal-recovery-p5-51-d11)) for this nomination
   version, over the accepted head as it still is, at or after the old counter's last issued
   grant expired. Otherwise 409 `D11_CLEARANCE_REQUIRED` reason
   `OFFLINE_RECOVERY_EVIDENCE_REQUIRED`, with `authorityCutoffAt` (the cutoff, or `null` when the
   old counter never held a grant) and `journalSignOffAvailableAt` (when a sign-off becomes
   possible; `null`: now). The activation audit records the sign-off as `journalSignOffId`.

Revocation is a cutoff for the server, not for a disconnected device: the grant it already holds
is reported as `lastGrantExpiresAt` in the activation audit, for the journal review to account
for. Stale, revoked or consumed authorizations are
409 `OFFLINE_AUTHORIZATION_NOT_CURRENT` and need renewal. Activation issues no grant.

## Desktop enrollment and staff sessions (P2)

Routes under `/api/v1/terminals`, all with `x-branch-id` except the PIN sign-in below. Bearer auth from the desktop's main
process (no cookie, so no CSRF). Shared types: `packages/shared/src/terminal-enrollment.ts` and
`terminal-attendance.ts`. The route permission is a gate only: `TerminalTrustService` rechecks
live authority, the server challenge, the device signature and the attendance proof inside one
transaction. Nothing here nominates an offline terminal, issues a grant or opens a financial shift.

| Route | Permission | Body / result |
| --- | --- | --- |
| `GET /terminals/counters[?includeInactive=true]` | `tenant.management` | `TerminalCounterView[]` — registers, tills and the terminal on each. Counters in use only unless `includeInactive`; `hasHistory` / `hasOpenShift` say whether it can be deleted / stopped; `openShift` names the open shift (`shiftNumber`, `openedAt`, `staffUserId`, `staffName`); `terminal.lastSeenAt` / `terminal.appVersion` are the current key's last check-in (null until it has checked in); `terminal.hasOpenSession` says someone's staff session is open on that key, i.e. it should be checking in; `terminal.offlineGrantExpiresAt` is when the newest offline grant issued to the current key ends; `terminal.revokedKey` (only while the computer has no working key) is the newest revoked key: `revokedAt`, `reason`, `revokedByName` and, if still ahead, its grant's `offlineGrantExpiresAt` |
| `POST /terminals/counters` | `tenant.management` | `{ label }` → `TerminalCounterView` |
| `PATCH /terminals/counters/:registerId` | `tenant.management` | `{ label?, isActive? }` (at least one) → `TerminalCounterView`. Rename or stop/resume using a counter; audited (`terminal.counter_renamed` / `_deactivated` / `_reactivated`). 409 `COUNTER_LABEL_TAKEN` (name used by another counter at the branch, trimmed, case-insensitive, retired counters included), `COUNTER_IN_USE` (a computer is still set up on it) or `COUNTER_SHIFT_OPEN` when stopping; stopping revokes its unused enrollment codes; enrolling onto a stopped counter is refused |
| `DELETE /terminals/counters/:registerId` | `tenant.management` | 204; audited (`terminal.counter_deleted`). Only a counter with no computers, sign-ins, shifts, enrollment codes or attendance proofs, else 409 `COUNTER_HAS_HISTORY` (stop using it instead) |
| `POST /terminals/enrollments/challenge` | `tenant.management` | `TerminalEnrollmentChallengeRequest` → `TerminalEnrollmentCommand` (two-minute challenge) |
| `POST /terminals/enrollments` | `terminal.execute`; `tenant.management` too unless the challenge came from a code | `{ envelope, attendanceProofId }` → `TerminalIdentity`; 409 `COUNTER_OCCUPIED` if a computer enrolled there first |
| `GET /terminals/enrollments/:enrollmentId` | `terminal.execute` | `TerminalEnrollmentStatusView`: `label` = device name; `counterLabel` = human till name (`TerminalCounter.label`); `offlineBackup` = epoch-ms authorization/activation timestamps and actor ids plus `authorizedByFullName` / `activatedByFullName` when this enrollment is nominated (activation) or has an **outstanding** `status: authorized` assignment authorization (otherwise each field null; revoked unconsumed authorizations are omitted; consumed authorization linked to the active nomination still surfaces). **Counter-role callers** deliberately receive authorizer/activator user ids and display names here (approved This counter mockup). |
| `POST /terminals/enrollments/:enrollmentId/revoke` | `tenant.management` | `{ reason }` (trimmed) → 204; closes its staff sessions and withdraws any outstanding offline-counter assignment authorization targeting the key (`status: revoked`, "Target key revoked"; retiring the computer does the same through it). The first revoke raises the `device_lost` counter alert, naming how long an offline grant it holds still runs, written in the revoke's own transaction behind a savepoint (it can't be lost to a crash, and a failed alert never fails the revoke); a resend is a no-op |
| `GET /terminals/desktop-release` | any signed-in user | `DesktopReleaseView`: the PharmaCeylon POS installer P7 publishes, from `DESKTOP_RELEASE_*` server configuration (`.env.example`). `release` is null until a valid version and https download link are set; an invalid optional field is dropped and logged |
| `POST /terminals/devices/:terminalId/retire` | `tenant.management` | `{ reason }` → 204; frees the counter for a replacement. Revokes its keys the same way (closing sessions, withdrawing a waiting offline-counter authorization) but raises no `device_lost` alert: retiring is a planned removal, not a lost device |
| `GET /terminals/enrollment-codes` | `tenant.management` | `TerminalEnrollmentCodeView[]` (newest 50; never the codes) |
| `POST /terminals/enrollment-codes` | `tenant.management` | `{ registerId, expiresInMinutes? }` → `TerminalEnrollmentCodeIssued` (code shown once) |
| `POST /terminals/enrollment-codes/:codeId/revoke` | `tenant.management` | → `TerminalEnrollmentCodeView` |
| `POST /terminals/enrollments/code-challenge` | `terminal.execute` (throttled 10/min) | `TerminalEnrollmentCodeChallengeRequest` → `{ command, counterLabel }` |
| `POST /terminals/attendance-proofs` | `terminal.execute` | signed `LocalAttendanceAttestation` → `LocalAttendanceProofReceipt` |
| `POST /terminals/sessions/challenge` | `terminal.execute` | `{ identity }` → `TerminalSessionCommand` |
| `POST /terminals/sessions` | `terminal.execute` | `{ envelope, attendanceProofId }` → `WorkSessionIdentity` |
| `POST /terminals/sessions/:workSessionId/end` | `terminal.execute` | 204; deauthorizes the binding, not a cash close |
| `GET /terminals/offline-counter` | `tenant.management` | `OfflineCounterCardView` (W6 #68 Phase C): the branch's nominated offline counter — newest grant (version, issued, expires, external card), newest snapshot time and the D4 maximum age, `disabled` when its key was revoked or computer retired, every person prepared there with `state` (`ready`, `next_renewal`, `pin_changed`, `no_pin`, `not_allowed`, by the same rule issuance uses) and their offline manager actions, and `health`, the counter's own last report. `counter: null` when nothing is nominated |
| `POST /terminals/sessions/:workSessionId/check-in` | `terminal.execute` | `{ appVersion, health? }` → 204; `health` is a `TerminalHealthReport` (disk, trusted time, backups, records not yet sent), checked field by field (400 `INVALID_COMMAND` otherwise) and kept with its time; a check-in without it leaves the last one. W6 #68 Phase B. The desktop sends it when a session opens and every `TERMINAL_CHECK_IN_INTERVAL_MS` (60 s) while someone is signed in online; overwrites the enrollment's one `terminal_check_in` row. Telemetry only, not audited, never evidence |
| `POST /terminals/sessions/:workSessionId/test-receipt` | `terminal.execute` | `{ printerName }` → `{ testReceiptId, confirmedAt }`; go-live evidence that a test receipt printed here |
| `GET /terminals/sessions/:workSessionId/credential` | `terminal.execute` | `TerminalStaffCredentialView` for the caller's own open session |
| `POST /terminals/sessions/:workSessionId/pin` | `terminal.execute` | `{ pin, password }` → `TerminalStaffCredentialView`; sets/changes the caller's PIN |
| `POST /terminals/sessions/:workSessionId/prepare` | `terminal.execute` | `{ pin }` → `TerminalStaffCredentialView`; prepares this counter |

**Enrollment.** The desktop generates an Ed25519 key in its main process, gets a challenge for one
register, signs the returned payload verbatim with `terminalSigningText("command", payload)`,
records an attendance proof for it, then finishes with `POST /terminals/enrollments`. Two ways to
get the challenge:

- *Manager at the computer:* `POST /terminals/enrollments/challenge`, needing `tenant.management`.
- *Enrollment code:* a manager issues a one-time code for one free counter (web Counters screen,
  W6, or the desktop) and any branch staff member at the computer redeems it with
  `POST /terminals/enrollments/code-challenge`. Codes are 10 Crockford base32 characters shown as
  `XXXXX-XXXXX` (case, spaces and dashes are ignored; O/I/L read as 0/1), stored only as SHA-256,
  single use, revocable, expire after 5–1440 minutes (default 60) and are scoped to one branch and
  counter. The challenge row remembers the code; finishing locks and rechecks it (unused,
  unrevoked, unexpired, same counter) and marks it used with the new enrollment in the same
  transaction. A bad, used, revoked or expired code is 403 `ENROLLMENT_CODE_INVALID`; a code for an
  occupied counter cannot be issued (409 `COUNTER_OCCUPIED`). The person who finishes is recorded
  as the enroller and the audit names the code and its issuer.

**Staff sessions.** Any staff member with branch access signs in on an enrolled desktop; the
desktop asks for a session challenge, signs it with the enrolled key, records an attendance proof
and finishes. One open session per till; a token-version bump (logout-all, role change) ends it.

**Personal PINs (D-W5).** One PIN per person, 4–8 digits, set or changed only at an enrolled
counter through the caller's own open staff session, with their login password. Any branch staff
member may set one (the older `/sales/pos/me/pos-pin` route stays limited to approvers). The server
keeps the bcrypt verifier for online co-sign; every set, change, clear or admin reset bumps
`posPinVersion`. A counter is *prepared* for a person when they enter the PIN there while online
(`prepare`, or implicitly when they set it there): the server records
`terminal_staff_preparation(enrollment, staff, pinVersion)` and the desktop stores its own scrypt
verifier for that version. A PIN change elsewhere leaves other counters stale until the person signs
in there again. Wrong PINs share the co-sign lockout (5 attempts, 15 minutes): `PIN_INCORRECT`,
`PIN_LOCKED`, `PIN_SWITCHED_OFF`, `PIN_NOT_SET`, `PASSWORD_INCORRECT`. The lockout escalates: the
third timed lock since the person last proved their password (`posPinLockouts`) switches the PIN
off, and a right PIN doesn't reset the count. A password sign-in, setting a PIN, or a manager's
reset turns it back on; the switch-off raises the `pin_switched_off` counter alert at the branch
once. Superseding: a new staff session at a till closes
any older open binding there (`terminal.session_superseded`); shift and cash state are separate.

**PIN sign-in at a counter (D-W5, P2b #103).** People prepared on a counter can sign in there
with their PIN instead of their email and password. Nobody is signed in yet, so both routes are
public (throttled 20/min) and carry no `x-branch-id`; the enrolled key, a console attendance proof
and the server's own PIN verifier and lockout stand in for the password.

| Route | Auth | Body / result |
| --- | --- | --- |
| `POST /terminals/pin-sessions/challenge` | public; signed by the enrolled key | `Signed<TerminalPinSessionRequest>` (`{ identity, staffUserId }`) → `TerminalPinSessionCommand` |
| `POST /terminals/pin-sessions` | public; signed by the enrolled key | `TerminalPinSignInRequest` (`{ envelope, attendance, pin }`) → `TerminalPinSignInResult` |

1. The desktop signs `{ contractVersion: 1, kind: "terminal_pin_session_request", identity,
   staffUserId }` with `terminalSigningText("command", …)`. The server checks the signature
   against a plain read of the enrollment *before* locking it (so an unsigned request can't hold
   up the counter), then locks it, checks again, and checks that the person holds
   `terminal.execute` at the branch, has a PIN, is prepared on this enrollment at their current
   `posPinVersion`, and that their PIN can be tried now. It returns a two-minute challenge
   (purpose `pin_session`, actor = that person) carrying a new `workSessionId`, the `pinVersion`
   and the `tokenVersion`. Refusals: `INVALID_SIGNATURE`, `IDENTITY_MISMATCH`, `TERMINAL_REVOKED`,
   `PERMISSION_DENIED`, `PIN_NOT_PREPARED`, `PIN_LOCKED` (with `lockedUntil`), `PIN_SWITCHED_OFF`.
   While this counter holds an open challenge for that person with more than a minute left, and
   their PIN and tokens haven't changed, the same challenge is returned again: a replayed request
   adds no rows, and what it gets back cannot be finished without the key and the PIN.
2. The desktop signs the challenge verbatim, builds a `LocalAttendanceAttestation` for it with
   purpose `pin_session` and the person as actor (signed with `"attendance"`), and sends both with
   the PIN. In one transaction the server checks the challenge and signature, records and consumes
   the proof (`pin_session` proofs are accepted only here, never by
   `POST /terminals/attendance-proofs`), rechecks the person (a role, PIN or token change since the
   challenge is `SESSION_INVALID`), **spends the challenge**, then checks the PIN against the
   shared co-sign lockout (5 wrong, 15 minutes, switched off at the third lock). A wrong or
   locked PIN commits — the guess is counted and audited as `terminal.pin_sign_in_refused` — and
   is then refused with 403 `PIN_INCORRECT`, `PIN_LOCKED` or `PIN_SWITCHED_OFF`, so each challenge
   buys exactly one guess. A refusal before the
   PIN check (`REMOTE_SESSION_DENIED`, `IDENTITY_MISMATCH`, …) rolls back and counts nothing.
3. A correct PIN opens the staff session exactly as a password sign-in would (superseding any open
   binding at the till; `terminal.session_authorized` with `via: "pin"`) and returns
   `{ accessToken, refreshToken, user, session }`.

**What a PIN login can do.** The tokens it returns are a *counter login*: the refresh session
records `counter_session_id` and the access token carries `counterSessionId`. Such a login:

- reaches only routes marked `@CounterRoute()` — the ones the desktop counter calls (sell, holds,
  approvers, refund requests list, customer and prescription look-ups, signed terminal commands,
  its own staff-session routes, the offline-assignment view and logout). Anything else, including
  opening another staff session, offline activation and every back-office, account and admin
  route, is 403 `COUNTER_SESSION_ONLY` (not 401, so clients don't refresh and retry);
- is held to the counter's branch: a different `x-branch-id` is 403, and without one the
  counter's branch is applied;
- lives only while its staff session is open: once signed out, superseded, revoked or ended, its
  access token is 401 and its refresh is refused (`counter_session_closed`);
- refreshes for up to `JWT_COUNTER_REFRESH_TTL_SECONDS` (default 12 hours) without use, not the
  two weeks of a password login. Permissions still apply on top of all of this.

**Attendance proofs.** Desktop main builds a `LocalAttendanceAttestation` naming the purpose,
identity, actor, register/till and the challenge's `payloadDigest` (sha256 of the challenge's
canonical text), plus what it read from Windows about its own session, and signs it with
`terminalSigningText("attendance", attestation)`: the candidate key for enrollment, the enrolled
key otherwise. The server requires a live, unconsumed challenge with that digest for the same
actor and branch, an exact identity/counter match, a valid signature and
`windowsSession = { protocol: "console", remoteSession: false }`. Otherwise:
`CHALLENGE_INVALID`, `IDENTITY_MISMATCH`, `INVALID_SIGNATURE`, `TERMINAL_REVOKED` or
`REMOTE_SESSION_DENIED` (403). The proof is stored unconsumed and expires with its challenge.
`proofId` is client-generated: an identical retry returns the same receipt; the same ID with
different content is 409 `REPLAY_CONFLICT`. Enrollment, session and command verification consume
it once, in their own transaction, so a failed operation leaves it usable. Freshness comes from the
server challenge; the device's `observedAt` is recorded, not trusted.

**Online checkout from a counter.** The desktop rings up sales through the normal
`POST /sales/checkout` (same pricing, VAT, FEFO, controlled-item and idempotency rules as the web
POS) with an extra `x-terminal-session: <workSessionId>` header. The server requires that session to
be the seller's own open binding on an active enrollment at this branch (`SESSION_INVALID`
otherwise) and records `sale.terminal_id`, `till_id` and `work_session_id`. This is attribution,
not authority, and it serializes sales per counter on the enrollment lock. Web POS sales leave the
columns null. Every online counter, including a nominated offline one, sells the same shared
available stock.

**Prescription and controlled items at the counter.** The desktop links a customer
(`GET /customers`) and a prescription: it finds one with `GET /prescriptions`, or records one with
the signed `POST /api/v1/prescriptions` command ("Signed terminal commands"), so the signed-in
person must hold a current SLMC registration (`PHARMACIST_REQUIRED` otherwise; a cashier asks the
pharmacist to switch in and record it). For controlled items it sends `pharmacistApproval: {
approverUserId, pin }`, the co-signer's online PIN or, without one, their login password. The
co-signer must also hold a current SLMC registration at the branch ("Pharmacist registrations",
"Controlled checkout"), and `GET /sales/pos/approvers` lists only people who do. Checkout refusals
carry `code: "PRESCRIPTION_REQUIRED"` (no prescription linked), `code:
"PHARMACIST_APPROVAL_REQUIRED"` (controlled items, a seller who cannot dispense them, no co-sign),
`code: "APPROVER_NOT_QUALIFIED"` (403: the co-signer has no current registration here) and `code:
"SELLER_NOT_QUALIFIED"` (403: a seller dispensing alone has none). Those last two are given only
after the transaction has looked up the key, so the desktop takes them as final on a resend: a
sale whose co-signer's registration lapsed before it was confirmed is cleared, not left pending. A
wrong or locked co-signer secret is **403** with `APPROVER_PIN_INCORRECT`, `APPROVER_PIN_LOCKED`,
`APPROVER_PIN_SWITCHED_OFF` (the escalated lockout above; the co-signer signs in with their
password to end it) or `APPROVER_NOT_FOUND`, as are the counter's own `PASSWORD_INCORRECT` and `PIN_INCORRECT`: a
401 means only that the access token lapsed, and clients refresh and resend on it, which would
count one wrong secret twice. Overlapping retries
of one `Idempotency-Key` serialize inside the checkout transaction, so a resend sent while the
first attempt still runs replays that sale. The desktop never stores the PIN: its draft keeps only who
co-signed. An idempotent replay returns the original sale without re-verifying it, so a resent
draft needs the PIN again only if the first request never reached the server.

**PIN status for back office (W3).** `GET /admin/users/:userId/security` adds `pin.version` and
`preparedCounters[]`: `{ terminalId, branchId, branchName, counterLabel, preparedAt, pinVersion,
current }` for active, unretired counters. `current` is true only while `pinVersion` equals the
person's PIN version and a PIN is set. `POST /admin/users/:userId/reset-pin` clears the PIN and
bumps the version, which makes every preparation stale.

**Staff list (#365).** Each `GET /admin/users` row also carries `lastActiveAt` (the latest of a
web or counter login's last refresh or start, and a counter PIN sign-in opening or closing, in
this tenant; null when never) and `counterPin`: `set`, `none`, `locked` (a timed lock running) or
`off` (switched off after repeated locks until a password sign-in). The PIN hash is never returned.

**Limits (accepted for v1, D-P2a).** This is evidence that the trusted process ran in the
physical console session, not proof that a person inspected goods. Remote Desktop is refused.
Third-party remote-control tools (AnyDesk, TeamViewer, Chrome Remote Desktop and similar) drive the
console session; the desktop refuses to record a proof while a known one is running, but a renamed
process passes, so named staff attribution, training and audit remain the control. A hostile local
administrator is out of scope. Shafeek accepted these limits for v1 on 2026-11-01
([POS_V1_REVIEW.md](POS_V1_REVIEW.md), D-P2a). What is detected, what is not, and which audit fields name the executor,
requester and approver are in [POS_LOCAL_SESSION_LIMITS.md](POS_LOCAL_SESSION_LIMITS.md).

**Co-sign attendance.** A controlled-item co-sign at checkout relies on the attendance proved when
the seller's session opened at that counter, not a proof bound to the sale; that is the v1 rule.

**Mandatory hours on counter sales.** A checkout carrying `x-terminal-session` is refused with
403 `OUTSIDE_OPERATING_HOURS` outside the branch's mandatory selling windows (W7), with
`BRANCH_HOURS_NOT_CONFIGURED` if the branch's timezone is unusable or the branch is inactive, and
with `TEMPORARILY_UNAVAILABLE` if the stored hours can't be read. Routine closing time stays
advisory online, and a branch with no hours set has no restriction.

**Unconfirmed sales.** The checkout idempotency key is scoped to the seller. The seller confirms
their own unconfirmed sale by resending it under the same key. Anyone else signed in at the same
enrolled counter confirms it with `POST /sales/checkout/resolve` (`sales.pos_use`, a counter
route), which looks the original up and never sends it again:

- Headers: `x-branch-id` and `x-terminal-session: <the caller's own open workSessionId>`.
- Body: `{ idempotencyKey, workSessionId }`, the original's key and the staff session it was sent
  under.
- The server finds that session at this branch and requires it to be on the caller's enrollment.
  It takes the same lock checkout takes for the seller's key, then reads the seller's checkout
  record. A first attempt that is still running finishes first.
- **200 `{ outcome: "landed", sale }`**: the committed sale, with the `POST /sales/checkout` sale
  shape. It is still the seller's (`soldBy`, `workSessionId`), and nothing is posted.
- **200 `{ outcome: "never_landed" }`**: nothing committed under the key, and now nothing can. The
  lookup seals the key for that seller (`idempotency_record` scope `checkout_sealed`, `resourceId`
  = the caller's session). A checkout with that key arriving later is refused with **409
  `CHECKOUT_SEALED`** after the key lock, so the counter can ring the sale up again under a new
  key. Asking again gives the same answer.
- **403 `CHECKOUT_OTHER_COUNTER`**: the original session isn't at this branch or on this counter's
  enrollment, or the seller's key belongs to a sale in another session. Nothing is sealed.
- **403 `SESSION_INVALID`**: the caller has no open session of their own on an active enrollment.
- Audited as `sale.checkout_resolved`, with the caller as actor and the outcome.

Who may resolve: anyone with `sales.pos_use` signed in at that counter, not only managers. The
route moves no stock or cash, attributes nothing to the caller, and only answers for this
counter's own sales. Sealing a key that never landed only stops a sale that would otherwise arrive
unannounced after the counter was told it hadn't happened. Requiring a manager would bring back
the single-person wait the route exists to remove, at a counter run by two cashiers.

**Web PIN routes.** `POST /sales/pos/me/pos-pin` and `/clear` are refused with 403
`PIN_SET_AT_COUNTER` at a branch live on PharmaCeylon POS (outside a fallback), because there the
PIN is set at the counter (D-W5). A wrong password there is 403 `PASSWORD_INCORRECT`.

**Prescription recording on the web (decided 2026-11-03, checked since #295, decided
2026-12-03).** At a branch live on PharmaCeylon POS (outside a fallback) the browser
`POST /prescriptions` is refused with 403 `PRESCRIPTION_AT_COUNTER`, whoever calls it: there
prescriptions are recorded at a counter through the signed command. Before go-live and during an
owner's fallback it records, with the same clinical check as the counter and as web checkout: the
person recording holds a current SLMC registration at the branch, or a registered pharmacist
co-signs with their till PIN in the body (`pharmacistApproval: { approverUserId, pin }`, the PIN
checked for `prescriptions.create` before the transaction and never stored or audited). The
registration is checked on the recording's transaction, share-locked until it commits, and kept
with the prescription as `checkedBy`. Without one the route refuses with 403
`RECORDER_NOT_QUALIFIED` (ask for a co-sign) or `APPROVER_NOT_QUALIFIED` (the co-signer has
none). `GET /prescriptions/cosigners` (`prescriptions.create`) lists who may co-sign: people with
`prescriptions.create` at the branch and a current registration. A live branch is refused before
any PIN is tried, so a co-sign sent there costs the pharmacist no attempt. **Upgrading:** nothing is
backfilled; prescriptions recorded on the web before #295 keep `checkedBy: null` and read "Not
checked". A branch not live yet needs at least one pharmacist with a current registration
(`POST /admin/pharmacist-registrations`) before staff without one can record prescriptions there.

## Till shifts (P2b #103)

A till shift is one person's turn at one till (the cash drawer), opened and closed with a counted
drawer. It is D7b's **work session**: the shift's ID is the `workSessionId` that `shift_open` and
`shift_close` carry, generated on the counter, so P4 writes the same record offline and P5 replays
it without conversion. The sign-in that the routes below take in their path
(`TerminalStaffSession`, also called `workSessionId` there and in `x-terminal-session`) is a
different thing: who is signed in at the counter now. A shift outlives sign-ins (lock, unlock,
switch user), and sales attach to the shift directly ([POS_P2_IMPLEMENTATION.md](POS_P2_IMPLEMENTATION.md),
D-P2b-shift).

Money is in minor units (cents of LKR). A count is `{ totalMinor, lines: [{ denominationMinor,
count }] }` in Sri Lankan notes and coins (5,000 down to 1 rupee); the server adds the lines up
again and refuses a total that doesn't match (400 `CASH_COUNT_INVALID`). Stored lines drop empty
denominations and run largest first.

All routes are `@CounterRoute()`, need `sales.pos_use`, and run on the caller's own open staff
session at an active enrollment, so the till is the session's, never a client claim.

| Route | What it does |
| --- | --- |
| `GET /terminals/sessions/:workSessionId/shifts/current` | `{ registerId, tillId, current: { shift, summary } \| null, lastClosed: shift \| null }` for the session's till |
| `GET /terminals/sessions/:workSessionId/shifts` | The till's shifts, newest first (30) |
| `GET /terminals/sessions/:workSessionId/shifts/:shiftId` | `{ shift, summary }` for one shift on this till (past shifts, the X report) |
| `POST /terminals/sessions/:workSessionId/shifts` | Open: `{ shiftId, pin, openingCount, previousClosedWorkSessionId? }` |
| `POST /terminals/sessions/:workSessionId/shifts/:shiftId/close` | Close: `{ commandId, closingCount, counterExpectedCashMinor?, varianceNote?, assistance?: { pin, reason } }` |

**Shift fields** (D7b names): `workSessionId`, `shiftNumber` (`S-0412`, numbered per branch by
the server on open; an offline open gets its number when P5 replays it), `registerId`, `tillId`, `terminalId`,
`staffUserId`, `staff`, `currency` (`LKR`), `status` (`open` / `closed`), `openedAt`,
`openingCashMinor`, `openingCount`, `previousClosedWorkSessionId`, `closedAt`,
`closingCashCountMinor`, `closingCount`, `expectedCashMinor` (server), `counterExpectedCashMinor`
(the counter's own running figure, kept beside it), `varianceMinor` (count − expected),
`closedBy`, `closeKind` (`self` / `assisted`), `assistanceReason`, `varianceNote` (what the person
counting said about a difference).

**Summary:** `openingCashMinor`, `cashTakenMinor` (cash tendered), `changeGivenMinor`,
`cashRefundsMinor`, `cashPaidOutMinor`, `cashPaidInMinor`, `expectedCashMinor` (live while open,
the recorded figure once closed), `saleCount`, `salesTotalMinor`, `firstSaleAt`, `lastSaleAt`, `takingsByMethod[]`
(`{ method, saleCount, takenMinor, refundedMinor }`, cash net of change), `takingsByHour[]`
(`{ hour: "YYYY-MM-DDTHH" in the branch's timezone, saleCount, totalMinor }`), `refunds[]`
(`{ goodsReturnId, returnNumber, invoiceNo, amountMinor, paidBack: [{ method, amountMinor }],
items: [{ name, qty, disposition }], processedBy, at }`) and `cashMovements[]`.

**Expected cash** = opening count + cash taken − change given − cash refunds − cash paid out
(+ cash paid in, which nothing writes yet). Voided sales are left out.

**Opening** needs the caller's own PIN (the server verifier and its lockout: `PIN_INCORRECT`,
`PIN_LOCKED`, `PIN_SWITCHED_OFF`, `PIN_NOT_SET`, all 403), a count, and no shift already open on the
till: 409 `SHIFT_ALREADY_OPEN` (theirs) or `SHIFT_HELD_BY_OTHER` (someone else's, with
`workSessionId`, `staffUserId`, `openedAt`). It follows checkout's hours rule: 403
`OUTSIDE_OPERATING_HOURS` outside a mandatory restriction. `previousClosedWorkSessionId`, when
sent, must name the till's last closed shift (409 `SHIFT_STATE_CHANGED`); the server records it
either way. A resend with the same `shiftId` and count replays the open; the same ID for a
different open is 409 `SHIFT_ID_USED`. Concurrent opens on a till: exactly one wins (a partial
unique index backs the counter row lock).

**Closing** is allowed outside selling hours (D8). The shift's own person closes it with the
count. Anyone else is the **absent-cashier close**: `assistance` with their own PIN and a reason,
and `shifts.close_others` (owners and managers by default), checked live; without `assistance`
it is 403 `SHIFT_ASSISTANCE_REQUIRED`, without the permission 403 `PERMISSION_DENIED`. The
original person stays `staffUserId`; the closer is `closedBy`, and `closeKind` is `assisted`. A
resend with the same `commandId` replays the close; another close of a closed shift is 409
`SHIFT_ALREADY_CLOSED`. A close waits for sales still landing on the shift, then fixes expected
cash and the variance. A closed shift never changes, enforced by a trigger, so a shortage stays on
record whatever the next opening count says. Handover is a close then the next person's open; the
end of the day is a close with no open after it.

**Counter sales and refunds.** A checkout with `x-terminal-session` needs the seller's own open
shift on that till: 409 `SHIFT_REQUIRED` with none, `SHIFT_HELD_BY_OTHER` with someone else's.
Both come after the idempotency lookup, so a counter can treat them as final. The sale and its
payments carry `shiftId`. A refund executed at a counter (the signed refund command) that pays
cash out needs the executor's open shift on that till (409 `SHIFT_REQUIRED`) and joins it, with its
goods return and negative payments carrying `shiftId`; one paying no cash joins the executor's open
shift if there is one. Web POS sales and refunds carry no shift.

**Cash movements.** `till_cash_movement` holds drawer cash that is neither a sale nor a refund.
It has no route: `TillShiftsService.recordCashMovement` writes it inside the payer's transaction,
on their own open shift, and P6's supplier cash payout (revised D10) is the first caller.
Cash **out** movements update-lock the shift, compare against expected cash, and refuse with
409 `INSUFFICIENT_DRAWER_CASH` before inserting the row (payments equal to the balance are allowed).

## Offline support records (P1, sync intake)

The `OfflineSupportRecord` stream (`@pharmaceylon/shared`, `pos-resilience-contracts.ts`) is what a
counter signs while offline that is evidence, not a sale or shift: D8 hours acknowledgements,
sale-incident notes and external-card attempt events. They arrive in the `supportRecords` of
`POST /terminals/offline-journal/sync` ([P5 #51](#offline-journal-sync-p5-51)), which calls
`OfflineSupportRecords.record(tx, user, branchId, signedEnvelope)`, which dispatches on the signed
`kind`. The uploader needs a live sign-in at the branch. Each record is an Ed25519 `Signed<T>`
envelope with `command` purpose, verified against the enrollment's pinned key.

| Check | Refusal |
| --- | --- |
| Unknown or missing key, wrong state fields, coerced values, untrimmed or oversized text, a possible full card number (`containsCardNumber`) in a description, provider reference or approval code | `INVALID_COMMAND` (400) |
| Identity not the caller's tenant/branch, unknown enrollment | `IDENTITY_MISMATCH` (403) |
| Signature not from the enrollment's key | `INVALID_SIGNATURE` (403) |
| `recordedAt` more than five minutes ahead of the server | `CLOCK_UNTRUSTED` (403) |

A record ID is unique per tenant + enrollment across all three kinds. The result is a
`SupportRecordReceipt`:

- **First upload.** `{ status: "held", heldReason, replayed: false }`. `heldReason` is
  `grant_unverified` (hours), `sale_unverified` (incident), `payment_unverified` (card attempt),
  `attempt_mismatch` (a card event whose draft, digest, amount, provider reference or linked sale
  disagrees with an earlier event of the same attempt), or `enrollment_revoked` (revoked or retired
  device, kept for reconciliation).
- **The same bytes again.** The original receipt with `replayed: true`.
- **Changed content under a used ID.** `{ status: "conflict", originalRecordHash }`. The original
  is unchanged and the conflicting signed upload is kept in `offline_support_conflict` for repair.
  This is a result, not an exception, so the evidence commits; the sync caller reports it to the
  device as `REPLAY_CONFLICT`.

Records stay `held` until P3/P5 verify the grant, sign-in, shift, sale and card-machine result they
cite. A held record is not accepted. These records never post a sale, payment, stock, cash or refund
effect and authorize nothing. Card-attempt events never carry card credentials, only the
provider's reference and approval code.

## Pharmacist registrations (P1)

Who counts as a qualified pharmacist is a recorded fact, not a role: an owner records each
pharmacist's SLMC registration number and the date it expires. Clinical execution needs the staff
member's **current** registration. No role, permission or ownership stands in for it, an owner's
included. Remote management (`identity`); none of these routes dispenses anything.

| Route | Who | Effect |
| --- | --- | --- |
| `GET /admin/pharmacist-registrations` | `users.view` | Every registration, current ones first: `{ id, userId, fullName, email, accountActive, slmcNumber, expiresOn, status, recordedByUserId, recordedAt, revokedAt, revokedByUserId, revocationReason }`. `status` describes the registration only: `current`, `expired` (past `expiresOn` in the tenant's timezone) or `revoked`. `accountActive` is false when the staff member's account or membership is deactivated; the check refuses them whatever `status` says. |
| `POST /admin/pharmacist-registrations` `{ userId, slmcNumber, expiresOn: "YYYY-MM-DD" }` | **owner only** (route gate `users.manage`; needs `x-branch-id`) | Records the registration for an active staff member. The number is stored trimmed and upper-case (letters, digits, `/`, `-`, up to 32). The date may be today but not past, and at most 10 years ahead. A renewal revokes the registration it replaces in the same transaction; sending the current values again changes nothing. |
| `POST /admin/pharmacist-registrations/:registrationId/revoke` `{ reason }` | owner only | Revokes it. Revoking again is a no-op. |

Refusals carry `code`: `PHARMACIST_REGISTRATION_OWNER_ONLY` (403) and `SLMC_NUMBER_IN_USE` (409:
another staff member's current registration has this number). Authority is read live, and again
after the staff member's membership or the registration row is locked. Each change and its audit
event (`pharmacist_registration.recorded` / `.revoked`) commit together. Registrations are retained:
content is immutable, revocation is recorded once, nothing is deleted, and a membership with
registrations on record cannot be deleted.

**The clinical check.** A signed command with a clinical effect passes only if the signed session's
staff member (`session.staffUserId`) has a current registration and an active account assigned to
the command's branch. "Current" means unrevoked and not past `expiresOn` in the branch's timezone.
Otherwise the command is refused with `PHARMACIST_REQUIRED`. The registration is share-locked: a
revocation that commits first is seen, and a later one waits for the clinical transaction; a
renewal that commits during the wait is found by one fresh read, so it is not refused. The
registration relied on is returned and copied into the command provenance
(`pharmacistRegistrationId`) for the operation's success audit. A signed prescription may instead
carry a registered pharmacist's PIN co-sign (`pharmacistEvidenceId`, "Pharmacist co-sign" above);
then the co-signer's registration is the one checked and recorded, and the co-signer is recorded
as `pharmacistUserId`. A co-sign on any other operation is `INVALID_COMMAND`. The check is
`PharmacistRegistrationService.assertQualified`; checkout calls it too.

**Controlled checkout.** `POST /sales/checkout` with controlled lines checks the dispenser's
registration with the same `assertQualified`, on the checkout's own transaction before any batch
is locked, so a revocation that commits first refuses the sale and a later one waits for it.

- **A PIN co-sign** (`pharmacistApproval`) names the dispenser, whoever is selling. The PIN is
  verified first, outside the transaction, so a wrong one counts towards the lockout; then the
  co-signer's registration. Without a current one the sale is refused with 403
  `APPROVER_NOT_QUALIFIED`, and the message names the co-signer. `sales.approve_controlled` is
  still needed as well.
- **A seller dispensing alone** (no co-sign) needs `sales.approve_controlled` at the branch, the
  permission a co-signer needs, resolved from the tenant's grants (owner, manager and pharmacist by
  default); without it the refusal is 403 `PHARMACIST_APPROVAL_REQUIRED`. They also need their own
  current registration on **every** checkout, whatever the branch's desktop POS state. Without
  one the sale is refused with 403 `SELLER_NOT_QUALIFIED`, telling them to get a co-sign. (The web
  till that also called this route was removed under P7 #53; checkout comes from counters.)
- **Provenance.** The registration relied on is stored with the sale as
  `sale.dispenser_registration_id` (`dispenserRegistrationId` in sale responses), in the same
  transaction; a composite foreign key pins it to `dispensed_by` in the tenant. `sale.posted` and
  `sale.pharmacist_approved` audits carry `pharmacistRegistrationId` and `slmcNumber`.
- **Who is offered.** `GET /sales/pos/approvers` lists only approvers the check would accept now:
  current registration, active account and membership, a role at the branch, from the same rules
  as `assertQualified` (`PharmacistRegistrationService.qualifiedAt`). The read takes no lock;
  checkout checks again. Refund approvers (`GET /sales/pos/refund-approvers`) are not
  filtered: a refund is not clinical.

## Sales lifecycle (pilot)

- **Checkout**: `POST /api/v1/sales/checkout` — optional `Idempotency-Key`. Line **tax**: send `taxAmount` per line, or omit to apply **VAT** from server config (see below).
- **Void** (posted → voided, stock restored; elevated roles): `POST /api/v1/sales/:id/void`. At a live branch only the counter voids, by signed command with a manager's PIN ("Voiding a sale at the counter", below).
- **Refund** (posted → refunded / partially_refunded): `POST /api/v1/sales/:id/refund` — needs `sales.refund`, plus `sales.approve_controlled` when the sale has controlled or prescription items. This is the only way to raise a customer return: `POST /returns` refuses `type: "customer"`, and completing a customer return left open on the old Returns page is refused too (cancel it and refund the sale instead).
  - Each line may carry `disposition: "restock" | "quarantine"`. Omitted, controlled and prescription items are held and the rest restock. Held lines are booked back in and quarantined in the same transaction (`reasonCode: "inspection"`), and the choice is stored on the return line.
  - Over `TenantSettings.approvalRequiredReturnThreshold`, the refund needs `returns.approve`: the caller alone if their role may approve its own requests, otherwise **403** with `code: "REFUND_APPROVAL_REQUIRED"` (`amount`, `threshold`) until the body carries `approval: { approverUserId, pin }` — another person's till PIN (or password if they have none), checked against `returns.approve` at the branch. The approver is recorded as the return's `approvedBy`.
  - **Why**: `reasonCode` is one of `wrong_item`, `changed_mind`, `damaged`, `expired`, `adverse_reaction`, `other` (stored on the return as `reason_code`); `other` needs a `reason` note. Callers that send no code must send `reason`.
  - **How the money goes back**: omit `refundMethod` and the refund goes back the way the sale was paid — card first, then mobile wallet, then credit, then cash (cash net of change given), with anything left over in cash. One `SalePayment` row per method, referenced `POS refund <returnNumber>`. Send `refundMethod` to put the whole refund on one method.
  - **Prepared remotely, executed at the counter (P6, D10).** `POST /sales/:id/refund-requests`
    (`sales.refund`, same body as a refund without `approval`) prices the lines against the sale's
    remaining returnable quantity and stores an immutable request (`RFR-…`) — no stock or money
    moves. One open request per sale (**409** otherwise). At or over the threshold it needs
    `POST /sales/refund-requests/:id/approve` (`returns.approve`, body `{ approvalId,
    expectedVersion, expectedDigest }` from the request's `approvalReview`; self-approval rules
    apply, and a preparer who may approve their own requests approves on preparation).
    `POST /sales/refund-requests/:id/cancel` withdraws it: the requester with `sales.refund`, or
    any approver with `returns.approve` (no `sales.refund` needed — the Pending approvals queue's
    **Decline**, #157), both read live at the request's branch. It is tenant- and branch-scoped
    (another branch's or tenant's id is **404**), allowed while `prepared` or `approved`, and
    audited as `sale.refund_cancelled` with `{ saleId, status, requestedByUserId, cancelledAs:
    "requester" | "approver" }`. Declining moves nothing and never executes. The counter runs
    `POST /sales/refund-requests/:id/execute` (`sales.refund`, body `{ approvalId }` = the
    displayed `executionApprovalId` or `null`, `Idempotency-Key` scope `sale_refund_execute`), or
    the signed operation above: it locks the sale, re-checks the original-sale limit and price
    (**400**/**409** if the sale changed), the live approval and controlled-item authority, then
    applies the same refund as the till, exactly once. Under the threshold nobody approved it, so the
    goods return's `approvedBy` is `null` and the `sale.refunded` audit carries `approvalWaived: true`. `GET /sales/refund-requests?saleId=&status=`
    and `GET /sales/refund-requests/:id` (`sales.refund`) return `status`, `readyAtCounter`,
    `approvalRequired`, `approvalReview` and requester/approver/executor. The single read also
    returns (phone Phase 2) `saleSoldAt`, `daysSinceSale` (branch calendar days), `counter`
    (`{ id, label }` of the sale's counter, `null` for a web POS sale), `counterRefundsThisWeek`
    (non-cancelled refund requests on that counter's sales since Monday, branch time, this one
    included; `null` without a counter) and `weekStartsAt`.
  - **Pending refund approvals (W4/W11).** Sales → Pending approvals consumes the shared
    `GET /dashboard/work?kind=sale_refund.approve&filter=all&page=1&pageSize=25&q=` projection,
    including self-approval blockers. `filter=approvals` instead counts/returns only decisions
    the caller may make. `kind` accepts the shared `DAILY_WORK_KINDS` registry, `pageSize` is
    optional (default 6, maximum 100), and `q` (maximum 100 characters) searches task reference,
    detail and title case-insensitively as literal text. Each option only narrows the existing
    tenant/branch/source-permission scope. Module pending lists use the same source predicates,
    ordering and snapshot-based list/count/facet query as Daily work; no second inbox SQL/store.
    Internal notification kind allowlists intersect client kind filters. Task search/kind scope
    applies before category facets, totals and paging; existing requests without new fields keep
    their behavior. This is still an active-branch API, not the planned cross-branch overview.
    Refund tasks link to `/sales?view=pending-approvals&request=<id>`. The old `/refund-approvals`
    web route redirects there for draft-MR bookmarks; there is no separate sidebar destination.
    `GET /sales/refund-requests/:id` admits `sales.refund` **or** `returns.approve`, so an
    approver need not have sale execution/history permissions. This is a deliberate widening
    (#159, from #144): either permission, held at the request's branch (owners always pass), reads
    **any** refund request at that branch, whatever its status (prepared, approved, executed,
    cancelled) and whoever raised it. It stays scoped to the caller's tenant and the `x-branch-id`
    branch (another branch's or tenant's id is **404**). The response names the people involved:
    `requester`, `approver`, `executor` and `cancelledBy`, each `{ id, fullName }` or `null`. The
    list (`GET /sales/refund-requests`) is unchanged and still needs `sales.refund`. Narrowing this
    is a separate product decision, not a revert. Detail includes exact approval
    evidence, priced lines and nullable `productName`/`batchNo` display labels (outside the digest).
    The existing approval command and separate counter execution boundary are unchanged.
    Revoked/missing pinned evidence returns open refunds to pending review even if the threshold
    is later switched off; notifications use the same task model and omit self-blocked decisions.
    See `DAILY_WORK_QUEUE_PLAN.md` and W11 #145 for phased cross-app enhancement ownership.
  - **Sales recovery (W11 #145 Phase 1, W4 #66).** Managers with **`tenant.management`** on the
    active branch see the same open rows as `GET /sales/incident-notes`, `/sales/payment-recovery`,
    and `/sales/collected-money` as daily-work kinds `sale_incident.review`,
    `payment_recovery.review`, and `collected_money.review`. Each item is read-only in the queue
    (`approval: false`, `blocked: false`, `where: "web"`): it deep-links into Sales, it never
    approves or executes from Daily work. A row disappears when the underlying queue would stop
    listing it (support record leaves the manager-held/accepted incident set, a card attempt clears,
    or a manager reviews the incident note or resolves the collected payment, see below).
    **Accepted** incident notes and **unresolved** collected-money rows also fall out of Daily work
    (and their operational notifications resolve) once they are older than
    `SALES_RECOVERY_DAILY_WORK_MAX_AGE_DAYS` (**7** days by default). Age is measured from the
    server receive stamp — `offline_support_record.received_at` for accepted incidents and
    `offline_collected_payment.created_at` for collected money (not device `recorded_at` /
    `collected_at`), so a counter that syncs after a long outage is not hidden the moment it
    reconnects. The cutoff compares those UTC-stored timestamps to `(now() AT TIME ZONE 'UTC')`,
    independent of the DB session time zone. Manager-held incident notes and payment-recovery
    attempts are not age-limited
    here (payment recovery drops when `status` leaves `held`; held incidents stay until cleared).
    Sales recovery **queue** APIs are unchanged — aged rows remain listable there. Daily-work
    payment-recovery projection matches queue predicates but applies `attempt_id IS NOT NULL`
    before its 500-row cap; `GET /sales/payment-recovery` caps first and then drops null
    `attempt_id` rows, so the two can diverge only beyond 500 held attempts. Identity
  fields: `id` prefixes `incident:` (`record_id`), `payment_recovery:` (`attempt_id`),
    `collected_money:` (payment row `id`). Deep links: `/sales?view=incident-notes&recordId=…`
    (+ `&status=held` when held), `/sales?view=payment-recovery&attemptId=…`,
    `/sales?view=unresolved-money&paymentId=…`. Collected-money detail amounts use the shared
    two-decimal LKR formatter (`formatLkrFromMinor`, `en-GB` grouping). `GET /dashboard/work`
    returns one merged, sorted list (recovery rows share the union with every other kind).
    Operational notifications scan legacy work plus **one capped projection per sales-recovery kind**
    (up to **25** notices each for `sale_incident.review`, `payment_recovery.review`, and
    `collected_money.review`), then merge, so a full cap in one kind does not resolve notifications
    for still-eligible rows in another. Within one kind the cap still applies in work order: for
    `sale_incident.review`, held incidents (priority 0) come before accepted ones (priority 1), so
    25 or more held incidents can resolve accepted-incident notices until the held ones clear.
    Every other task notice is read from the same projection too (W9 #71 / W11 #145), in two
    more **25**-item scans: **decisions** (`filter=approvals`, so a request blocked by the
    self-approval rule never notifies its requester) for purchase orders, held and prepared
    deliveries, held write-offs, transfers, supplier returns, stocktakes, refunds, supplier cash
    payouts and counter mismatch reports; and **follow-ups**, meaning approved documents waiting
    at a live branch's counter, incoming transfers and approved stocktakes to post at the web, and
    orders to receive once overdue. There are no per-module notice scans any more, so an incoming
    transfer at a live branch raises one notice, not two. Recovery volume cannot displace these. Dedupe one notice per task
    (`operational:{branchId}:work:{id}:{kind}`); auto-resolve when the task drops out; a returning
    task clears `resolvedAt` on the next scan.
    Compatibility fixtures: `packages/shared/fixtures/daily-work-items-*.json`; clients should
    ignore unknown `kind` values (`isDailyWorkKind`) rather than fail the page.
  - **The desktop Returns page** prepares at the counter too: a PIN-opened counter login may call
    `POST /sales/:id/refund-requests` (`@CounterRoute()`), then executes the request through the
    signed operation when it is `readyAtCounter`. Over the threshold, a cashier's request waits
    for approval on the web and then appears under the page's "From web" tab.
  - `GET /api/v1/sales/:id/returnable` (`sales.pos_use`, counter route) lists each sale line's
    `soldQty` and `remainingQty` after earlier refunds, with `isControlled`,
    `requiresPrescription`, `batchNo`, `expiryDate`, `unit` and `refundUnitPrice`; plus
    `refundApprovalThreshold` (the tenant's limit, or `null`) and `refunds` (earlier completed
    refunds of the sale: `returnNumber`, `amount`, `createdAt`).
  - Refunds and voids of one sale now take a row lock on the sale, so two counters (or a till
    refund and a prepared one) can never refund the same units twice.
  - `GET /api/v1/sales/refunds` (`sales.refund`) lists the branch's customer returns, newest first, with `reasonCode` and `refundedTo: [{ method, amount }]`; `GET /api/v1/sales/pos/refund-approvers` lists who can approve one at the till.
- **The sale as the till gets it**: checkout, void, refund, `GET /sales/pos/by-invoice`, `GET /sales` and `GET /sales/:id` answer with the same shape. Each item has its own columns plus `product: { id, name, sku, unit }` and `batch: { id, batchNo, expiryDate }`, and never the batch's cost or selling price, whatever the caller holds. Historical cost is unavailable until sales store a sale-time cost snapshot.

### Approver co-sign: discounts and refunds over the limit (P2b #103)

One shape, shared by a line discount over the tenant's `posMaxDiscountPercent` and a prepared
refund over `approvalRequiredReturnThreshold`. Someone with the authority approves **on another
person's session, on the same counter**, by choosing their name and entering their own till PIN,
the way the pharmacist co-sign works:

```json
{ "approverUserId": "<uuid>", "pin": "<their till PIN, or their login password if they have none>" }
```

- **Who can co-sign.** `GET /sales/pos/discount-approvers` (`sales.pos_use`) lists people with
  `sales.discount_override` at the branch; `GET /sales/pos/refund-approvers` (`sales.refund`)
  people with `returns.approve`. Each row is `{ id, fullName, email, hasPosPin, roles }`. Both
  are `@CounterRoute()`s. The picker should leave out the signed-in person.
- **Checked on the server, live.** The PIN is checked first, outside the transaction, with the
  same lockout as the pharmacist co-sign (5 wrong, 15 minutes, switched off at the third lock;
  `APPROVER_PIN_INCORRECT` / `_LOCKED` / `_SWITCHED_OFF`, all **403**). The approver's membership,
  branch roles and grants are then read from the database inside the transaction
  (`AccessService.resolveApprovalAuthority`), not from a token or the permission cache: without
  the permission now, **403** `APPROVER_NOT_AUTHORISED`. The limit and threshold are read from
  `TenantSettings` on every request, never taken from the client.
- **Which co-sign was refused.** Every refusal from the co-sign itself (`APPROVER_PIN_*`,
  `APPROVER_NOT_AUTHORISED`, `APPROVER_IS_SELF`, and the "can't approve this" 403) carries
  `coSign: "discount" | "refund"`, because a checkout can carry a pharmacist's co-sign and a
  manager's, and both refuse a wrong PIN with the same code.
- **Not yourself.** A co-sign naming the signed-in user is **403** `APPROVER_IS_SELF`. Approving
  your own work goes through your own authority and the self-approval rule
  (`selfApprovalRoleKeys`), which is unchanged — including for the co-signer: a manager who
  prepared a refund and may not approve their own can't co-sign it on someone else's session.
- **Both people recorded** (revised D10): the seller or refunder stays the actor of their sale or
  refund, and the approver is recorded beside them.
- **Online only.** No signed or offline counter command carries a co-sign, and the desktop
  disables both while offline. The PIN is compared and dropped: it is not logged, audited or kept
  with the request (`sale.pharmacist_pin_failed` records the attempt count and the permission,
  never the secret).

**Discounts at checkout** (`POST /sales/checkout`). `GET /sales/pos/catalog` returns the
limit as `maxDiscountPercent` beside `vatRatePercent`, for display only. Each line's `discountAmount` must be between
zero and `unitPrice × qty` (**400**), for everyone. A line's discount percent is
`discountAmount ÷ (unitPrice × qty) × 100`. Up to `posMaxDiscountPercent` (default 10) anyone
selling may give it. Above it, `sales.discount_override` approves (owners and managers by default;
it used to be a hardcoded owner/manager check, and a migration grants it to those built-in roles):

- the seller, when they hold it and their role may approve its own requests; otherwise
- **403** `code: "DISCOUNT_APPROVAL_REQUIRED"`, with `limitPercent` and `maxPercent` (the highest
  line, to two decimals), until the body carries `discountApproval: { approverUserId, pin }`.

Within the limit `discountApproval` is ignored and not verified. Over it the sale stores
`discountApprovedBy` (the self-approving seller or the co-signer; `null` within the limit) beside
`soldBy`, the response carries `discountApprover: { id, fullName }`, and the transaction writes a
`sale.discount_approved` audit with the approver as actor and `{ soldByUserId, approvedByUserId,
coSigned, limitPercent, maxLinePercent, discountTotal, workSessionId }`.

**Member discount (C1 #397 phase 5c).** Each catalog product carries `loyaltyClass`
(`retail`, `otc`, `prescription_only` or `controlled`). A checkout line for a member may add
`memberDiscountAmount` (a money string) beside its own `discountAmount`. It is allowed only on a
`retail` line of a sale with a `customerId` whose membership is active while the programme is on,
and must equal the member's tier `memberDiscountPercent` of `unitPrice × qty`, rounded to the
cent and never more than the line's own discount leaves. Otherwise **400** `code:
"LOYALTY_MEMBER_DISCOUNT"`. The two are stored together as the line's `discountAmount`, but only
the cashier's own part counts toward `posMaxDiscountPercent`. A sale that takes one writes a
`sale.member_discount` audit `{ invoiceNo, customerId, tierName, percent, memberDiscountTotal }`.

**Receipt rewards box (C1 #397 phase 6).** Each sale item now also carries `memberDiscountAmount`,
the member's part of its `discountAmount` (`"0.00"` for lines sold before, or with none). When the
pharmacy has `receiptShowLoyaltyPoints` on (Settings › Receipts), the programme is on and the
sale's customer is a member, the checkout response adds `loyaltyReceipt`:
`{ tierName, discountTierName, pointsUsed, pointsEarned, balance, mobile }`, where `mobile` is
masked (`"077***4521"`) and `balance` is after the sale. `tierName` is the member's tier now, which
the sale itself can have raised; `discountTierName` is the tier whose discount the sale took, or
`null` when it took none. `pointsEarned` is less any points taken back since. Otherwise the key is
absent.
`GET /sales/pos/by-invoice` adds the same key on the same terms, for a reprint; its `balance` is
the member's balance now.

**Refunds** (`POST /sales/refund-requests/:id/approve`). The route now accepts `sales.refund` as
well as `returns.approve`, and the body takes an optional `coSign` beside the review pin:

```json
{ "approvalId": "<uuid>", "expectedVersion": 1, "expectedDigest": "<64 hex>",
  "coSign": { "approverUserId": "<uuid>", "pin": "…" } }
```

Without `coSign` nothing changes: the signed-in user approves and needs `returns.approve` (else
**403** `PERMISSION_DENIED`). With it, the signed-in person needs `sales.refund`, the co-signer
needs `returns.approve` (live), and the exact-approval evidence (`ManagementApproval`), the
request's `approver` and the `sale.refund_approved` / `management_approval.issued` audits are the
co-signer's, with `coSignedOnSessionOfUserId` naming the signed-in person. Execution is unchanged:
the counter then runs `execute` with the returned `executionApprovalId`, and requester, approver
and executor stay separate. The route is a `@CounterRoute()`. A refund over the threshold executed
with no approval is still refused with `APPROVAL_REQUIRED`. The till refund
(`POST /sales/:id/refund`, `approval: { approverUserId, pin }`) keeps its own co-sign as before.

**Reading sales back (back office)** — all three need `sales.view` and no `x-branch-id` header; they cover the branches where the caller holds `sales.view` (every active branch for an owner), never the whole tenant. `SaleReadService` (`sales/sale-read.service.ts`) is the one read path: the till's recall, invoice lookup and typeahead (`/sales/pos/*`) and global search use it too.

- `GET /api/v1/sales/history` — newest first, paged on the server: `page` (from 1), `pageSize` (default 25, max 100), `branchId` (a branch id or `all`; omitted means the header's branch, or every viewable branch without one), `from` / `to` (tenant calendar days, `YYYY-MM-DD`, inclusive), `soldBy` (user id), `paymentMethod` (`cash`, `card`, `mobile_wallet`, `credit` — refund rows don't count), `invoiceNo` (contains, spaces ignored; with `registerId` or `terminalId`, still partial match plus receipt-suffix search so short tails like `186` find `C1R-000186` on that counter only), `q` (the one search box: a receipt number, a batch number at the caller's branches, a barcode, an exact total (commas ignored), a card's last 4 or payment reference, or a product or generic name matched through the sale's lines; with `customers.view` also a phone (read like `customerPhone`) or a customer name; text that fits no reading matches nothing), `batchNo` (sales with a line from this batch number, exact and case ignored, voids left out; with `productId`, only that product's batch), `customerPhone` (part of the customer's phone; only digits count, and a leading `0` or `+94` is ignored, so `071 482 0937` and `+94714820937` find the same customer; at least 4 digits; **403** without `customers.view`), `minTotal` / `maxTotal` (sale total, inclusive), `terminalId`, `registerId` (counter/till), `tillId`, `shiftId`, `channel` (`registerId` wins over `tillId` when both are sent) (`web_legacy`, `desktop_online`, `offline`, `fallback`), `offlineSyncState` (`accepted`, `pending_stock_posting`, or `held` on offline-replayed sales — mutually exclusive). Each row also carries `customerPhone`, `channel`, `terminal` (`{ id, label }` or null), `register` (`{ id, tillId, label }` or null), `shift` (`{ id, shiftNumber, openedAt, closedAt }` or null), `offlineCommandId`, `offlineSyncState` (`accepted` | `pending_stock_posting` | `held` | null on the row), and `reconciliationCaseId` (open offline stock case when `held`, otherwise null). States: `held` = linked `offline_stock_discrepancy` still `open`; `pending_stock_posting` = `stock_posting` is `pending_reconciliation` with no open case; `accepted` = `posted` with no open case. Unknown counter ids in another tenant or branch return an empty page, not an error. Returns `{ items, total, page, pageSize }`. A `branchId` the caller can't view is **403**. Bad filter params are **400** (class-validator).
  The desktop Returns page calls it from a PIN-opened counter login (`@CounterRoute()`), pinned to that counter's branch, to find a sale without the receipt.
- `GET /api/v1/sales/history/batch-trace?batchNo=` (SH1 #530) — where one batch number went, across every active branch the caller may view sales at (whatever the list's branch pick), one entry per product: `{ batches: [{ batchNo, product, expiryDate, quarantined, sales, branches, units, returnedUnits, namedCustomers, walkIn, firstSoldAt, lastSoldAt }], truncated }`. Voided sales are left out. `units` is what is still with customers: sold less `returnedUnits` (completed customer returns of those sales). `quarantined` is true when the batch has units on hand and all of them are held (from `batch_stock`). `truncated` means only the first 20,000 sale lines were counted. `sales.view`. The list's own `batchNo` + `productId` filters (on `GET /sales/history`, `/views` and `/export`) list exactly those sales.
- `GET /api/v1/sales/history/export` (SH1 #530) — the list under the same filters and `view` as `GET /sales/history`, as a UTF-8 CSV with a byte-order mark (so Excel reads Sinhala and Tamil names), newest first, dates in the tenant zone. **`sales.export`**, checked per branch: with `branchId=all` only the branches that grant it are exported; a named branch (or the header's) without it is **403**. More than 5,000 matching sales is **400**, never a cut-short file. Customer name and phone columns only with `customers.view` at every exported branch. Text cells that start like a formula (`=`, `+`, `-`, `@`, tab, CR, LF) get a leading `'`; cells with `"`, `,`, `;` or a line break are quoted. Each export writes a `sales.exported` audit event per branch (count and filters).
- `GET /api/v1/sales/history/views` — `{ all, refunds, voided, offline, needsLook }` under the list's filters. `needsLook` counts the same branches `GET /sales/history/needs-look` reads with the same `branchId`.
- `GET /api/v1/sales/history/needs-look` — refunds to approve, card payments to recover, unexplained card money and incident notes, refunds first then oldest first. `branchId` (`all` or a branch id) as on the list; omitted means the header's branch. Each branch adds only the kinds the caller may act on there.
- `GET /api/v1/sales/history/options` — `{ branches, timezone, sellers, registers, terminals, shifts, offlineSyncStates }` for the filters. `timezone` is the tenant zone `from`/`to` are read in, so the web counts "Today" in the same zone. `shifts`: `{ shiftId, shiftNumber, branchId, registerId, registerLabel, openedAt, closedAt }[]` (open `till_shift` rows in viewable branches, ordered by `openedAt` desc, **capped at 200** — older shifts may be omitted from the filter list). `offlineSyncStates`: filter chips (`accepted`, `pending_stock_posting`, `held`).
- `GET /api/v1/sales/history/:id` — items with batch, payments (refunds are negative rows), customer, prescription, seller, dispenser, completed refunds, and the same `channel` / `terminal` / `register` / `shift` / offline sync fields as the list, plus `offlineReceipt` when `offlineCommandId` is set. Looked up on `terminal_command_receipt` by `tenantId`, **the sale's `branchId`** and `commandId`; the signed envelope's `payload` supplies `receiptNumber` (always the same as `sale.invoiceNo` on offline-replayed sales — option A, no separate link field). `recordedAt` is the counter's `occurredAt` from that payload; `syncedAt` is when the server committed the receipt row. Null for online sales. `unitCost` and `costTotal` are currently `null` for every caller: sales do not store a sale-time cost snapshot, and the current batch cost cannot establish historical COGS. `credit` is `{ paidBack, owed }` for a sale put on credit, by the same rule as the customer page's credit; null for any other sale, a voided one, or without `customers.view` at its branch. A sale outside the caller's branches is **404**. The web shows a sale only in the panel over Sales history, at `/sales?sale=<id>`; the old `/sales/<id>` and `/sales/history/<id>` addresses redirect there.
- `GET /api/v1/sales/history/:id/activity` (SH1 #530) — what happened to one sale, newest first, at most 200: its own audit events, those of its refund requests and goods returns, and its notes. Each entry is `{ id, kind, at, actor: { id, fullName } | null, body?, details }`; `kind` is the audit event name or `sale.note` (with `body`). `details` carries only `amount`, `grandTotal`, `invoiceNo`, `reason`, `requestNumber`, `refundedTo` (`[{ method, amount }]` on a till refund), `refundTotal`, `selfApproved`, `count`, `counterLabel` and `approverName` (who approved a counter void); everything else stays in the audit log. `sales.view`; also a counter route. A sale outside the caller's branches is **404**.
- `POST /api/v1/sales/:id/notes` (SH1 #530) — `{ body }` (trimmed, 1–1000 characters) adds an append-only note and audits `sale.note_added`. Returns the new activity entry. `sales.view`; also a counter route.
- `POST /api/v1/sales/:id/receipt-reprints` (SH1 #530) — a counter printed the receipt again: `{ counterLabel? }`. Audits `sale.receipt_reprinted` with the running `count` (the sale row is locked, so simultaneous reprints get consecutive numbers) and returns `{ count }`. Counter route only, `sales.pos_use`, at the counter's own branch. The web's "Receipt copy" is marked COPY on paper and is not recorded.

**Voiding a sale at the counter (SH1 #530)** — for a sale rung up by mistake, only by its seller, only while the shift it was sold in is still open on that till, and always with a manager's PIN. After the shift is counted, use a return.

- `GET /api/v1/sales/pos/void-approvers` — people with `sales.void` at this branch, `{ id, fullName, hasPosPin }[]`. `sales.pos_use`; also a counter route.
- `POST /api/v1/sales/:id/void-approvals` — `{ reason, coSign: { approverUserId, pin } }` (`reason` 3–500 characters). Checks the PIN (same lockout as the other co-signs) and records an approval of exactly this sale and reason, good for 5 minutes. Moves nothing. Returns `{ approvalId, approverName, expiresAt }`. A seller who holds `sales.void` types their own PIN, if the tenant lets their role approve its own requests. A sale with controlled or prescription items needs an approver who also has `sales.approve_controlled`. `sales.pos_use`; also a counter route.
- The signed command `POST /api/v1/sales/:id/void` spends that approval: stock back to its batches, loyalty points put back, the sale marked `voided`, and the drawer's expected cash without it. `reversalConfirmed` must be true when any of it was paid by card or mobile wallet (400 `VOID_REVERSAL_NOT_CONFIRMED`): the cashier reverses that on its own machine first. Receipt `sale.voided` with `paidBack: [{ method, amountMinor }]`, cash less the change given. Audits `sale.voided` with the reason and the approver.
- Refusals (409): `VOID_NOT_THIS_SHIFT`, `SALE_ALREADY_VOIDED`, `VOID_AFTER_REFUND` (part of it was refunded), `VOID_REFUND_WAITING`.

**Sales back-office queues (W4 #66 Phase D)** — each route needs the active `x-branch-id` header and **`tenant.management`** (same authority as `GET /terminals/offline-journal/support-records/held`; cashiers with only `sales.view` get **403**). Data is scoped to `tenantId` + that branch; callers without a role on the header branch get **403**.

- `GET /api/v1/sales/incident-notes` — Query: `page`, `pageSize`, `status` (`open` default = `accepted` incident notes nobody has reviewed yet; `reviewed` = the accepted notes a manager has closed with `POST …/review`, each carrying `review: { reviewedBy, reviewedAt, note }`), `held` = manager-held incidents (manager `heldReason` set only; incidents that clear on upload are excluded from this view), `sort` (`receivedAt` | `recordedAt`), optional `q` on category/description. Returns `{ items, total, page, pageSize, asOf }` with per-row terminal/register labels and linked `sale` when the cited offline command posted a sale.
- `GET /api/v1/sales/incident-notes/:recordId` — **`tenant.management`**, branch via `x-branch-id`. Returns one **open-tab or held-tab** incident (`recordId` path, UUID) using the same row shape as `items[]` on the list route. **404** when the note is missing, belongs to another tenant or branch, is not a `sale_incident`, or would not appear on either tab (e.g. `held` without a manager `heldReason`, or a kind other than the queue tabs). **Accepted** notes that left Daily work only because of age remain returned here with `status: "accepted"` — the queue list has no age cap. Malformed UUID → **400** (`ParseUUIDPipe`). Non-managers → **403** (same as the list).
- `GET /api/v1/sales/payment-recovery` — Query: `page`, `pageSize`, `heldReason` (optional manager-held card reason), `sort` (`receivedAt` default | `recordedAt`). One row per non-null card `attemptId` (deduped by latest `receivedAt` per attempt). Considers at most **500** held card rows per branch (same cap as `SupportEvidenceReconciler.listHeld`); older rows may be omitted from the queue. `clearsOnUpload: false` on each item because only manager-held reasons are listed. Returns `{ items, total, page, pageSize, asOf }`.
- `GET /api/v1/sales/payment-recovery/:attemptId` — **`tenant.management`**, branch via `x-branch-id`. Returns one queue row (same shape as list `items[]`) when that `attemptId` would appear in `GET /payment-recovery` under the **default sort** (`receivedAt` desc) after the **500-row** cap and per-attempt dedupe — the by-id route does not honour `sort=recordedAt`. **404** when the attempt is absent, scoped to another tenant/branch, no longer **held** with a manager `heldReason`, or only visible beyond the 500-row window. Malformed UUID → **400**. Non-managers → **403**.
- `GET /api/v1/sales/collected-money` — Query: `page`, `pageSize`, optional `shiftId`. Lists immutable `offline_collected_payment` rows (card money collected but not sold), including provider references and approval codes. Query `status`: `unresolved` (default), `resolved` or `all`. Each item carries `status` and, once closed, `resolution` (see `POST …/resolve`). Closed rows leave the default list and Daily work. Returns `{ items, total, page, pageSize, asOf }`.
- `GET /api/v1/sales/collected-money/:paymentId` — **`tenant.management`**, branch via `x-branch-id`. Returns one list row by payment row `id` (UUID). **404** for another tenant/branch or unknown id. Returns `status: "resolved"` with its `resolution` once closed, otherwise `"unresolved"`. Malformed UUID → **400**. Non-managers → **403**.

**Closing the recovery queues (P6 #52)** — both need **`tenant.management`** and the active `x-branch-id`, are classified `management` in the mutation inventory, and post **no** sale, receipt, stock movement, cash movement or card charge. They write one retained row beside the immutable evidence (a database trigger refuses any later change or delete) and one audit event. The item is closed once: the same request again replays the row (`replayed: true`); different content is **409**.

- `POST /api/v1/sales/incident-notes/:recordId/review` — body `{ note }` (1–500 characters, no card number). Only an **accepted** incident note at this branch can be reviewed (held notes clear through verification); anything else is **404**. A second, different review is **409 `INCIDENT_ALREADY_REVIEWED`**. The signed note is unchanged; a correction or refund follows the normal authorized online workflows with the original sale linkage. Audit `sale_incident.reviewed`.
- `POST /api/v1/sales/collected-money/:paymentId/resolve` — body `{ kind, note, refundReference?, saleId? }`. `refunded_to_customer`: the card was refunded on the card machine or provider portal, so `refundReference` (the provider's reference, never a card number) is required and no `saleId` is allowed. `applied_to_sale`: the customer was charged for `saleId` after all; that sale must be a live (`posted` or `partially_refunded`) sale at this branch with a card payment of **the same amount carrying this charge's provider reference**, and no other collected payment may already be applied to it (**409 `SALE_ALREADY_APPLIED`**). An already-resolved payment with different content is **409 `COLLECTED_MONEY_ALREADY_RESOLVED`**. Another tenant's or branch's payment is **404**. Audit `collected_money.resolved` (amount, provider reference, settlement, sale or refund reference).

**Sales reports (W10 #72)** — permission **`reports.view`**, branch via **`x-branch-id`** (owners may pass `scope=tenant` on the same routes as today). Filter options reuse **`GET /api/v1/sales/history/options`** (`terminals`, `registers`, `shifts`, `offlineSyncStates`); do not add parallel report-only option endpoints.

Shared query params on **`GET /api/v1/reports/sales-summary`**, **`sales-daily`**, **`sales-by-category`**, **`sales-by-cashier`**, **`sales-by-payment-method`**, **`sales-by-hour`**, **`returns-and-discounts`**, and the profit reports **`margin-by-product`** and **`margin-trend-by-category`** (filters only, no `reportGroupBy`):

| Param | Notes |
| --- | --- |
| `days` | Whole days, 1–731 (two years, so a one-year range fits its previous-period comparison); missing or invalid falls back to 30 |
| `terminalId` | Enrolled counter (`operational_terminal.id`) |
| `registerId` | Counter register (`terminal_counter.id`); resolves the till |
| `shiftId` | Till shift (`till_shift.id`) |
| `channel` | `web_legacy` \| `desktop_online` \| `offline` \| `fallback` (same rules as sales history) |
| `offlineSyncState` | `accepted` \| `pending_stock_posting` \| `held` (offline-replayed sales only) |
| `reportGroupBy` | Optional breakdown dimension on the response: `terminal` \| `shift` \| `channel`. On **`sales-by-category`**, the existing category `groupBy` query (`commercial`, `dosageForm`, …) is unchanged — use `reportGroupBy` for counter/shift/channel breakdowns. |

**Profit reports under a filter:** with no dimension filter, `margin-by-product` and `margin-trend-by-category` keep their rolling `days` window on `soldAt`, unchanged. With any filter they use the sales reports' selection instead: the business-day window, offline sales on the day they happened, and the return netting below. Their revenue then reconciles with `sales-by-category` for the same filters. `margin-trend-by-category` still keys days by UTC date, as it always has.

**Offline sale dating:** report day buckets use the counter's journal `occurredAt` when `offlineCommandId` is set (loaded from `terminal_command_receipt.command`), not the server `soldAt` / sync instant. Calendar days follow the tenant timezone (branch timezone when scoped to one branch). The window is **N calendar days including today** in that timezone (not a rolling `now − days` instant).

**Return netting (`returns-and-discounts`, `sales-daily`, `sales-by-category`):** completed customer returns are bucketed by the return's own `createdAt` in the report window (the original sale may be older or fully refunded). **Without** dimension filters, every such return in the branch counts — same as pre–W10 #72 behaviour (fully refunded, unlinked, and cross-window originals included). **With** filters, a return counts only when its **original sale** matches the same `terminalId` / `registerId` / `shiftId` / `channel` / `offlineSyncState` rules as posted sales (sale status ignored), or when it has **no** linked sale and its own `shiftId` matches a `shiftId` filter, or when the return's own `shiftId` matches a `shiftId` filter even if the linked sale was on another shift. **Discount leakage** and return-rate sold quantities use the same effective-sale calendar window as posted sales (offline journal `occurredAt`, not the padded `soldAt` SQL range). If filters match no sales, totals stay **zero** — nothing falls back to unfiltered branch data.

**`freshness` on each sales report response** (object, does not change totals):

| Field | Meaning |
| --- | --- |
| `generatedAt` | ISO time when the report response was built |
| `latestSyncedAt` | Latest accepted offline-journal sync instant among counters in scope, or `null` if none |
| `pendingOfflineCount` | Offline-replayed sales in the report window that still have open stock cases or `stock_posting = pending_reconciliation` |

**`breakdown`** (when `reportGroupBy` is set) — rows `{ key, label, count, grandTotal, … }` whose `grandTotal` and `count` sum to the unfiltered report totals for the same `days` and filters:

| `reportGroupBy` | Extra fields |
| --- | --- |
| `terminal` | `terminal: { id, label }`, `register: { id, tillId, label }` (nullable when absent) |
| `shift` | `shift: { id, shiftNumber, registerId, registerLabel, openedAt, closedAt }` |
| `channel` | `channel` (`web_legacy`, `desktop_online`, `offline`, `fallback`) |

`GET /api/v1/reports/offline-sync-freshness` (existing P5 caveat banner) is unchanged; the inline `freshness` block above is a lighter per-report slice for Oliver.

**Shift and cash reconciliation (W10 #72)** — `GET /api/v1/reports/shift-cash`, permission **`reports.view`**, branch via **`x-branch-id`** (owners may pass `scope=tenant` for every active branch). Query: `days` (default 30, max 366), optional `registerId` (`terminal_counter.id`) and `staffUserId` (the shift's owner). Lists every `till_shift` **opened** in the window (the branch's business days, same window as the sales reports), newest first. Money is in **minor units** (cents of LKR), as on `till_shift`.

Each `shifts[]` row: `shiftId`, `shiftNumber`, `branchId`, `branchName`, `registerId`, `counterLabel`, `terminalId`, `terminalLabel`, `staff: { id, name }`, `status` (`open` | `closed`), `openedAt`, `closedAt`, the drawer parts `openingCashMinor`, `cashTakenMinor` (cash tendered, before change), `changeGivenMinor`, `cashRefundsMinor`, `cashPaidOutMinor`, `cashPaidInMinor`, then `expectedCashMinor`, `countedCashMinor`, `varianceMinor` (counted − expected; negative is short), `counterExpectedCashMinor`, `counterDifferenceMinor` (counter's expected − server's, closed shifts only), `saleCount`, `salesTotalMinor`, `closeKind` (`self` | `assisted` | null), `closedBy`, `assistanceReason`, `varianceNote`, `openedOffline` (opened from a signed `shift_open`), `closedOffline` (closed from an offline sign-in).

The parts follow the counter's X report (`TillShiftsService.parts`): cash payments carrying the shift (refunds are its negative payments), `change_due` on its sales, and `till_cash_movement` rows; voided sales are left out. A **closed** shift reports the `expected_cash_minor` and `variance_minor` recorded at close — never a recomputation; if the parts and the recorded figure ever differ, the recorded figure stands. An **open** shift's `expectedCashMinor` is live; `countedCashMinor` and `varianceMinor` are null.

Also returned: `kpis` (shift counts, `shortMinor` / `overMinor` / `netVarianceMinor`, `shiftsWithVariance`, `assistedCloses`, expected and counted cash across closed shifts; cash taken (gross, before change, as on each row and in the CSV), change given, refunds and paid out / in across every shift, open ones included; `offlineShifts`, `counterDisagreements`), `byStaff[]` and `byCounter[]` with the same totals (worst shortage first; an assisted close counts against the shift's owner), and `options` (`registers`, `staff`) built from every shift in the window before `registerId` / `staffUserId` are applied. `timeZone`, `since` and `before` (exclusive) state the window.

**External card attempts (W10 #72)** — `GET /api/v1/reports/card-attempts`, permission **`reports.view`**, branch via **`x-branch-id`** (owners may pass `scope=tenant`). Query: `days` (1–731, default 30). Reads `offline_support_record` rows of kind `external_card_attempt`: every attempt with an event **recorded** in the window, with all of that attempt's events (so one that began just before the window reads to its end). Money is in **minor units**.

Each `attempts[]` row folds one `attemptId`: `state` is the furthest state reached (`prepared` < `uncertain` < `approved` < `declined` / `linked_to_sale` / `not_used`; a later event never moves it back) and `outcome` is `charged_sale`, `declined`, `reversed` (`not_used`, `settlement = reversed_on_machine`), `refund_owed` (`not_used`, `settlement = refund_owed`), `approved_no_sale` or `unresolved` (prepared or uncertain). Also: `branchId`/`branchName`, `terminalId`, `terminalLabel`, `counterLabel`, `staff` (from the event's work session: the online sign-in or the offline one), `firstRecordedAt`, `lastRecordedAt`, `events`, `amountMinor`, `providerReference`, `approvalCode`, `approvedAt`, `sale: { id, invoiceNo }` (the synced sale the attempt was linked to, by `sale.offline_command_id`), `settlement`, `reversalReference` and `reason` (from the signed `not_used` payload), `review` (`held` while any event is held, else `rejected` if any was, else `accepted`) and `heldReason`.

`kpis`: `attempts`, `amountMinor`, `heldForReview`, a `{ count, amountMinor }` per outcome, `chargedWithoutSaleMinor` (approved with no sale plus refund owed) and `collectedNotSold` (`offline_collected_payment` rows collected in the window: card money of offline sales a manager did not honour). `byCounter[]`: `terminalId`, `label`, `branchName`, `attempts`, `problemAttempts` (refund owed, approved with no sale, unresolved), `amountMinor`.

**Refund authorizations (W10 #72)** — `GET /api/v1/reports/refund-authorizations`, permission **`reports.view`**, branch via **`x-branch-id`** (owners may pass `scope=tenant`). Query: `days` (1–731, default 30). One row per completed **customer** `goods_return` created in the window, joined to the `sale_refund_request` it executed, if any. `goods_return` has no completion timestamp, so the window is `created_at`, the same rule the Returns report and the sales returns totals use. A counter refund writes its return when it executes, so for those it is the execution time; a return drafted on the web and completed later counts on the day it was drafted.

Each `refunds[]` row: `goodsReturnId`, `returnNumber`, `branchId`, `branchName`, `executedAt`, `amountMinor`, `reasonCode`, `sale`, `path` (`request` | `direct`), `requestNumber`, `requestedAt`, `approvedAt`, `requestedBy`, `approvedBy`, `executedBy` (`goods_return.processed_by`), `where` (`counter` when the return carries a till shift, else `web`), `counterLabel`, `shiftNumber`, `approval` and `separated`. `approval` is `approved_request` (a request approved before execution), `not_required` (a request under the threshold), `other_approver` (no request; the recorded approver is not the executor, e.g. a till PIN co-sign), `payer_approved` (no request; raised by someone else, approved and executed by the same person) or `no_separate_approver` (no request; one person raised, approved and executed it, which is how a POS refund under the threshold, or by a role that may approve its own, is recorded; `approvedBy` is then null). `separated` is true when an approver other than the executor is recorded.

`kpis`: `refunds`, `amountMinor`, and `{ count, amountMinor }` for `separated`, `notSeparated`, `atCounter`, `onWeb`, each `byApproval` value, `openRequests` (prepared or approved **right now**, whenever prepared; not windowed) and `cancelledRequests` (cancelled in the window). `byApprover[]` and `byExecutor[]`: `id`, `name`, `refunds`, `amountMinor`, highest value first.

**Offline activity (W10 #72)** — `GET /api/v1/reports/offline-activity`, permission **`reports.view`**, branch via **`x-branch-id`** (owners may pass `scope=tenant`). Query: `days` (1–731, default 30). There is no outage row on the server: an outage is every offline journal entry one counter signed under one `offlineSessionId`. Entries are read from `terminal_command_receipt` (operation `offline_journal:*`, accepted or settled) and, for entries no receipt has replaced yet, `offline_journal_review` (`held` or `rejected`). Only outages whose signed `offlineStartedAt` falls in the window are returned, newest first. Money in **minor units**, durations in **milliseconds**.

Each `outages[]` row: `key` (`terminalId:offlineSessionId`), `offlineSessionId`, `branchId`, `branchName`, `terminalId`, `terminalLabel`, `counterLabel`, `startedAt` (`offlineStartedAt`), `lastEntryAt` (latest signed `occurredAt`), `offlineForMs` (`lastEntryAt − startedAt`: a lower bound, since the counter does not sign when it reconnected), `entries`, `sales` and `salesTotalMinor` (sale entries a sale was recorded from, at their signed totals), `salesNotHonoured` (sale entries a manager settled `not_honoured`), `salesUnaccounted` (accepted sale entries with no sale and no such settlement), `unreadable` (entries whose envelope names the outage but not the rest of what was signed; counted, never dropped), `shiftsOpened`, `shiftsClosed`, `firstSyncedAt`, `lastSyncedAt`, `timeToSyncMs` (`lastSyncedAt − lastEntryAt`; null while any entry waits), `firstSyncAfterMs` (first arrival − `lastEntryAt`), `awaitingReview` (held), `rejected`, `stockPendingSales` (recorded sales with `stock_posting = pending_reconciliation`), `staff` (from the offline sign-ins the entries cite) and `status` (`synced` | `needs_review`: any entry held, refused, unreadable or unaccounted). `offlineForMs` and its totals are lower bounds.

`kpis`: `outages`, `countersAffected`, `offlineForMs`, `longestOfflineForMs`, `sales`, `salesTotalMinor`, `salesNotHonoured`, `salesUnaccounted`, `unreadableEntries` (unreadable entries, plus refused ones that name no outage, counted by arrival), `medianTimeToSyncMs` and `longestTimeToSyncMs` (synced outages only), `outagesNeedingReview`, `entriesAwaitingReview`, `stockPendingSales`. `byCounter[]`: `terminalId`, `label`, `branchName`, `outages`, `offlineForMs`, `sales`, `salesTotalMinor`, `awaitingReview`, longest offline first.

**Offline stock cases (W10 #72)** — `GET /api/v1/reports/stock-discrepancies`, permission **`reports.view`**, branch via **`x-branch-id`** (owners may pass `scope=tenant`). Query: `days` (1–731, default 30). Every `offline_stock_discrepancy` case opened in the window, resolved in the window, or still open, whenever it was opened. Open cases come first, oldest first; then resolved, newest first.

Each `cases[]` row: `caseId`, `branchId`, `branchName`, `terminalId`, `counterLabel`, `terminalLabel`, `status` (`open` | `resolved`), `openedAt`, `resolvedAt`, `ageMs` (open: to `asOf`; resolved: to `resolvedAt`), `sale: { id, invoiceNo, soldAt, seller }`, `lines[]` (`productId`, `productName`, `batchId`, `batchNo`, `soldQuantity`, `availableQuantityAtSync`, `shortfallQuantity`, `reason`), `products`, `unitsSold`, `unitsShort`, `reasons` (most common first), `blockedBatches` (unreleased `batch_sale_block` rows), `resolution` (the executed one, else the latest not cancelled: `kind`, `status`, `requestedBy`, `approvedBy`, `executedBy`, `executedAt`, `separated` = approver and executor both set and different), `cancelledResolutions`, `unitsPosted`, `unitsCorrected` (from `offline_stock_settlement`).

`kpis`: `cases`, `openedInRange`, `openNow`, `resolvedInRange`, `oldestOpenMs`, `medianTimeToResolveMs` (cases resolved in the window), `unitsShortOpen`, `blockedBatches` (open cases), `awaitingApproval` (open, resolution prepared), `readyAtCounter` (open, resolution approved), `byResolution` (executed resolutions of cases resolved in the window, by kind). `byReason`, `byCounter` and `cases` cover every case returned: opened or resolved in the window, or still open. `byReason[]`: `reason`, `lines`, `units` short. `byCounter[]`: `terminalId`, `label`, `branchName`, `cases`, `open`, `unitsShort`. `asOf` is when the ages were measured.

**Controlled products** (`Product.isControlled`): checkout requires **pharmacist**, **manager**, or **owner** effective on the branch (owners may be recognized tenant-wide per service rules).

## Approval thresholds (server-enforced)

Configured in Settings → Approval Rules and stored on `TenantSettings`. **The server decides — a request cannot opt out.** Purchase-order approval used to follow a client-supplied `submitForApproval` flag, which made the configured ceiling advisory; `common/approval-threshold.util.ts` is now the single place the comparison happens.

| Setting                                  | Applies to                            | Effect when tripped                                              |
| ---------------------------------------- | ------------------------------------- | ---------------------------------------------------------------- |
| `approvalRequiredPurchaseOrderThreshold` | `POST /purchasing/purchase-orders`    | Created as `pending_approval` regardless of `submitForApproval`.  |
| `approvalRequiredReturnThreshold`        | Customer returns (create and submit)  | The owner/manager auto-approve shortcut is closed off.            |
| `approvalRequiredForBranchTransfers`     | `POST /transfers`                     | `false` skips approval entirely; `true` keeps the existing rule.  |

**Semantics**

- Document value is `(qty × unit − discount) + tax`, plus shipping for a PO — the same basis the order screen displays, so the threshold fires on the number the user saw.
- Comparison is `>=`: a threshold of `50000` catches an order of exactly 50,000. `null` means off; `0` legitimately means "approve everything".
- The rule is **role-blind**. Approval authority is already a separate permission (`purchasing.approve`, `returns.approve`, `transfers.approve`), so a held document is only clearable by someone who holds it — no second role carve-out is needed, and adding one would reopen the bypass.
- Return thresholds cover **customer** returns only, matching the setting's own wording; supplier returns follow the supplier workflow.
- `purchase_order.created` audit payloads carry `orderValue` and `approvalForcedByThreshold`, so a reviewer can tell a threshold trip from a voluntary submission.

### Approving your own requests

`TenantSettings.selfApprovalRoleKeys` (Settings → Approval Rules; `PATCH /tenant/settings/approvals`, role list from `GET /tenant/settings/approval-roles`) lists the `Role.key`s whose holders may approve a document they raised. Default `["owner", "manager"]`. Unknown keys are rejected with **400**.

| Document | "Raised by" | Where it's checked |
| --- | --- | --- |
| Purchase order | `createdBy` | `POST /purchasing/purchase-orders/:id/approve` |
| Transfer | `requestedBy` | `POST /transfers/:id/approve`; also decides whether a new transfer is approved on creation |
| Return | `requestedBy` | `POST /returns/:id/approve`; also decides the submit/create auto-approve |
| Stocktake | creator and everyone who entered a count | `POST /stocktakes/:id/review/start`, `PATCH /stocktakes/:id/review-lines`, `POST /stocktakes/:id/request-recount` and `POST /stocktakes/:id/approve` — the reviewer is the approver, so a counter can't review their own count either |

**Transfer approval, dispatch and receipt are separate (P6).** `GET /transfers/:id` returns
`approvalReview: { expectedVersion, expectedDigest }` to the source branch while the transfer is
requested/approved, `executionApprovalId`, `approvalWaived`, `dispatcher`, `dispatchedQty`,
`receivedQty` and `inTransitQty` (dispatched − received). `POST /transfers/:id/approve` takes
`{ approvalId, expectedVersion, expectedDigest }`, issues exact `transfer.ship` evidence and
reserves stock — no on-hand movement. Re-approving an approved transfer (revoked evidence,
pre-P6 approval) issues new evidence without reserving again. `POST /transfers/:id/ship` takes
`{ approvalId }` (the displayed `executionApprovalId`, `null` when waived) and **409**s on any
other; it consumes the reservation, issues `transfer_out` and sets `in_transit` with
`dispatchedBy/At`. `POST /transfers/:id/receive` accepts an optional `dispatchApprovalId` pin
beside `lines`, and requires live `transfers.manage` at the destination. Each line may carry
`receivedQtyBefore` (the `receivedQty` the screen showed); a receipt counted against an older
figure is **409**, so two partial receives of the same arrival can't both post. The web sends it. Both keep their
`Idempotency-Key` scopes; distinct concurrent dispatches move stock once. Approval created on
submit (self-approval) records the same exact evidence.

**Stocktake approval and posting are separate.** Approval binds the displayed material revision/digest to immutable evidence and leaves stock unchanged in `approved`. `POST /stocktakes/:id/post` applies stock/quarantine and completes the count with live approval checks and atomic audit. Legacy `/complete` closes already-posted records only; see the [P1 stocktake integration guide](POS_P1_IMPLEMENTATION.md) for inputs and recovery.

**Counting at the counter (W5 #67, D-W3).** Opening a count (`start`), closing it for review (`submit`) and the legacy `complete` are counter work. The counter sends each as a signed command (table above): no approval, no stock effect, and a second start or submit of a count already open or submitted returns `effect: "already_applied"` and changes nothing. At a branch whose POS rollout is `live`, the browser routes `POST /stocktakes/:id/start`, `/submit`, `/complete` and `/post` refuse with **403 `TERMINAL_REQUIRED`**; before go-live and during an owner's fallback the browser still may. `PATCH /stocktakes/:id/lines` locks the count and checks it is still open under that lock, the lock a submit takes, so no line lands after a submit. It is an attributed draft entry (`count_entry`): while a count is open the counter, phones and the web all enter lines, each recorded as a `StocktakeCountEntry` with who entered it and when, and blind counts stay blind. A PIN-opened counter login may call `GET /stocktakes`, `GET /stocktakes/:id` and `PATCH /stocktakes/:id/lines`.

Approving your own request without the setting returns **403** ("You raised this …"). Approving someone else's needs only the approve permission. Self-approvals are marked `selfApproved: true` in the audit payload.

## Inventory and stock quantities

Stock changes only through the stock service, under a row lock; every endpoint that moves stock refuses a change that would take more than is available (**400**, "Only N available on batch …").

| Field | Meaning |
| --- | --- |
| `qtyOnHand` | Every unit physically at the branch, held or not |
| `quarantinedQty` | Held back from sale and transfer |
| `reservedQty` | Promised to an approved transfer that hasn't shipped |
| `availableQty` | Can be sold or transferred now: on hand − quarantined − reserved, and `0` for expired or unconfirmed-expiry batches |

Stock status (`ok` / `low` / `out`) is computed from **available**.

**Browser stock posting at a live branch (P6 #52, P1 #47).** At a branch live on PharmaCeylon POS, outside an owner's fallback, these browser routes refuse with `403 TERMINAL_REQUIRED` and move nothing; the counter sends each as the signed operation of the same name: `POST /transfers/:id/ship` and `/receive`, `POST /returns/:id/complete`, `POST /purchasing/held-deliveries/:id/post`, `POST /purchasing/prepared-receipts/:id/post`, `POST /purchasing/purchase-orders/receive`, `POST /inventory/held-adjustments/:id/post`, `POST /products/import/:importId/stock/post` and `POST /products/import/:importId/undo-stock`. The rollout is read as the first step inside the posting transaction (`assertBrowserMayPostPhysical`), so a branch going live can't be raced. Before go-live and during a fallback they work as before. An `Idempotency-Key` retry of a call that succeeded before go-live still replays its result. Remote preparation, review and approval of the same documents are unchanged.

| Endpoint | Permission | Notes |
| --- | --- | --- |
| `GET /inventory/stock-by-product` | `inventory.view` | Adds `availableQty`, `quarantinedQty`, `reservedQty`, `expiredQty`, `expiredBatchCount`, `expiryReviewBatchCount`, `nextExpiry` (earliest in-date expiry with stock, `YYYY-MM-DD`), and `lastSoldAt` (this branch's latest sale of it, null when never; #365). The response carries `expiryWarningDays`, the window `near_expiry` counted against. New query: `attention=expired\|near_expiry\|quarantined\|reserved\|expiry_review`, `prescription=true`, `sort=name\|available\|onHand`, `dir=asc\|desc`. Each `product` includes `requiresPrescription`, `manufacturer`, `unitsPerPack` and `packLabel`. Counter route (the desktop Stock page). `pendingOfflineQty`: units sold at an offline counter that synced but whose stock has not posted (lines of open offline stock cases). It is **not** part of `qtyOnHand`, `availableQty` or any held quantity, and is never a reservation; the web shows it beside posted stock as "sold offline, pending posting" (W5 #67). |
| `GET /dashboard/counter-attention` | *(sources gate in service; typically `inventory.view` + `inventory.quarantine`)* | **`@CounterRoute()`** — not the full `GET /dashboard/work` feed. Returns the same `DailyWorkResponse` shape filtered to `batch.expiry_review` at live branches. Items include optional `counterExecution` for signed quarantine with `reasonCode: expired`. |
| `GET /inventory/batches` | `inventory.view` | Per-batch quantities as above; `q` searches batch no / product / SKU. `costPrice` is **null** without `costs.view`. `pendingOfflineQty`: units sold at an offline counter that synced but whose stock has not posted (lines of open offline stock cases). It is **not** part of `qtyOnHand`, `availableQty` or any held quantity, and is never a reservation; the web shows it beside posted stock as "sold offline, pending posting" (W5 #67). |
| `GET /inventory/products/:productId/stock` | `inventory.view` | Totals, batches, reservations, incoming transfers, open PO quantity, other branches (branches the caller works at; owners see all), recent movements. Counter route (the desktop Stock page), but a PIN-opened counter login always gets `otherBranches: []`: the counter shows other branches as bands from `branch-availability` instead, so no other branch's quantities reach it. Password logins (the web) are unchanged. |
| `GET /inventory/products/:productId/branch-availability` | `inventory.view_other_branches_availability` | The counter's "Other branches" (decided 2026-11-05). Every other **active** branch of the tenant, whether or not the caller works there: `{ productId, controlled, branches: [{ branchId, name, band }] }`, sorted by name. `band` is `in_stock`, `low` or `out`, by `stock-by-product`'s rule (sellable available — in date, confirmed expiry, not held or reserved — against the product's `reorderLevel`). A controlled product gets `ask_pharmacist` for every branch, and its stock isn't read at all. No quantities, costs or batches are returned. The permission is on by default for owner, manager, pharmacist and cashier (migration `20261105400000_other_branch_availability` grants it to existing built-in roles); without it the route is **403**. Counter route. 404 for a product outside the tenant. |
| `GET /inventory/summary` | `inventory.view` | Adds `availableUnits`, `quarantinedUnits`, `reservedUnits`, `expiredUnits`, `expiryReview`, `incomingTransfers`. `stockValue` is **null** without `costs.view`. `pendingOfflineUnits` / `pendingOfflineSales`: units sold offline and still pending posting, and the open offline stock cases holding them; not in `totalUnits` or `availableUnits` (W5 #67). |
| `GET /inventory/movements` | `inventory.view` | Filters `productId`, `batchId`, `category` (adds `stocktakes`, `opening`, `quarantine`), `userId`, `from`/`to` (tenant-local dates), `referenceType`/`referenceId`. Quarantine moves appear once with `qtyDelta: 0` and a signed `quarantineDelta`; legacy reservation rows are hidden. `balanceAvailable` says whether before/after balances are meaningful (one product or batch, no other filters). |
| `GET /inventory/movement-actors` | `inventory.view` | Users who moved stock at the branch in the last year. |
| `POST /inventory/batches/:id/confirm-expiry` | `inventory.manage` | Sets the real expiry date (`{ expiryDate: "YYYY-MM-DD" }`) of a batch imported with a placeholder (`needsExpiryReview`), which makes it sellable again; no stock moves. A batch already confirmed is refused. Counter work (W5 #67): from the browser it refuses with **403 `TERMINAL_REQUIRED`** at a branch live on PharmaCeylon POS, and still works before go-live and during an owner's fallback. The counter sends it as a signed command `{ batchId, expiryDate }`; there the same date again returns `effect: "already_applied"`, another date is refused. Result: `{ type: "batch.expiry_confirmed", batchId, productId, expiryDate, effect }`. Audited `batch.expiry_confirmed` (with command provenance when signed); not limited to selling hours. |
| `POST /inventory/batches/:id/quarantine` | `inventory.quarantine` | **Counter only** (`TERMINAL_REQUIRED` on the browser). Signed command body `{ batchId, qty, reasonCode, reason }` with every key present (`qty` and `reason` may be `null`; `reason` required for `reasonCode: other`). Result: `{ type: "batch.quarantined", batchId, productId, qty, reasonCode, stockReferenceId }`. Online signed commands only (not the offline sale journal). Daily-work `batch.expiry_review` rows at live branches map to this operation with `reasonCode: expired` (see `counterExecution` on `GET /dashboard/counter-attention`). |
| `POST /inventory/batches/:id/release-quarantine` | `inventory.release_quarantine` | **Counter only** (`TERMINAL_REQUIRED` on the browser). Signed command `{ batchId, qty, reason }` with every key present (`qty` and `reason` may be `null`). Refused for expired batches. Result: `{ type: "batch.quarantine_released", batchId, productId, qty, stockReferenceId }`. |
| `POST /inventory/quarantine-expired` | `inventory.manage_bulk` | **Counter only** (`TERMINAL_REQUIRED` on the browser). There is no signed bulk operation yet — hold expired units with repeated signed `POST /inventory/batches/:id/quarantine` (`reasonCode: expired`) from `GET /dashboard/counter-attention` / stock attention, or add a bulk signed operation later. The service implementation (`quarantineExpired`) remains for a future signed route. |
| `POST /inventory/adjustments` | `inventory.manage` (increase) or `inventory.write_off` (decrease) | Counter work (`stock`): posts now or not at all, returning `{ held: false, ok, referenceId, batchId }`. Body `{ kind, productId, batchId \| newBatch, qty, reason? }`. `kind` says what happened: `found`, `opening` (in), `damaged`, `expired`, `lost` (out), `correction` (either way — send `movementType`, and a `reason`). Damaged and expired units come out of quarantine first. A decrease that needs approval — the caller lacks `inventory.write_off`, or its value reaches `TenantSettings.approvalRequiredWriteOffThreshold` and the caller's role may not approve its own requests — is refused with **409 `WRITE_OFF_APPROVAL_REQUIRED`** before anything moves; nothing is held. Send it to `adjustment-requests`. Authority and the policy are read live, and again after the batch lock. Callers without `kind` keep the old shape (`movementType`, `reason` for decreases, `fromQuarantine`). From the browser it refuses with **403 `TERMINAL_REQUIRED`** at a branch live on PharmaCeylon POS (W5 #67): there the counter posts with the signed command and the web sends a write-off to `adjustment-requests`; before go-live and during an owner's fallback the browser still may. Accepts `Idempotency-Key` (scope `stock_adjustment`): the key, the movement and its `inventory.adjustment` audit commit together, and a resend of the same body at the same branch returns the first `{ held: false, ok, referenceId, batchId }` and moves nothing. The key with any other body, or at another branch, is **400** "Idempotency-Key already used for a different stock adjustment". Identical requests sent together serialize on the key, so stock moves once. A refused or failed attempt (including the 409) leaves the key unused. The web sends one key per adjustment as entered, distinct from the key it sends the same entry to `adjustment-requests` under. Also a signed terminal command (below), which replays through its command receipt instead. |
| `POST /inventory/adjustment-requests` | `inventory.manage` or `inventory.write_off` | Remote (`management`). The same body, for a decrease only (`newBatch` and increases are refused). Records a held write-off and moves no stock, whoever sends it: `{ held: true, heldAdjustment, notified }`. Accepts `Idempotency-Key` (scope `held_adjustment_request`): a resend of the same body at the same branch returns the first request's `heldAdjustment` with `notified: 0` (nobody is told twice), and the key with any other body is **400** "Idempotency-Key already used for a different write-off request". Identical requests sent together serialize on the key, so one is held. The web sends one key per write-off as entered. The request and its `inventory.write_off_held` audit commit together; people with `inventory.write_off` are notified after commit. Accept and post it through `held-adjustments/:id/*`. |
| `GET /inventory/held-adjustments` | `inventory.view` | Awaiting/approved write-offs at the branch: kind, qty, `value` (**null** without `costs.view`), note, product, batch, requester, `approvalReview: { expectedVersion, expectedDigest }`, `executionApprovalId` and execution stamps. Each row carries `lastApproval: { state, approvedVersion, approvedAt, changes }` (W5 #67): `none` (never approved), `current` (the approval covers it as it stands; note edits keep this), `changed` (approved, then a material edit cleared the approval — `changes` names where, in words, never values) or `revoked`. The web shows "Changed since approval — needs fresh approval." from it. |
| `POST /inventory/held-adjustments/:id/accept` | `inventory.write_off` | Requires `{ approvalId, expectedVersion, expectedDigest }` from the displayed preview. Records exact approval only, sets `approved`, and leaves stock unchanged. Existing self-approval rules apply. The stable approval UUID makes identical retries safe; a fresh UUID explicitly replaces unusable evidence. |
| `POST /inventory/held-adjustments/:id/post` | `inventory.write_off` | Body `{ approvalId }` pins the displayed approval. Posts the saved adjustment in the same transaction as reference/status/audit, after current executor/approver and exact-material checks under locks. Repeats return the original posted record. Insufficient stock leaves the approval intact for review. **Held over-limit write-off (P6 #173):** prepare on the web with `POST /inventory/adjustment-requests` (management; online only, no stock effect). A manager accepts with `held-adjustments/:id/accept`, then the counter posts with signed `POST /inventory/held-adjustments/:id/post` and `{ heldAdjustmentId }` plus the request's current `approvalEvidenceId` — or refuses direct `adjustments` at the counter with **409 `WRITE_OFF_APPROVAL_REQUIRED`** when the value needs approval and nothing was held. Stale/replaced approval → **409** on post; already posted → idempotent replay; permission → **403** / `PERMISSION_DENIED` on the signed path. |
| `POST /inventory/held-adjustments/:id/reject` | `inventory.write_off` | Body `{ reason }`. Nothing moves; the requester is told why. |
| `PATCH /inventory/held-adjustments/:id` | `inventory.write_off` | Remote (`management`; W5). An approver corrects a held write-off before deciding it. Body `{ expectedVersion, expectedDigest, qty?, kind?, fromQuarantine?, note? }` — the version and digest are the displayed `approvalReview` (**409** if the write-off changed since); omitted fields keep what was entered. `kind` is `damaged`, `expired`, `lost` or `correction` (a correction needs a reason, taken from `note` when none was entered). Changing `qty`, `kind` or `fromQuarantine` rewrites the saved adjustment and its `value`: the approval version advances, `executionApprovalId` clears and an approved write-off returns to `awaiting_approval`, so the counter cannot post it until it is approved again. `note` alone is not material and keeps the approval — except on a `correction`, whose note is the reason it posts with: editing it rewrites `payload.reason` and needs a fresh approval like any material change. After a refused save the web reloads, so a retry is pinned to the current preview. Same self-approval rule as accept (`assertMayApprove`); **409** once accepted or rejected. Returns the row plus `needsFreshApproval`; audits `inventory.write_off_corrected` with before/after; the requester is told when what is written off changed. Moves no stock. |
| `GET /inventory/write-offs/policy` | `inventory.view` | `{ threshold }` — the write-off limit (decimal string, or null when off), so the form can say before posting that a write-off will wait. Counter route. |
| `GET /inventory/write-offs/summary` | `inventory.view` | This month's decreases at the branch by kind: `{ since, rows: [{ kind, label, units, value }] }`. |

`POST /inventory/customer-returns` and `POST /inventory/supplier-returns` (which answered 410) have been removed, with the `inventory.customer_returns` permission. Customer returns are POS refunds; `POST /returns` is for supplier returns.

**Supplier invoices are recorded only through the ledger** (`POST /purchasing/invoices`, against the deliveries they bill). `POST /suppliers/:id/invoices`, which recorded a bare total with no lines and no delivery, has been removed: it skipped the three-way match and left the delivery's placeholder standing, so the same goods could be owed twice. Invoices it already created have `source: "supplier"` and no `deliveries`, and the web marks them "No delivery linked".

`GET /returns/goods-receipts/:id/returnable` (`returns.create`) lists, per batch on a delivery, what it brought in (`delivered` = paid + free + damaged), `damaged`, `alreadyReturned` (supplier returns against it that aren't cancelled or rejected), `onHand`, and `returnable` = the lesser of what's left and what's on hand; `unitCost` follows `costs.view`. A supplier return with a `goodsReceiptId` is refused (**400**) for a batch that didn't arrive on that delivery, or for more than it brought in less what has already gone back.

**Supplier return approval and dispatch (P6).** `POST /returns/:id/approve` (`returns.approve`) now takes `{ approvalId, expectedVersion, expectedDigest }` from the return's `approvalReview` and records exact `goods_return.complete` evidence of its lines, batches, quantities and prices; it moves a pending return to `awaiting_logistics` and changes no stock and no supplier balance. An approved return whose evidence is missing (approved before exact approvals) or no longer matches has `executionApprovalId: null` and can be approved again from `awaiting_logistics`/`in_review`. An approver who may approve their own returns still submits and approves in one step (`create` with `submit: true`, or `submit`); the evidence is recorded in the same transaction. `POST /returns/:id/complete` (`returns.process`, physical) takes `{ approvalId }`, which must be the return's latest approval (**409** otherwise); it rechecks the approval under the return lock and the approver/executor rights after the batch locks, then issues the stock (quarantined units first), raises the debit note and completes, with one audit carrying requester, approver and executor. Repeats return the completed return; the optional `Idempotency-Key` is unchanged. It is also a signed terminal command. Return responses add `approvalReview`, `executionApprovalId`, `approvalApprovedBy` and `approvalApprovedAt`.

**Goods receipt** (`POST /purchasing/purchase-orders/receive`) now refuses a received date in the future and any line whose expiry is on or before the received date. Auto-created supplier invoice numbers include the branch code (`SINV-<BRANCH>-<seq>`) so each branch's first delivery no longer collides.

## Purchasing: packs, deliveries and prices

Quantities on the wire are always **units**; packs are a way of entering them. A purchase order line accepts `orderedPacks` (+ optional `unitsPerPack`) or `orderedQty`, and `packCost` or `unitCost`. Packs win when both are sent, and the pack used is stored on the line so a later product edit can't restate the order. Omitting the cost falls back to the supplier's price list, then to a **400** naming the product.

| Endpoint | Permission | Notes |
| --- | --- | --- |
| `GET /purchasing/purchase-orders` | `purchasing.view` | `unitCost`, `packCost` and `shippingCharges` are **null** without `costs.view`. |
| `GET /purchasing/purchase-orders/:id` | `purchasing.view` | Lines add `orderedPacks`, `unitsPerPack`, `packCost`, `receivedQty`, `freeQty`, `rejectedQty`, `outstandingQty`, `outstandingPacks`. `selfApprovalBlocked` is true when the caller raised the order and their role may not approve its own requests. Phone Phase 2: each line adds `lastPaid` (`{ unitCost, poNumber, at }` from the latest line for that product on another order of this branch issued, received or short-closed before this one was raised; `null` if none), the order adds `supplierSpendThisMonth` (`{ amount, orders, from, basis: "issued_orders" }`: this branch's orders to the supplier issued this calendar month in branch time, valued unit cost × ordered units as the dashboard's Purchases) — both **null** without `costs.view` — and `sentBack` (below). |
| `POST /purchasing/purchase-orders/:id/send-back` | `purchasing.approve` | Phone Phase 2 "Send back with a question". Body `{ question (required, trimmed, ≤ 500), expectedUpdatedAt? }`. `pending_approval` → `draft` with `sentBackQuestion`, `sentBackAt`, `sentBackBy`; same self-approval rule and staleness check (**409**) as approve; **400** once it is no longer waiting. Audits `purchase_order.sent_back` (closes the approval's task notices, in Done today) and tells the raiser (not themselves) "Order sent back · PO-…" without the question; push words stay generic. `GET …/:id` returns `sentBack: { question, at, by: { id, fullName }, answer, answeredAt }`. A sent back draft can't be issued (**400** `PO_SENT_BACK`); Daily work shows it to its raiser as "Answer question on purchase order". |
| `POST /purchasing/purchase-orders/:id/resubmit` | `purchasing.manage` | Body `{ answer? (≤ 500) }`. Only a sent back draft: `draft` → `pending_approval`, keeping the question with `sentBackAnswer`/`sentBackAnsweredAt`. Audits `purchase_order.resubmitted`. |
| `POST /purchasing/purchase-orders/:id/hold-delivery` | `purchasing.receive` | Body `{ reasons: ("over_delivery" \| "price_variance")[], detail, delivery }`, where `delivery` is the receive body as typed. Saves it as a **held delivery** (`awaiting_approval`) — no stock, no ledger — and notifies the holders of `purchasing.approve` at this branch (owners always), excluding the caller, with a link to `/purchasing?po=…&held=…`. One held delivery per receiver per order: sending again replaces it, and re-notifies only for a new reason or after ten minutes (`alreadyAsked: true`). Returns `{ held, notified, alreadyAsked }`. |
| `GET /purchasing/held-deliveries` | `purchasing.view` | Default includes `awaiting_approval` and `approved`; an explicit status filters `awaiting_approval` \| `approved` \| `accepted` \| `rejected`. Typed costs are withheld without `costs.view`. Responses include `approvalReview`, `executionApprovalId`, `executedBy` and `executedAt`. `GET /purchasing/purchase-orders/:id` also returns the order's waiting ones as `heldDeliveries`. Each row carries `lastApproval: { state, approvedVersion, approvedAt, changes }` (W5 #67): `none` (never approved), `current` (the approval covers it as it stands; note edits keep this), `changed` (approved, then a material edit cleared the approval — `changes` names where, in words, never values) or `revoked`. The web shows "Changed since approval — needs fresh approval." from it. |
| `PATCH /purchasing/held-deliveries/:id` | `purchasing.approve` | Save `{ expectedVersion, expectedDigest, delivery, updateSupplierPrice? }` before approving corrections. The old preview includes the PO revision, so concurrent agreement changes reject. Original receiver input is retained; corrections become `preparedPayload`. Returns a fresh `approvalReview`; material changes invalidate prior evidence. Omitted optional header/line fields retain saved values, including supplier delivery note, exact costs and exception choices; the submitted line list determines included products. An omitted supplier-price choice retains its saved value; an explicit boolean changes it. Cost edits require `costs.view`. |
| `POST /purchasing/held-deliveries/:id/accept` | `purchasing.approve` | Requires `{ approvalId, expectedVersion, expectedDigest }`. Can approve the current saved document directly without PATCH or submitting redacted costs. Saves immutable approval for the exact delivery, PO revision and exception choices; no stock, receipt, supplier invoice or balance changes. Reuse the approval UUID for retry; use a new one for explicit reapproval. |
| `POST /purchasing/held-deliveries/:id/post` | `purchasing.receive` | Body `{ approvalId }` pins the displayed approval. Posts the approved saved delivery, accepting its scoped quantity/price exceptions through persisted approval rather than granting the executor approval permission. Current approver/executor rights are checked after locks. Stock, quarantine, GRN, supplier invoice/price updates, held status and audit commit together. Concurrent/repeated posts return the original receipt link. |
| `POST /purchasing/purchase-orders/:id/prepared-receipts` | `purchasing.manage` | **Remote preparation** of a delivery from the supplier's note. Body `{ delivery: { supplierDeliveryNote?, acceptOverDelivery?, acceptPriceVariance?, updateSupplierPrice?, lines }, notes? }` — the receive body without `purchaseOrderId` or `receivedOn`. Saves a `draft` prepared receipt; no stock, receipt, invoice or price change. Lines must be on the order, once each; costs need `costs.view`. One open (draft or approved) prepared receipt per order: **409** `RECEIPT_ALREADY_PREPARED`. Approvers at the branch are notified. |
| `GET /purchasing/prepared-receipts` | `purchasing.view` | Open (draft and approved) prepared receipts by default; `status` filters `draft` \| `approved` \| `posted` \| `cancelled`. Responses carry `approvalReview` (null once it can no longer be approved), `executionApprovalId`, `preparedBy`/`approvedBy`/`executedBy` with times, `orderOpen` and `selfApprovalBlocked`. Typed costs are withheld without `costs.view`. `GET /purchasing/purchase-orders/:id` also returns the order's open ones as `preparedReceipts`. Each row carries `lastApproval: { state, approvedVersion, approvedAt, changes }` (W5 #67): `none` (never approved), `current` (the approval covers it as it stands; note edits keep this), `changed` (approved, then a material edit cleared the approval — `changes` names where, in words, never values) or `revoked`. The web shows "Changed since approval — needs fresh approval." from it. |
| `PATCH /purchasing/prepared-receipts/:id` | `purchasing.manage` | Body `{ expectedVersion, delivery?, notes? }`. **409** unless `expectedVersion` is the current revision. A material change (any delivery field) advances the revision, clears the approval and returns the receipt to `draft`, even when a value is later restored; `notes` change metadata only and keep the approval. Without `costs.view`, saved costs are kept and typed costs refuse. |
| `POST /purchasing/prepared-receipts/:id/approve` | `purchasing.approve` | Body `{ approvalId, expectedVersion, expectedDigest }` from `approvalReview`. Records exact `prepared_receipt.post` evidence for the delivery, its exception choices, the order revision and what each order line had already received; status `approved`, nothing else changes. Self-approval follows the tenant setting. Reuse the approval UUID to retry; a new one replaces the approval. |
| `POST /purchasing/prepared-receipts/:id/post` | `purchasing.receive` | **Physical (counter).** Body `{ approvalId }` must be the displayed `executionApprovalId` (**409** otherwise). Books the delivery in through the normal receiving path, received on the branch's business date: tolerances, price variance, cost/expiry conflicts, damaged-unit quarantine, supplier price updates and the placeholder supplier invoice behave as for any delivery, with the approver's exceptions carried by the evidence. The approval is revalidated under the order lock (a delivery booked in between or an order edit is `APPROVAL_STALE`) and approver/executor rights again after batch-lock waits. Stock, GRN, invoice, status and audit (requester, approver, executor) commit together; repeats return the same receipt. While a prepared receipt is open (draft or approved), `purchase-orders/receive`, held-delivery posting and `hold-delivery` refuse with **400** `RECEIPT_PREPARED`, and preparing refuses with **409** `DELIVERY_AWAITING_APPROVAL` while a held delivery is waiting, so the same goods can never be booked in twice. Also a signed terminal command. |
| `POST /purchasing/prepared-receipts/:id/cancel` | `purchasing.manage` or `purchasing.approve` | Body `{ reason }`. Closes a draft or approved prepared receipt; nothing is booked in. |
| `POST /purchasing/held-deliveries/:id/reject` | `purchasing.approve` | Body `{ reason }`. Nothing is booked in; the receiver is notified with the reason. **409** once decided. |
| `GET /purchasing/deliveries` | `purchasing.view` | Goods receipts for the branch, newest first. Query `supplierId`, `from`, `to`, `q`. Per-delivery `paidUnits`, `freeUnits`, `rejectedUnits`, and `value` (null without `costs.view`). |
| `GET /purchasing/reorder-suggestions` | `purchasing.manage` | Products at or below their reorder level after subtracting **available** stock and everything already on order, grouped by the cheapest active supplier who lists them. `unassigned` holds those no supplier prices. |
| `POST /purchasing/purchase-orders/receive` | `purchasing.receive` | Lines accept `packs`/`receivedQty`, `freeQty`, `rejectedQty` (+ `rejectedReason`, required), `packCost`/`costPrice`, `sellingPrice`, `onCostConflict`. Body accepts `supplierDeliveryNote`, `acceptOverDelivery`, `acceptPriceVariance`, `updateSupplierPrice`. |
| `GET /purchasing/supplier-prices` | `costs.view` | Compact price map (`productId`, `unitCost`, `unitsPerPack`, `discountPercent`) for prefilling order lines. |
| `GET /purchasing/batch-lookup` | `purchasing.receive` or `inventory.view` | `productId` + `batchNo` → whether that batch is already on the shelf here, with its expiry, units on hand and whether its expiry is still unconfirmed. Cost is withheld without `costs.view`. |
| `GET /suppliers/:id/prices` | `suppliers.manage_prices` | The supplier's price list with `lastUnitCost` and `priceDrift` beside the agreed cost. |
| `PUT /suppliers/:id/prices` | `suppliers.manage_prices` | Upsert one product's price (`packCost` or `unitCost` required). |
| `DELETE /suppliers/:id/prices/:productId` | `suppliers.manage_prices` | Removes one product from the list. |

Held adjustments and deliveries keep `accepted` for successfully posted history; the new `approved` state awaits physical execution. Existing records are not given invented approval or executor evidence. Notes preserve approval; material edits advance revision even if restored. Approved deliveries continue blocking alternate receiving on the PO until posted/rejected. An authorized reviewer can issue fresh approval if previous evidence is revoked or its approver loses rights. There is no extra two-person rule or mandatory approval TTL. Notifications distinguish approval from posting.

Deploy API/web together for the new approval DTOs and actions. The action registry permits remote preparation/approval and marks posting as physical; actual enrolled-terminal/attendance cutover and signed original-result command receipts remain coordinated P1/P2/P6 work. Existing approval-optional direct workflows retain their current thresholds and permissions.

Two refusals from receiving carry a machine-readable `code` so a client can ask the user instead of failing:

| `code` | Status | Body | Meaning |
| --- | --- | --- | --- |
| `OVER_DELIVERY` | 400 | `overDeliveries[]` | More arrived than is outstanding, beyond `goodsReceiptOverTolerancePercent`. Retry with `acceptOverDelivery: true` as a caller holding `purchasing.approve`. |
| `EXPIRY_CONFLICT` | 400 | `expiryConflicts[]` | The batch number is on file with a different expiry. Retry with `onExpiryConflict: "use_existing"` per line, or `"correct_existing"` — which is accepted only for a batch still awaiting expiry review, and only from a caller holding `inventory.manage`. |
| `PO_NOT_OPEN` | 400 | `status` | The order is no longer open for receiving (fully received, short-closed, cancelled, not yet issued). Re-read the order. |
| `PRICE_VARIANCE` | 400 | `priceRises[]` | Billed above the agreed price by more than `purchasePriceVarianceTolerancePercent`. Retry with `acceptPriceVariance: true` (and optionally `updateSupplierPrice: true`) as a caller holding `purchasing.approve`. A price drop never triggers this. |
| `COST_CONFLICT` | 400 | `costConflicts[]` | A batch is already in stock at a different cost. Retry with `onCostConflict: "keep_existing" \| "update_cost"` per line. |

## Supplier invoices, payments and debit notes

| Endpoint | Permission | Notes |
| --- | --- | --- |
| `GET /purchasing/payables` | `purchasing.invoice` or `suppliers.pay` | Branch totals: `outstanding`, `overdue`, `awaitingInvoice` (+ count of deliveries still on a placeholder), `openCredits`. |
| `GET /purchasing/invoices` | `purchasing.invoice` or `suppliers.pay` | Query `supplierId`, `status` (`outstanding`, `overdue`, or an invoice status), `source` (`system` = delivery awaiting invoice), `from`, `to`, `q`. |
| `GET /purchasing/invoices/:id` | `purchasing.invoice` or `suppliers.pay` | Lines, deliveries, payments, debit notes and `match` — per-product ordered / received / billed with a `status` and `valueAtStake`. |
| `GET /purchasing/invoices/unbilled-deliveries` | `purchasing.invoice` | `supplierId` → deliveries no real invoice covers yet, with their billable lines. |
| `POST /purchasing/invoices` | `purchasing.invoice` | The supplier's invoice: `invoiceNumber`, `invoiceDate`, optional `dueDate` (else supplier terms), `receiptIds[]`, `lines[]` (`productId` or `description`, `qty`, `unitCost`), optional `taxAmount`, `shippingAmount`. Voids the placeholders of the linked deliveries and moves their allocations across. **409** if this supplier's number is already recorded. |
| `POST /purchasing/invoices/:id/void` | `purchasing.invoice` | `{ reason }`. Refused while payments or debit notes are set against it. |
| `GET /purchasing/payments` | `purchasing.invoice` or `suppliers.pay` | Query `supplierId`, `from`, `to`. |
| `POST /purchasing/payments` | `suppliers.pay` | `supplierId`, `paidOn`, `amount`, `method` (`bank_transfer`, `cheque`, `cash`, `card`, `other`), optional `reference`, `notes`, `allocations[]`. Without allocations the amount settles the oldest due first; either way the whole amount must land on open invoices (**400** "more than is owed"). Accepts `Idempotency-Key` (scope `supplier_payment`). At a branch live on PharmaCeylon POS, outside an owner's fallback, this route records nothing (#294), checked inside the recording transaction: **cash** and **other** are refused with `TERMINAL_REQUIRED` (prepare and approve a **supplier cash payout** below; the counter pays it from the drawer), and **bank transfer, cheque and card** with `PAYMENT_EVIDENCE_REQUIRED` (record them through `POST /purchasing/payments/evidenced` with the document). A retry with the `Idempotency-Key` of a payment recorded before go-live still replays it. Before go-live and during a fallback it works as before. |
| `POST /purchasing/cash-payouts` | `suppliers.pay` | Prepare a **cash** supplier payout for this branch: `supplierId`, `paidOn`, `amount`, optional `reference`, `notes`, `allocations[]`, `purchaseOrderId`. Validates allocations against open invoices without writing money. One open payout per supplier per branch (**409** if another is waiting). Self-approves when the preparer may self-approve on `suppliers.pay`. |
| `POST /purchasing/cash-payouts/:id/approve` | `suppliers.pay` | Management approval body pins `supplier_cash_payout.execute` (same shape as other approval reviews). |
| `POST /purchasing/cash-payouts/:id/cancel` | `suppliers.pay` | Requester or payer cancels while `prepared`/`approved`. |
| `GET /purchasing/cash-payouts` | `suppliers.pay` | Query `supplierId`, `status`, `readyAtCounter=true` for approved payouts waiting at the counter. |
| `GET /purchasing/cash-payouts/:id` | `suppliers.pay` | Full payout with `readyAtCounter`, `approvalReview`, allocation preview and people. |
| `POST /purchasing/cash-payouts/:id/execute` | `suppliers.pay` | **Counter only** (`@CounterRoute()` → `TERMINAL_REQUIRED` on the browser). Signed command body `{ cashPayoutId }`, `approvalEvidenceId` = `executionApprovalId`, receipt `supplier_cash_payout.executed` with `supplierPaymentId` and `amountMinor`. Needs `suppliers.pay` on the signed command (403 `PERMISSION_DENIED` without it). Posts a `cash` `SupplierPayment` and a till **cash out** on the executor's open shift. Refusals: 409 `SHIFT_REQUIRED` without an open shift; 409 `INSUFFICIENT_DRAWER_CASH` when expected cash on that shift is below the payout (`expectedCashMinor` / `requiredMinor` in the body). The shift row is locked for update so two payouts cannot overdraw the drawer. Optional `Idempotency-Key` (scope `supplier_cash_payout_execute`). Listed on `GET /counter-work` as kind `supplier_cash_payout` → P6 destination `supplier_payout` (planned). |
| `POST /purchasing/payments/:id/void` | `suppliers.pay` | `{ reason }`. The row is kept and marked voided; the invoices it settled go back to owing. |
| `GET /purchasing/debit-notes` | `purchasing.invoice` or `suppliers.pay` | Raised automatically when a supplier return completes. |
| `POST /purchasing/debit-notes/:id/apply` | `suppliers.pay` | Optional `allocations[]`; otherwise the oldest open invoices first. A remainder stays open. |
| `POST /purchasing/debit-notes/:id/void` | `purchasing.invoice` | Refused once any of it has been applied. |

`POST /suppliers/invoices/:id/payments` (the supplier page) now records a ledger payment too, so it appears in the payment history and can be voided. It records method `other`, so at a live branch (the invoice's) it is refused with `TERMINAL_REQUIRED` like the route above (#294); an older invoice with no branch is refused while any of the tenant's branches is live. The web also treats a rollout it couldn't read ("unknown") as live; the API always reads the stored state, so it has no unknown. Invoice numbers are unique **per supplier**.

Delivery lines report `orderedUnitCost` beside `unitCost` and a `variancePercent`, so what the price did between agreeing and being billed is answerable later without reading the order back.

All three refusals roll the whole delivery back: no units, no GRN, no invoice. Free units enter stock at no charge and lower the batch's effective cost; rejected units enter stock and are quarantined against the GRN; neither closes the ordered quantity. Receiving also refreshes the supplier's `lastUnitCost` for each line.

## Pricing / tax (Sri Lanka–oriented, configurable)

- **`PRICING_VAT_RATE_PERCENT`**: default `0`. When a checkout line omits `taxAmount`, VAT is computed as **exclusive** on `(unitPrice × qty − discountAmount)`, rounded half-up to 2 decimal places.
- Set to the statutory rate for your deployment when you want server-driven VAT without the client sending line tax.

### Currency: LKR only

`Tenant.currency` accepts **`LKR` and nothing else**, validated with `@IsIn(SUPPORTED_CURRENCIES)` on both `PATCH /tenant/profile` and the onboarding draft. `common/currency.constants.ts` is the single list.

The app has no shared currency formatter — the rupee symbol is a literal across roughly forty screens, receipts and reports. Onboarding previously offered seven currencies, so a tenant could select AED and then be shown, and print, rupees everywhere. Restricting the input was chosen over shipping that mismatch.

**Widening the list is the last step of multi-currency support, not the first.** Add a `formatCurrency` driven by `Tenant.currency`, remove the hardcoded literals, then extend `SUPPORTED_CURRENCIES` and `CURRENCY_OPTIONS` in the web app. `COUNTRY_OPTIONS` keeps its full list throughout — timezone and phone code are honoured for real; only currency is pinned.

## Customers and prescriptions

Two read paths per entity, deliberately different, because a counter picker and a management page want opposite things.

| Endpoint | Purpose |
| --- | --- |
| `GET /customers?q=` | POS picker. Capped at 50, **active only** — the till must never attach a retired profile to a new sale. |
| `GET /customers/directory` | Customers page. `q`, `status` (`all`/`active`/`inactive`/`owes`/`refill`), `page`, `pageSize` (max 100); returns `{ items, total, page, pageSize, owesCount, owesTotal, views, refillDue }` and includes deactivated records. Filters that narrow on top of `status`: `owes` (`over90`: some of it is from a sale over 90 days ago; `none`), `lastVisit` (`30`/`90`: bought within that many days; `over90`; `never`), `prescriptions` (`active`/`none`) and `loyalty`. `sort` (`name`, the default, `lastVisit`, `bought` or `owes`) and `dir` (`asc`/`desc`) order every match, not one page; someone with no value is last either way. `refill` keeps active customers with a prescription ending from today to 14 days ahead in the tenant's time zone; `refillDue` is `{ count, by }` for the whole pharmacy whatever the filters. `views` is `{ all, owes, refill, active, inactive }`: how many customers each status holds under the same `q` and filters, whatever `status` is asked for. `owes` keeps customers who owe money on account; `owesCount` is how many do and `owesTotal` what they owe together, tenant-wide. Each item also carries `lastVisitAt` and `spend` (posted sales only), `activePrescriptions` (no end date, or ending today or later in the tenant's time zone) and `nextPrescriptionEnd` (the soonest of those end dates), and `owes`: credit on their sales (posted, part or wholly refunded) net of refunds put back on credit, less customer payments that still stand, `"0.00"` when nothing (the same rule as the dashboard's receivables and the customer page's credit). |
| `GET /customers/:id/profile` | Profile plus the latest 20 purchases, up to 100 prescriptions, `counts` (`purchases` and `prescriptions` in all) and lifetime-value stats. |
| `GET /customers/:id/purchases` | Everything the customer bought at any branch, newest first: `page` (from 1), `pageSize` (default 10, max 100); returns `{ items, total, page, pageSize }`, items as in the profile's `sales`. `customers.view`. |
| `PATCH /customers/:id` | Partial update; `customers.manage`. |
| `GET /customers/:id/profile` → `account` | `owes`, `creditAllowed`, `creditLimit` (null for no limit), `creditSaleCount`, `unpaidByAge` (the aged receivables bands, each `{ amount, sales }`), `lastPayment` (`{ amount, paidAt }`, the newest that still stands, or null) and the 200 newest `creditSales`, each with `creditAmount` (net of refunds to credit), `paidAmount` and `unpaidAmount`. |
| `GET /customers/:id/account` | What the counter shows on Cash & shift → Customer payment: `{ customerId, fullName, owes, creditAllowed, creditLimit, unpaidSales: [{ saleId, invoiceNo, soldAt, unpaidAmount }] (oldest first), payments }`, `payments` being the last 10 as in `GET /customers/:id/payments`. `customers.view`. A PIN-opened counter login may call it, and `POST /customers/:id/payments` and its void, for card and wallet payments. |
| `GET /customers/receivables/ageing` | Aged receivables for the whole pharmacy, as of now: `{ asOf, total, customerCount, ages, customers[] }`. `ages` splits unpaid credit into `d0_30`, `d31_60`, `d61_90` and `d90_plus` by whole days since each sale (a part-paid sale's remainder stays in its sale's band). Each customer has `customerId`, `fullName`, `phone`, `owes`, `creditLimit`, `oldestSoldAt`, `unpaidSales` and `ages`, most owed first. Not split by branch: credit belongs to the customer. `reports.view` and `customers.view`. |
| `GET /customers/:id/payments` | The customer's payments against credit, newest first, at most 100: `paymentNo` (`CPAY-00001`), `amount`, `method`, `reference`, `notes`, `branchName`, `takenBy`, `voidedAt`, `voidReason` and `allocations` (`saleId`, `invoiceNo`, `soldAt`, `amount`). `customers.view`. |
| `POST /customers/:id/payments` | `{ requestId, amount, method, reference?, notes?, allocations? }`. `requestId` is a new UUID per payment: a retry with the same key returns the first payment with `replayed: true` and records nothing, and the same key with another customer, amount or method is refused (409 `CUSTOMER_PAYMENT_REQUEST_REUSED`). `method` is `cash`, `card` or `mobile_wallet`. Without `allocations` it pays the oldest unpaid credit sales first; with them, each `{ saleId, amount }` must be one of the customer's unpaid credit sales, within what's left on it (400 `CUSTOMER_PAYMENT_SALE` / `CUSTOMER_PAYMENT_SALE_TOO_MUCH`), and they must add up to `amount` (400 `CUSTOMER_PAYMENT_SPLIT`). Never more than the customer owes (400 `CUSTOMER_PAYMENT_TOO_MUCH`, `CUSTOMER_OWES_NOTHING`). Needs `x-branch-id`: the branch that took it. Returns `{ payment, owes, settledSaleIds, replayed }`; `settledSaleIds` are the sales this payment finished paying (empty on a replay). When the customer is an active rewards member and credit earns once paid, each of those sales earns now on its credit share, in the same transaction: an `earn` ledger row keyed `earn:credit:<saleId>:<paymentId>` (source the payment), at the multiplier stored with the sale, dated and expiring from the payment; a share refunded before payment is taken back at once. Audit `customer_payment.recorded`. `customers.collect_payment`. At a branch live on PharmaCeylon POS this route refuses `cash` (`TERMINAL_REQUIRED`): the counter's signed command takes it, with the command id as the request id, puts it in the signer's open shift drawer (till cash in, `referenceType` `customer_payment`, the shift on the payment) and returns receipt `customer_payment.recorded` (`customerPaymentId`, `paymentNo`, `amountMinor`, `owesMinor`, `settledSaleIds`, `allocations`). 409 `SHIFT_REQUIRED` without an open shift. |
| `POST /customers/:id/payments/:paymentId/void` | `{ reason }` (3 to 500 characters). What it paid goes back on what's owed, and points that the credit share of those sales earned when paid go back too (`earn_reversal:credit:<saleId>:<earning paymentId>`, source this payment); paying the sale off again earns them again. 409 `CUSTOMER_PAYMENT_VOIDED` if already reversed; 409 `CUSTOMER_PAYMENT_SALE_REFUNDED` once a sale it paid has been refunded, because that refund gave the paid part back as money. Returns `{ payment, owes }`. Audit `customer_payment.voided`. `customers.void_payment`. At a live branch this route refuses reversing a cash payment (`TERMINAL_REQUIRED`): the counter's signed command does it, handing the cash back out of the signer's open drawer (till cash out, `customer_payment_reversal`; 409 `INSUFFICIENT_DRAWER_CASH` when the drawer is short) and returns receipt `customer_payment.reversed`. The signed command reverses cash payments only (400 for card or wallet). |
| `PUT /customers/:id/credit` | `{ creditAllowed, creditLimit? }`: allow or stop credit, and the most the customer may owe (null for no limit). A limit below what they owe now only stops new credit. Audit `customer.credit_changed`. `customers.manage_credit`. |
| `GET /prescriptions?q=` | POS picker, branch-scoped, capped at 50. |
| `GET /prescriptions/register` | Prescriptions page. `q`, `status` (the quick filter: `not_checked`, `not_dispensed`, `runs_out` (ends from today to 14 days ahead), `valid`, `expired` or `cancelled`; anything else is no filter, and every list but `cancelled` leaves cancelled ones out), `validity` (`all`/`valid`/`expired`/`by_rule`: the pharmacy's rule set the end date/`no_end`, only with the rule off), `checked` (`no`: no registered pharmacist checked it; `yes`), `prescriber` (doctor name as recorded, case-insensitive), `dispensed` (`yes`/`no`), `issued` (`30`/`90`: within that many days; `over90`), `page`, `pageSize`. `sort` (`rxNumber`, `patient`, `prescriber` or `validUntil`, no end date last either way) and `dir` (`asc`/`desc`) order every match; newest issued first otherwise. `validityMonths` is the pharmacy's rule. `views` is `{ all, not_checked, not_dispensed, runs_out, valid, expired, cancelled }`: how many each `status` holds under the same search and other filters. `summary` is `{ total, valid, notChecked, runsOut: { count, soonest } }` for the whole branch register, whatever the filters. Also returns `notCheckedCount` and `prescribers: { name, count }[]` for the whole branch register, whatever the filters (#365). Each row carries `_count.sales` and `dispensings`, both counting only this branch's sales that are not voided: the latest five dispensed against it, newest first, as `{ saleId, invoiceNo, status, dispensedAt, dispensedBy: { id, fullName, slmcNumber } \| null }` (`slmcNumber` null when no registration was checked; W5 #67). |
| `GET /prescriptions/register/export` | The register under the same filters and order as a UTF-8 CSV with a byte-order mark; **`prescriptions.export`**. More than 5,000 matches is a 400 rather than a short file. Audited as `prescriptions.exported` with the count and filters. |
| `GET /prescriptions/:id/record` | The panel a prescription opens in; `prescriptions.view`. The register's row plus `branch`, with the latest 20 `dispensings`, each with `grandTotal` (null without `sales.view`) and `items: { id, name, batchNo, expiryDate, qty, needsPrescription }[]`. The items are what the linked sales sold: what the doctor prescribed is not recorded. `needsPrescription` is false for anything else on the same bill. Opens from any branch where the caller holds `prescriptions.view`, since a customer's history spans branches; 404 otherwise (activity, notes and the changes below too). Also `validityMonths`, `hasCounter` (its branch has gone live on PharmaCeylon POS) and `canManage` (the caller holds `prescriptions.manage` at its branch). |
| `GET /prescriptions/:id/activity` | Newest first: `prescription.recorded`, `prescription.corrected` (`changes: { field, from, to }[]`, `clearedCheck`), `prescription.checked`, `prescription.linked` (`from`, `to`), `prescription.cancelled` (`reason`), `prescription.dispensed` (each sale against it at this branch, voided ones included, with `saleStatus`) and `prescription.note`; `prescriptions.view`. |
| `POST /prescriptions/:id/notes` | `{ body }` (trimmed, 1–1000 characters) adds an append-only note for the team; `prescriptions.view`. Audited as `prescription.note_added`, without the text. Returns the new activity entry. |
| `POST /prescriptions/:id/correct` | `{ revision, patientName, doctorName, doctorRegNo, issuedOn, validUntil }`, the details as they should read; `prescriptions.manage`. Only until the first sale on it that isn't voided (409 `PRESCRIPTION_DISPENSED`). An empty `validUntil` keeps an end date the rule set while `issuedOn` is the same, whatever the rule is now; the rule is applied again only when `issuedOn` changes or a doctor's date is removed. Clears the pharmacist's check, so it needs checking again, and raises `revision`. 409 `PRESCRIPTION_CHANGED` when `revision` is out of date. Audit `prescription.corrected` names the fields, never their values. |
| `POST /prescriptions/:id/cancel` | `{ reason }` (3–300 characters); `prescriptions.manage`. Any time, and can't be undone. It stays on record and past sales keep their link; counters no longer list it and checkout refuses it (400 `PRESCRIPTION_CANCELLED`). Any change to a cancelled one is 409 `PRESCRIPTION_CANCELLED`. |
| `PUT /prescriptions/:id/customer` | `{ customerId }`, null to take the customer off; `prescriptions.manage`. Keeps the pharmacist's check. Once something was sold on it, the customer it has stays (409 `PRESCRIPTION_DISPENSED`). |
| `POST /prescriptions/:id/check` | `{ revision, pharmacistApproval? }`; `prescriptions.create`. A registered pharmacist's check on the web, under the same rules as recording one there. At a live branch it is the signed counter command (403 `PRESCRIPTION_AT_COUNTER`). |
| `GET /prescriptions/rules` | `{ validityMonths, today }` for the counter's form; `prescriptions.view`. |
| `GET /prescriptions/cosigners` | Who may co-sign a prescription recorded on the web: `prescriptions.create` at the branch and a current SLMC registration (#295). Same shape as `GET /sales/pos/approvers`; `prescriptions.create`. |
| `POST /prescriptions` | Record one presented at the counter; `prescriptions.create`. Classified `clinical`. Also a signed terminal command, which additionally needs the session's pharmacist to hold a current SLMC registration (see "Signed terminal commands"); the desktop uses only that. From the browser, it is refused with 403 `PRESCRIPTION_AT_COUNTER` at a branch live on PharmaCeylon POS outside a fallback, and elsewhere needs the recorder's own current SLMC registration or a registered pharmacist's PIN co-sign (`pharmacistApproval`; 403 `RECORDER_NOT_QUALIFIED` / `APPROVER_NOT_QUALIFIED`), see "Prescription recording on the web". Both paths write a `prescription.recorded` audit. A number already used at the branch is 400. |

**Semantics**

- **Credit at checkout.** A credit tender needs `customerId` (400 `CREDIT_NEEDS_CUSTOMER`), a customer allowed credit (400 `CREDIT_NOT_ALLOWED`) and room under their limit, counting what they owe now (400 `CREDIT_LIMIT`). Credit stays online only.
- **Refunds of credit sales.** Only the unpaid part of a sale's credit can go back on credit: choosing credit for more is 400 `REFUND_CREDIT_PAID`, and a refund "as paid" sends what the customer already paid back by the other methods, cash last. A sale with a standing customer payment against it can't be voided (400 `SALE_HAS_CUSTOMER_PAYMENTS`): reverse the payment first.
- **Customer history spans branches; the prescription register does not.** Someone who fills a prescription at one shop and returns to another is the normal case, so `/:id/profile` is tenant-scoped. `Prescription.rxNumber` is unique per branch, so the register follows the `x-branch-id` header.
- Lifetime value counts **posted** sales only — a voided or refunded sale is not spend.
- **Who recorded it, and who checked it.** Every prescription in `GET /prescriptions`,
  `GET /prescriptions/register`, `GET /prescriptions/:id`, the `POST /prescriptions` response and
  the profile's prescription history carries `recordedBy: { id, fullName }` (who typed it in) and
  `checkedBy: { id, fullName, slmcNumber } | null`: the pharmacist whose SLMC registration the
  signed counter command or the browser route relied on (the PIN co-signer, or the registered
  pharmacist recording it alone) and that registration's number. `checkedBy` is `null` for a
  prescription recorded on the web before #295, when that route checked no registration, and for one
  corrected and not checked since. It is stored with the prescription at
  record time (`prescription.checked_by` / `checked_registration_id`, pinned to each other by a
  composite foreign key), and prescriptions recorded at a counter before it existed were filled
  from their `prescription.recorded` audit provenance.
- **When a prescription ends.** The doctor's own date, or with none `prescriptionValidityMonths` months after its issue date (`PATCH /tenant/settings/prescriptions`, 0–24, default 3, 0 = never; that month's last day when it has no such day). The rule is applied as it is recorded, so changing it later doesn't move that date; one recorded before the rule existed keeps an empty stored date and the current rule is worked out when it is read. Every prescription carries `validUntil`, `validUntilSource` (`recorded`, `rule` or null) and `expired`. Its last day is still good, and the day turns over at midnight in the tenant's time zone, at checkout too.
- Every prescription also carries `revision` and `cancelled: { at, reason, by } | null`. A customer's active prescriptions and refills leave cancelled ones out; their history keeps them.
- Deactivating a customer (`isActive: false`) hides them from the counter picker and keeps all history; there is no delete.
- `customers.manage` is separate from `customers.create` so counter staff can register a walk-in without being able to rewrite an existing profile. Defaults to owner, manager and pharmacist.

## Customer loyalty (C1 #397)

Points and tiers for enrolled customers. Types are in `@pharmaceylon/shared` (`loyalty.ts`). Money is a two-decimal string, points a whole number. Points belong to the pharmacy, so every route is tenant-scoped, not branch-scoped.

| Endpoint | Purpose |
| --- | --- |
| `GET /customers/:customerId/loyalty` | `CustomerLoyaltyResponse`: `programEnabled`, the consent wording, `hasMobile` and `member` (null if they never joined). The member summary carries the tier in force (`tier`: the owner's hand-set tier while it lasts, else `reachedTier`), `override`, `perks`, `pointsBalance` and its LKR `pointsValue`, `expiringSoon` (points expiring in the next 30 days and the first date), the 12-month `qualifyingSpend`, `qualifyingVisits` and `averageBasket`, and `nextTier` with `spendLeft` and `visitsLeft`, and the `consent` record (the wording agreed to, who took it and at which branch). `program` gives the counter the redemption rules: `pointValue`, `minRedeemPoints`, `maxRedeemPercent`, `smsReady` (false until an SMS provider is set up), `codeLength` and `codeMinutes`; and what joining gets, told at sign-up: `pointsPerSpendUnit`, `spendUnit` and `tiers` with their perks, lowest first. For the tier beside each name in its customer search, the counter also calls `GET /loyalty/members` (a PIN-opened login may), whose answer carries `programEnabled`. `loyalty.view`; counter route. |
| `GET /customers/:customerId/loyalty/ledger` | Points history, newest first: `page`, `pageSize` (max 100); each row has `kind`, signed `points`, `remainingPoints` and `expiresAt` for a lot, the sale's invoice, branch, who did it and the reason. `loyalty.view`. |
| `GET /customers/:customerId/loyalty/tier-history` | `{ items: LoyaltyTierChangeItem[] }`, newest first, at most 50: `from` and `to` tier (null before joining or after leaving), `reason` (`enrolled`, `upgrade`, `downgrade`, `refund_undo`, `override`, `override_ended`, `left`), `note`, the sale that caused it and who did it. `loyalty.view`. |
| `POST /customers/:customerId/loyalty/enrol` | `{ consentText, branchId? }`. `consentText` must be exactly the current wording (400 `LOYALTY_CONSENT_MISMATCH`); the customer needs a mobile number (400 `LOYALTY_MOBILE_REQUIRED`) and an active record (409 `CUSTOMER_INACTIVE`); the programme must be on (409 `LOYALTY_PROGRAM_OFF`); 409 `LOYALTY_ALREADY_MEMBER`. Posted, part-refunded sales from the last 12 months count toward the starting tier and visits, net of their refunds, and earn no points. A customer who left may join again, from zero points. A counter login records its own branch. Audit `loyalty.member.enrolled` / `rejoined`. `loyalty.enrol`; counter route. |
| `POST /customers/:customerId/loyalty/leave` | `{ reason? }`. The remaining points are ended with an `adjust` row, the tier and any hand-set tier end (`left` in tier history); purchase history stays. Audit `loyalty.member.left`. `loyalty.enrol`. |
| `POST /customers/:customerId/loyalty/adjustments` | `{ points, reason, requestId }`, or the key in an `Idempotency-Key` header instead of `requestId` (400 `LOYALTY_REQUEST_ID_REQUIRED` with neither, 400 `LOYALTY_REQUEST_ID_INVALID` when both are sent and differ): signed whole points, at most 1,000,000 either way; a removal can't take the balance below zero (409 `LOYALTY_ADJUST_BELOW_ZERO` with `available`). Added points expire like earned ones. The same key posts once and returns `replayed: true`; the same key with other points or another reason is refused (409 `LOYALTY_REQUEST_REUSED`). Audit `loyalty.points.adjusted`. `loyalty.adjust`. |
| `PUT /customers/:customerId/loyalty/tier-override` | `{ tierId, reason, until }`, `until` in the future and within 24 months. Owner only (403 `LOYALTY_OWNER_ONLY` for anyone else, even with the key). Audit `loyalty.tier.overridden`. `loyalty.configure`. |
| `DELETE /customers/:customerId/loyalty/tier-override` | Owner only: end the hand-set tier early. Audit `loyalty.tier.override_ended`. `loyalty.configure`. |
| `GET /loyalty/settings` | `LoyaltySettings`: the programme and its tiers, the starting values before anyone saves (`updatedAt: null`). `loyalty.view`. |
| `PUT /loyalty/settings` | `LoyaltySettingsInput`, saved whole, money as numbers. One to six tiers in rank order: the first needs no spend or visits, each tier above needs more spend and no fewer visits (400 `LOYALTY_TIERS_INVALID`). Tiers are matched by rank; one can be removed from the top only if nobody holds it and no tier history names it (409 `LOYALTY_TIER_IN_USE`). The SMS provider is not set here. New thresholds apply as members' sales post and at the nightly review. Audit `loyalty.settings.updated` with before and after. `loyalty.configure`. |
| `GET /loyalty/members?customerIds=` | Tier badge and balance for up to 100 customers (comma-separated), for the customer directory. Customers who never joined are left out. `loyalty.view`. |
| `GET /loyalty/members/counts` | `{ members, byTier: [{ tierId, members }] }`: active members in all and by the tier in force (a hand-set tier while it lasts). A tier nobody is in is left out. `loyalty.view`. |
| `GET /customers/directory?loyalty=` | The directory's membership filter: `members` lists customers enrolled now; a tier id lists members whose tier in force is that one (the owner's hand-set tier while it lasts, else the tier reached). Other values filter nothing. `customers.view`. |
| `GET /loyalty/report?from=&to=` | `LoyaltyReport` for a period (default the last 30 days, at most a year; 400 `LOYALTY_REPORT_RANGE`): members active now, joined and left; members per tier now; points earned, redeemed (net of refunds), expired, taken back and adjusted; points outstanding and their value; member sales that earned and their eligible spend net of refunds. Phase 6 adds: points earned, used and expired by month (the six calendar months in the pharmacy's time zone ending with `to`); tier moves in the period (up and down counts, joining and leaving excluded, the 20 newest); members' share of non-voided sales; the average sale for walk-ins and by each member's tier now; points earned and used by branch; active members enrolled over 90 days ago with no sale in 90 days, by the branch of their last sale (or where they joined); and members with points expiring within 30 days. `reports.view` or `loyalty.configure`. |

### Spending points (phase 3b)

Points are spent only at an enrolled online counter, after the member reads back a one-time code texted to their mobile. The code is bound to the counter staff session that asked for it (the PIN sign-in's own session, or the one named in `x-terminal-session`); a request from anywhere else is 403 `LOYALTY_COUNTER_ONLY`. Only a SHA-256 of the code is stored, and no response contains it.

| Endpoint | Purpose |
| --- | --- |
| `POST /customers/:customerId/loyalty/redemption-codes` | `{ points }`: the most the customer wants to spend. Texts the code through the programme's SMS provider and returns `LoyaltyRedemptionCodeView` (`codeId`, `points`, LKR `value`, `sentTo` like `••• 4567`, `expiresAt`, `attemptsLeft`). 409 `LOYALTY_SMS_NOT_SET_UP` while no provider is set up (there is none until the pharmacy chooses one), `LOYALTY_PROGRAM_OFF`, `LOYALTY_MEMBER_LEFT` or `LOYALTY_INSUFFICIENT_POINTS`; 400 `LOYALTY_BELOW_MINIMUM` or `LOYALTY_MOBILE_REQUIRED`; 429 `LOYALTY_CODE_RATE_LIMIT` with `retryAfterSeconds` (one a minute, three per 15 minutes per member); 502 `LOYALTY_SMS_FAILED` when the provider refuses, and the code is withdrawn. A new code replaces any unused one. Audit `loyalty.redemption_code.sent`. `loyalty.redeem`; counter route. |
| `POST /customers/:customerId/loyalty/redemption-codes/:codeId/verify` | `{ code }`: the digits read back (spaces ignored). 200 with `verified: true` and `useBy`, 15 minutes on. A wrong code is 400 `LOYALTY_CODE_WRONG` with `attemptsLeft`, and the try is kept; at the programme's limit (3 by default) it is `LOYALTY_CODE_LOCKED`, even for the right code. 404 `LOYALTY_CODE_NOT_FOUND` for a code sent from another session or for another customer; 409 `LOYALTY_CODE_EXPIRED` or `LOYALTY_CODE_USED`. Audit `loyalty.redemption_code.verified`. `loyalty.redeem`; counter route. |

**At checkout** the bill takes one `loyalty_points` payment line with `loyaltyRedemption: { codeId }` (400 `LOYALTY_POINTS_TENDER` otherwise), from the same counter session (`x-terminal-session`), for the member the code was sent to. In the sale's transaction, after its stock moves, the points leave the ledger (`redeem`, oldest expiry first) and the code is used up; any refusal posts nothing:

- 400 `LOYALTY_CODE_NOT_VERIFIED`, `LOYALTY_CODE_OTHER_CUSTOMER`, `LOYALTY_CODE_OTHER_COUNTER`, `LOYALTY_POINTS_AMOUNT` (not whole points at the code's point value) or `LOYALTY_POINTS_OVER_CODE`;
- 409 `LOYALTY_CODE_USED`, `LOYALTY_CODE_EXPIRED` or `LOYALTY_REDEEM_LIMIT` with `min` and `max`: at least the programme's minimum, and at most the balance, `maxRedeemPercent` of the bill and the value of the lines that earn points.

The points share of a bill earns no points. Audit `loyalty.points_redeemed`.

**Voids and refunds** give spent points back as points, never money. A refund puts what points paid back on points before anything else (`loyalty_points` first in the as-paid order; with a chosen `refundMethod`, the points share first and the rest to that method), and `refundMethod: "loyalty_points"` is refused (400). Points come back as `redeem_reversal` lots, one per lot they were taken from, with that lot's expiry date, or 30 days on if it has passed. A void gives back everything the sale spent.

## Dashboard / Daily work

`GET /dashboard/work` is a read-only projection of real pending work at a branch. Each item is a
`DailyWorkItem` from `@pharmaceylon/shared` (`kind`, `where: "web" | "counter"`, `category`,
`approval`, `blocked`, `overdue`, deep links, optional `counterExecution`). Sources enforce their
own permissions in the service; the route carries no extra `@RequirePermission`. **`x-branch-id` is
required** (missing header → **400** `x-branch-id header is required`) and selects the active
branch snapshot (`timezone`, `branchName`, `counterLive`).

Query: `filter` (`all` | `mine` | `team` | `approvals` | `overdue` | `counter` | `blocked`, default `all`),
optional `kind` (shared `DAILY_WORK_KINDS`), `category` (`purchasing` | `transfers` | `returns` |
`stocktakes` | `counter` | `inventory`), `q` (≤100 chars; reference and detail only), `page` (1–10000,
default 1), `pageSize` (1–100, default **6**). Module pending lists narrow the same projection — see
Sales lifecycle for refund and sales-recovery kinds. Sales-recovery kinds
(`sale_incident.review`, `payment_recovery.review`, `collected_money.review`) are included only
when the caller has **`tenant.management`** on that branch; `payment_recovery.review` is capped at
**500** held attempts per branch in the work SQL (same cap as `GET /sales/payment-recovery`).

**Filter facets and `counts`.** Facets are computed on the same snapshot as `items` before paging.
`counts.all` counts every row in scope; **`counts.blocked`** counts rows the caller cannot approve
because they raised the document and self-approval is off; **`counts.approvals`** counts rows where
`approval` is true **and** the row is **not** `blocked` (blocked approval rows stay in `all` and
`blocked`, not in `approvals`). Other keys: `mine`, `team`, `overdue`, `counter` (`where = counter`).
`filter=blocked` returns only blocked rows. `filter=team` returns unblocked rows in the viewer's team
queue (see **`team`** below).

**Item fields (W11 #145 assignment slice).** Each `DailyWorkItem` also includes:

| Field | Meaning |
| --- | --- |
| `requester` | `{ id, name }` of the source document's creator, when known; otherwise `null`. |
| `assignee` | `{ id, name, role }` when assigned; otherwise `null`. |
| `assignedBy` | `{ id, name }` of the manager/owner who last changed assignment; `null` when never assigned. |
| `assignedAt` | UTC ISO timestamp of the last assignment change; `null` when never assigned. |
| `assignmentVersion` | Optimistic concurrency version (0 until the first write creates state). |
| `priorityAuto` | Automatic priority from the source (`0` urgent, `1` high, `2` normal). |
| `priorityOverride` | `{ level, reason, setBy, setAt }` when a manager/owner set manual priority; else `null`. |
| `priority` | **Effective** sort priority: `priorityOverride.level` when set, else `priorityAuto`. |
| `canAssign` | `true` when the caller is an **owner or manager** on the item's branch **and** holds **`tenant.management`** there. |
| `team` | `true` for unblocked rows in the team queue (not `mine`, unassigned work whose `owner` label matches the viewer's roles, or assigned to someone else by the viewer). A custom role matches every label: its permissions at the branch already decide which rows it sees. |
| `mine` | Assigned to the caller **or** (unassigned and the legacy `mine` rule: draft the caller created with no reassignment, or stocktake counter assignment). |

`counts.team` follows the same snapshot rules as other facets. Assignment state lives in
`daily_work_item_state` keyed by `(tenant_id, branch_id, item_id)` where `item_id` is the queue id
(for example `po:<uuid>`). Rows are not deleted when the source document leaves the queue.

**Write routes (branch-scoped).** All require **`x-branch-id` equal to the item's branch** (overview
rows at another branch are read-only). Only **owners and managers** with **`tenant.management`** on
that branch may write. Staff cannot self-assign or pick up team work.

| HTTP | Route | Body | Success |
| --- | --- | --- | --- |
| `GET` | `/dashboard/work/:itemId/assignees` | — | `{ id, name, role, eligible, reason }[]` — no emails. `reason`: `requester_cannot_approve`, `missing_permission`, `account_disabled`, or `null`. On approval tasks the **requester is never eligible**. |
| `PUT` | `/dashboard/work/:itemId/assignment` | `{ assigneeId: uuid \| null, expectedVersion }` | Updated `DailyWorkItem`. |
| `PUT` | `/dashboard/work/:itemId/priority` | `{ level: 0 \| 1 \| 2 \| null, reason?, expectedVersion }` | Updated `DailyWorkItem`. `level: null` resets to automatic (reason omitted). Manual levels require a non-empty `reason` (trimmed, max **500** chars). The **current assignee** (including owners and managers assigned to the task) may not set or reset priority on their own task — another owner/manager must change it (**403** `assignee_cannot_set_own_priority`). A no-op unassign (`assigneeId: null` when already unassigned) or priority reset (`level: null` when no manual override exists), including when no state row exists yet, succeeds without creating state or audit rows. |
| `POST` | `/dashboard/work/:itemId/escalate` | `{ reason, expectedVersion }` | Updated `DailyWorkItem`. Anyone who can see the task at the active branch may escalate it, its assignee and requester included (no `tenant.management` needed). Sets a manual priority of `0` with the reason (trimmed, required, max **500**), audits `daily_work.escalated`, then notifies people with `tenant.management` at the branch (owners and managers) with the task's module link. **409** `already_escalated` when the task already has a manual priority of `0`; **409** `assignment_conflict` on a stale version; **404** for a task the caller can't see. Never approves, executes or changes the requester. |
| `PUT` | `/dashboard/work/:itemId/snooze` | `{ until }` (ISO) | Updated `DailyWorkItem` with `snoozedUntil`. Personal: hides the task from the caller's own `GET /dashboard/work` (rows, `total`, `counts`, `categories`, and the notices read from them) until `until`, at most **3 days** ahead (**400** otherwise). **422** `{ code: "cannot_snooze", reason: "blocked" \| "overdue" \| "recovery" }` for blocked, overdue or `UNSNOOZABLE_DAILY_WORK_KINDS` tasks. A snoozed task that turns blocked or overdue comes back at once. The response's `snoozed` is how many the caller has snoozed; `snoozed=only` lists just those. Module views that pass `kind` still list snoozed rows. Audited `daily_work.snoozed`. |
| `DELETE` | `/dashboard/work/:itemId/snooze` | — | Brings the task back to the caller's list now (`daily_work.unsnoozed`); a task that isn't snoozed is a no-op. |
| `GET` | `/dashboard/work/:itemId/history` | — | Latest audit entries for the item (`eventName`, `actorName`, `at` UTC ISO, `payload`). |
| `POST` | `/dashboard/work/todos` | `{ title, note?, dueAt?, assigneeId? }` | `{ id, itemId }`. Phone Work phase 4. Anyone at the branch may add a to-do for themselves (title max **120**, note max **200**, `dueAt` in the next **60 days**). `assigneeId` (someone else) needs an owner/manager with `tenant.management` (**403** `managers_only`) and an eligible person (**422** `not_eligible`); it is the ordinary assignment, so the person gets a "New task" alert. The row is `todo:<id>`, kind `todo.do`, category `todos`; managers see every open to-do, others the ones they added or were given. Audited `work_todo.created`. |
| `DELETE` | `/dashboard/work/todos/:id` | — | `{ id }`. Takes an open to-do off the list (whoever added it, or an owner/manager). **409** `already_done`. Audited `work_todo.cancelled`. |
| `POST` | `/dashboard/work/routines` | `{ title, note?, assigneeId?, weekdays?, monthDay? }` | `{ id, firstRun }` (business date). Owners/managers. A to-do that comes back: `weekdays` (ISO, 1 = Monday) or `monthDay` (1 to **28**), not both (**400**). Runs are not stored ahead: Work shows each active routine's latest scheduled day up to today (looking back at most 31 days, never before it was set up) as `routine:<id>:<YYYY-MM-DD>`, kind `routine.check`, due at the end of that day, until someone marks it done. Audited `work_routine.created`. |
| `DELETE` | `/dashboard/work/routines/:id` | — | `{ id }`. Owners/managers. Stops the routine; finished runs stay. Audited `work_routine.stopped`. |
| `POST` | `/dashboard/work/:itemId/done` | — | `{ itemId, done: true }`. Mark done for a `todo:` or `routine:` row the caller's own Work list shows (**404** otherwise, **400** for other kinds, **409** `already_done`). A run stores a finished `work_todo` row for its day. Listed in `GET /dashboard/work/done` (managers: the branch's; others: what they finished or added). Audited `work_todo.done` / `work_routine.run_done`; closes the to-do's "New task" alert. |
| `DELETE` | `/dashboard/work/:itemId/done` | — | `{ itemId, done: false }`. Undo (the phone's 5-second Undo): whoever marked it, or an owner/manager. Audited `work_todo.reopened` / `work_routine.run_reopened`. |

Errors: **403** when the caller cannot manage assignments on the branch, or when the caller is the
task assignee attempting a priority change; **404** when the item is
unknown or outside the tenant; **400** validation; **422** `{ code: "not_eligible", reason }` when
`assigneeId` is not allowed; **409** `{ code: "assignment_conflict", assignmentVersion, assignee,
priority, priorityOverride }` when `expectedVersion` does not match (nothing is overwritten).

Writes never mutate source documents, requesters, approval flags, or self-approval (`blocked` is
unchanged). Stocktake counter rows still use `stocktake_assignment` only.

**Audit** (`AuditService`, entity `daily_work_item`, `entityId` = state row id): `daily_work.assigned`,
`daily_work.unassigned`, `daily_work.priority_set`, `daily_work.priority_reset`. Payload includes
`from`, `to`, `reason`, `branchId`, `previousVersion`, and `itemId`. Actor and `at` are UTC; UI
renders Sri Lanka time.

**Sort (unchanged tie-breaks).** `ORDER BY blocked ASC, overdue DESC, priority` uses **effective**
`priority` (manual override only reorders within the same blocked/overdue group). Then
`(approval AND NOT blocked) DESC`, `mine DESC`, `due_at`, `created_at`, `id`.

**Cross-branch overview (W11 #145 phase 2, PR #290,
[merge commit `3afd1aad`](https://github.com/ShafeekSaleem/PharmaCeylon/commit/3afd1aad1216c799484f52bb8895057354b287fe)).**
`GET /dashboard/work?scope=branches` merges owner/manager-visible work across branches. Only
`scope=branches` is accepted; any other `scope` value → **400**. Optional `branchIds`:
comma-separated UUID v4 values, or the parameter repeated (`branchIds=a&branchIds=b`); a duplicate
id is accepted and counted once. At most
**`DAILY_WORK_SCOPE_BRANCH_IDS_MAX` (50)** from `@pharmaceylon/shared`; malformed UUIDs or more than
50 ids → **400**. Ids outside the tenant or branches the user has no role on are **ignored** (not an
error). Omitted `branchIds` means every branch the user may access. **`x-branch-id` is still
required** — it supplies the response's active-branch `timezone`, `branchName` and `counterLive`, not
the merge scope. Only **`isActive: true`** tenant branches are considered.

**Overview filters (W11 #145).** `modules` (`WorkCategory` values), `stages` (`blocked`,
`recovery`, `needs_preparation`, `pending_decision`, `ready`) and `urgencies` (`overdue`,
`due_today`, `urgent`, `later`) narrow the merged list on the server, each comma-separated or
repeated; a row matches when it is in any listed value of each sent param. Stage and urgency use
the shared `dailyWorkTaskStage` / `dailyWorkUrgency` rules the web shows, with "today" in the
row's own branch time zone. They narrow `items` and `total` only: `counts`, `categories` and
`branches[].counts` stay the view's, and a narrowed list is not `truncated`. Unknown values →
**400**; sending any of them without `scope=branches` → **400** (single-branch Daily work filters
the loaded rows in the browser).

| Eligibility | **403** when |
| --- | --- |
| Owner | Never for role alone; still needs **≥ 2 distinct** branches where the user holds **owner or manager** on at least one role row (overview-eligible). |
| Manager | Fewer than **2 distinct** branches with a **manager** assignment (duplicate manager rows on one branch do not count as two). |
| Any | Fewer than **two** distinct overview-eligible branches overall. |

Users whose roles are **only** pharmacist, cashier, inventory_clerk, or custom (no owner/manager row
on **≥ 2** overview-eligible branches) receive **403** — they use single-branch Daily work instead.

**Merge vs `notIncluded`.** Assignments are grouped **per branch**. If the user has **any** owner or
manager `UserBranchRole` on a branch, that branch is merged (per-branch snapshot, summary row, and
counts). Otherwise the branch appears **once** in `notIncluded[]`: `{ branchId, branchName, role,
reason }` with a stable role label (sorted built-in names, or `custom`; multiple low roles collapse
to one label, e.g. `cashier, pharmacist`). A branch never appears in both `branches[]` and
`notIncluded`. **`notIncluded` is not narrowed by `branchIds`** — it lists every low-role branch the
user can see in the tenant.

**Response (`scope=branches`).** Extends `DailyWorkResponse` with `scope: "branches"`,
`branches[]`, `notIncluded[]`, and top-level **`truncated`** (always present, `false` when nothing
was capped). Merged `items[]` carry **`branchId`** and **`branchName`**. **`total`** is the count of
merged rows **after** the active `filter` and **before** paging (`page` / `pageSize` slice the sorted
list). Top-level `counts` and `categories` sum successful branch snapshots. Each **`branches[]`** row:
`branchId`, `branchName`, `timezone`, `counterLive`, `counts`, `earliestDueAt`, `asOf`,
`status: "ok" | "error"`, and per-branch `truncated` (`false` when not capped).

**`truncated` vs load errors.** Each branch snapshot loads up to **`DEFAULT_DAILY_WORK_SNAPSHOT_CAP`
(10,000)** rows on the **unfiltered** branch snapshot (`filter=all`) **before** the overview applies
the request `filter`. Top-level and per-branch `truncated` become `true` when that cap leaves fewer
rows loaded than the scope's counts for the active filter, **or** whenever the cap was hit at all
(conservative: even if every row of the active filter happened to load). Then **`total` can be a
lower bound** vs `counts[filter]`. A branch with **`status: "error"`** (snapshot load failed) is logged server-side
(`tenantId`, `branchId`, error name and stack), **never returned** to clients, omitted from merged
`items` and merged totals, and is **not** truncation. Failed rows still appear in `branches[]` with
empty counts, **`earliestDueAt: null`**, and **`timezone: null`** when the branch row could not be
loaded.

**Sort.** Cross-branch `items` use the shared merge ordering (same tie-breaks as single-branch
`ORDER BY blocked ASC, overdue DESC, priority, (approval AND NOT blocked) DESC, mine DESC, due_at
ASC, created_at, id`), with **`priority` effective** as above: **non-blocked first, blocked last**,
then **overdue**, then manual/automatic priority, then approval rows the caller may act on, then
`mine`, `dueAt`, `createdAt`, `id`. Exact ties only: the merge compares timestamps in milliseconds
and ids with `localeCompare`, while SQL uses microseconds and the database collation, so two rows
with identical keys down to the millisecond may swap order between single-branch and overview.

**Sales recovery in the overview.** Each branch snapshot is the same `get()` read, so the
7-day rule applies per branch: accepted incident notes and unresolved collected money older than
`SALES_RECOVERY_DAILY_WORK_MAX_AGE_DAYS` (7) days after `recorded_at` / `collected_at` drop out of Daily work
(the Sales recovery queues still list them; see Sales lifecycle). Recovery kinds need
`tenant.management` at that branch, and payment recovery rows are capped at 500 per branch. The overview is **read-only** — assignment fields are visible but
writes require switching to the item's branch; it never approves, posts, or executes.

## Global search

- **`GET /api/v1/search?q=<term>&limit=5`** searches the active branch and tenant-scoped directories.
- Results are grouped by entity type and include deep-link metadata for products, invoices, customers, suppliers, purchase orders, transfers, and stocktakes.
- The API resolves the caller's effective branch permissions before querying each entity. A result from a domain the user cannot view is never fetched or returned.
- Exact identifiers/barcodes rank ahead of prefix and contains matches. `limit` applies per result group and is capped at 10.

## Notifications

All notification routes are authenticated and recipient-scoped. Branch-specific list/count calls honor `x-branch-id`; with no branch selected they cover the caller's own branches. Tenant-wide notices use a null branch and remain visible. Deactivated members get no new notices or email, and their rows (and rows at a branch they no longer work at) are retired.

| HTTP        | Route                                  | Purpose                                                                                                     |
| ----------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `GET`       | `/api/v1/notifications`                | List notices; `status` (`all`, `unread`, `action_required`, `snoozed`, `archived`), `category`, `q`, `skip`, `take`. Each item carries `actions` |
| `GET`       | `/api/v1/notifications/unread-count`   | Unread badge count from stored rows (no scan); snoozed notices are left out                                 |
| `PATCH`     | `/api/v1/notifications/:id/read`       | Mark one owned notice read                                                                                  |
| `PATCH`     | `/api/v1/notifications/:id/unread`     | Mark one owned notice unread                                                                                |
| `PATCH`     | `/api/v1/notifications/read-all`       | Mark visible branch/global notices read                                                                     |
| `PATCH`     | `/api/v1/notifications/:id/archive`    | Dismiss one owned notice                                                                                    |
| `PATCH`     | `/api/v1/notifications/:id/restore`    | Undo a dismiss                                                                                              |
| `PATCH`     | `/api/v1/notifications/:id/snooze`     | `{ preset: "1h" \| "tomorrow" \| "3d" }` or `{ until }` (at most 3 days); a task notice snoozes its Daily work task |
| `PATCH`     | `/api/v1/notifications/:id/unsnooze`   | Bring a snoozed notice (and its task) back now                                                              |
| `PATCH`     | `/api/v1/notifications/bulk`           | `{ ids (≤100), action: read \| unread \| archive \| restore \| snooze, preset?, until? }` → `{ done, failed }` |
| `GET`       | `/api/v1/notifications/:id/task`       | The Daily work task behind an owned task notice (used by "Assign to"); 404 when it has none                 |
| `GET/PATCH` | `/api/v1/notifications/preferences`    | The caller's category switches and channels: `desktopBannerEnabled`, `emailCategories` (null = role default), `emailDigestEnabled`, `emailDigestTime`, `emailDigestFrequency` (`daily` \| `weekly`) |

Operational alerts are durable, deduplicated projections. A background scan (`NotificationScanService`, every 2 minutes, `NOTIFICATION_SCAN_INTERVAL_MS`) rebuilds low-stock, expiry, Daily work and counter telemetry conditions for every active person at every branch they work at; opening the list also refreshes. Both run at most once per user and branch every 20 seconds, shared across API servers through `notification_refresh`. When a condition clears, the notice is resolved instead of remaining as stale work, including a dismissed one, which returns if the condition does.

`actions` lists what a notice offers: `{ type: "open", label, href }`, for refund, purchase order, transfer and write-off decisions (owner decision D1, N1 #391) also `{ type: "approve" | "reject", kind, entityId, branchId }`, and for task notices the caller may reassign `{ type: "assign", itemId, branchId }`. Approving a purchase order accepts an optional `expectedUpdatedAt` and answers 409 when the order changed since it was read. Clients carry these out by calling the module's own approve / reject route with its usual confirm step; no notification route decides anything.

Low stock counts available stock of ranged products against their reorder level (or the branch threshold); it is critical only when a product is out of stock and sold in the last 30 days, and the message names up to three products.

Email: a critical notice is emailed once it has stayed critical for `NOTIFICATION_EMAIL_GRACE_MS` (default 10 minutes); a reopened or newly critical alert is emailed again; failed sends retry up to 3 times. Summaries are daily (20:00 or 07:00) or weekly (Monday). Production refuses to start without `EMAIL_DELIVERY_MODE=resend`, `RESEND_API_KEY`, `EMAIL_FROM` and a public `PUBLIC_WEB_URL`, unless `EMAIL_REQUIRED=false`.

Retention: read or dismissed notices are deleted after 90 days and resolved ones after 30 (hourly sweep); a dismissed alert whose condition is still live is kept; unread information-only notices go after 180 days.

Apply migration `20260829183000_add_notifications` before enabling these endpoints.

## Catalog work queue

Every catalog decision waiting on a person, in one durable list. Replaced the two screens whose
lists were recomputed on each request, which meant a dismissal could not be recorded.

| Route                                                               | Permission        | Notes                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /catalog-tasks`                                                | `products.view`   | Filters as comma-separated query params: `status`, `type`, plus `view` (`compliance`, `ambiguous`, `no_suggestion`, `safe`), `q`, `importId`, `source`, `createdFrom`, `createdTo`, `skip`, `take`. Unknown enum members are dropped rather than rejected, so a stale bookmark degrades to a broader list instead of a 400. Defaults to open work (`OPEN`, `NEEDS_REVIEW`). |
| `GET /catalog-tasks/summary`                                        | `products.view`   | Headline counts for the Manage-catalog badge and the Products issue banner.                                                                                                                                                                                                                                                                                                 |
| `POST /catalog-tasks/refresh`                                       | `products.manage` | Regenerates. Idempotent; never overwrites a `RESOLVED`, `DISMISSED`, or user-set `NOT_APPLICABLE` row. Optional `importId` scopes the pass to one import's products.                                                                                                                                                                                                        |
| `POST /catalog-tasks/apply-safe`                                    | `products.manage` | Takes the same filter body as the list, so the number applied is exactly the number the button offered. Excludes anything compliance-sensitive or ambiguous regardless of evidence.                                                                                                                                                                                         |
| `POST /catalog-tasks/:id/apply`                                     | `products.manage` | Optional `categoryId` / `referenceProductId` override the suggestion. NMRA tasks apply through the same link service as the product page.                                                                                                                                                                                                                                   |
| `POST /catalog-tasks/:id/dismiss` \| `/not-applicable` \| `/reopen` | `products.manage` | Terminal states survive `refresh`; `reopen` is the manual override for a wrong exclusion.                                                                                                                                                                                                                                                                                   |

## Reference catalog and range

| Route                                  | Permission        | Notes                                                                                                                                                                                                               |
| -------------------------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /products/reference/preview-add` | `products.view`   | Dry run. Reports duplicate barcode/registration collisions and compliance differences per row.                                                                                                                      |
| `POST /products/reference/add`         | `products.manage` | Promotes NMRA reference rows into the range. Anything the preview flagged is **held back** unless `acknowledgeWarnings: true` — a client that forgets to show the review cannot silently create duplicate products. |
| `POST /products/range/exit`            | `products.manage` | "Stop selling". Per product the policy returns unrange (register-derived, no history), deactivate (locally created, or has history), or blocked (still holding stock), with a reason for each.                      |

`GET /products` additionally accepts `importId`, which scopes the list to one import run — this
is what the import completion screen's "View imported products" links to.

## Branch hours (W7 / D-W6)

Structured hours replace the free-text `Branch.openingHours`. The document is `BranchHours` in
`packages/shared/src/branch-hours.ts`, checked by `validateBranchHours` on both sides; P3 reads it
(and the active extensions) when it resolves a grant's `operatingWindows` /
`mandatoryOperatingWindows`. Every change applies to counters after their next sync.

| Route                                                         | Permission              | Notes |
| ------------------------------------------------------------- | ----------------------- | ----- |
| `GET /tenant/branches/:branchId/hours`                        | `tenant.branches_view`  | `BranchHoursView`: the document (or `null` if none yet), `origin`, `version`, the old free text as `legacyText`, and extensions that haven't ended or been revoked. |
| `PUT /tenant/branches/:branchId/hours`                        | `tenant.branches_manage` | Replaces the document. Needs `expectedVersion` (stale → 409 `HOURS_VERSION_CONFLICT`). Saving an empty mandatory list over anything else needs `confirmNoSelling: true` (else 400 `NO_SELLING_CONFIRMATION_REQUIRED`). |
| `GET /tenant/branches/:branchId/hours/holiday-suggestions`    | `tenant.branches_view`  | The rest of this year's and next year's verified public and poya holidays, to offer as dated exceptions. `years` says, per year, which gazette the list came from, or `source: null` when there is no verified list for that year yet (nothing is suggested for it). The 2026/2027 files are unregistered drafts pending comparison with their gazettes. Never applied by the server. Lists live in `apps/api/src/tenant/holidays` (see its README). |
| `POST /tenant/branches/:branchId/hours/extensions`            | `tenant.branches_manage` | Online business extension: `startsAt`, `endsAt` (at most 24 hours, not in the past, no overlap) and `reason`. The caller is the approver. |
| `POST /tenant/branches/:branchId/hours/extensions/:id/revoke` | `tenant.branches_manage` | Needs a `reason`. The row is kept; content is immutable and a revocation is recorded once (database trigger). |

- **Times** are branch-local `HH:MM`. A closing time earlier than the opening time runs past
  midnight; `24:00` is midnight at the end of the day. A range belongs to the day it opens on.
- **Mandatory** follows D8: `null` = no mandatory restriction, `[]` = no selling, otherwise
  selling only inside the listed weekly windows. It is `null` unless the owner sets it.
- **Who**: like `PATCH /tenant/branches/:branchId` — an owner on any branch, or the manager of
  this branch. Changing mandatory limits is owner-only (403 `MANDATORY_HOURS_OWNER_ONLY`).
- **Version**: `operatingHoursVersion` bumps on every change to the document or to extensions.
- **Migration** `20261027000000_structured_branch_hours` keeps `opening_hours` as it was and reads
  it into a document only when the text is unambiguous (`origin: "legacy_text"` until a person
  saves). It never writes a mandatory restriction, and the database refuses one with that origin.
- `openingHours` is no longer accepted by `POST /tenant/branches` or `PATCH /tenant/branches/:branchId`.

### Role back-office web access (W3)

Role list/create responses include `backOfficeAccess: boolean`. `POST /admin/roles` accepts
an optional boolean (new custom-role default false). `PATCH /admin/roles/:id/permissions`
accepts optional `backOfficeAccess` alongside `permissionKeys`; both save in the same database
transaction. Omission preserves the setting. The locked owner role rejects edits.
`GET /tenant/my-permissions` includes effective `backOfficeAccess`, resolved for only the
selected branch's role IDs and tenant, or all the caller's mappings without a branch header.
This field only scopes web presentation: operation permission keys and API checks remain intact.
The route is a `@CounterRoute()` so PIN-opened counter sessions can read stock permission hints
(`inventory.quarantine`, `inventory.release_quarantine`, `inventory.write_off`, …) at the active
branch.
Apply migration `20261028000000_role_back_office_access` before deploying API/web together.

## Counter alert settings (W7)

`GET /tenant/settings/counter-alerts` and `PUT` on the same path require `tenant.management`.
The tenant-wide version-1 document has one rule per counter alert type (`counter_offline`,
`permission_expiring`, `snapshot_stale`, `sync_failed`, `discrepancy_opened`, `incident_note`,
`device_lost`, `fallback_changed`): `{ type, enabled, recipientRoleKeys }`. Recipients are role
keys (built-in names or this tenant's custom role slugs); a switched-on alert needs at least one.
`counter_offline` and `permission_expiring` also carry `thresholdMinutes` (#365): how long a
signed-in counter may go without checking in (default 10, 2-240), and how long before an offline
permission ends to warn (default 120, 15-720). The counter alert scan reads them; a rule saved
before they existed reads with the default, and no other type may carry one.
Null stored means every type on for owners and managers. Reads fill types added since a policy
was saved with their defaults and drop removed ones; saves are strict. A deleted custom role is
dropped from recipients on read rather than blocking its deletion, and GET lists in
`unreachableTypes` any switched-on alert left with no recipient, which a save then refuses until
someone is chosen or it is switched off. PUT takes `{ expectedVersion, policy }`; stale versions
return 409, a role deleted since loading 400 (naming it); the update and its audit
(`tenant_settings.counter_alerts_updated`) commit together. The open `GET /tenant/settings` no
longer returns these columns. Settings only: W9 #71 generates and delivers the alerts, to holders
of a recipient role at the alert's branch.

## Pharmacy brand (UI1 #205)

`GET /tenant/appearance` — any signed-in user, no permission key, and a counter route (a
PIN-opened counter login reads it for its accent, theme default and lock, and receipt header). Returns the tenant's brand:
`accent` (`#rrggbb`), `sidebarStyle` (`light|tinted|dark`), `chartPalette` (`accent|distinct`),
`statusSet` (`standard|colour-blind`), `counterTheme` (`system|light|dark`),
`counterThemeLocked`, `version` and `updatedAt`. Before anyone saves it returns the defaults with
`version: 0` and `updatedAt: null`.

`PUT /tenant/appearance` `{ expectedVersion, appearance }` — guarded by `tenant.management`, then
refused with 403 unless the caller is an owner. `appearance` is the full settings object. 400 when
it is invalid, including an accent below 4.5:1 on the light surfaces (the message is the same
sentence the web form shows, from `@pharmaceylon/shared` `accentProblem`). 409 when
`expectedVersion` is not the stored version. Audited as `tenant.appearance_updated`.

## Versioning

Pilot uses **`/api/v1`**. Breaking changes should move to `/api/v2` or be gated by explicit API version headers if you outgrow this model.

## Branch counter policy (W7)

`GET /tenant/branches/:branchId/counter-policy` and `PUT` on the same path require
`tenant.management` on the target branch. PUT accepts `{ expectedVersion, policy }`; version
conflicts return 409. The version-2 document configures online payment methods (cash is always
accepted), branch offline enablement, approved external-card provider/merchant identifiers and
per-register receipt/invoice prefixes; offline defaults to disabled. Stored version-1 documents
are read as version 2. GET also lists the branch's registers. Fixed offline rules cannot be
edited. Saving is not offline activation or grant renewal.

`GET /tenant/branches/:branchId/counter-settings` (`tenant.management` at the branch) is the
read-only grant settings source: every value settings contribute to an offline grant, with the
counter-policy and operating-hours versions P3 re-issues on. See [W7_COUNTER_POLICY.md](W7_COUNTER_POLICY.md)
for validation, atomic audit, live authority, examples and downstream integration boundaries.

## Offline authority issuance (P3)

A signed-in counter requests a command with
`POST /api/v1/terminals/offline-authority/challenge` and
`{ workSessionId, requestId }`. The counter signs the returned command and submits
`{ envelope, attendanceProofId }` to `POST /api/v1/terminals/offline-authority`.
The response contains the signed `grant` and `snapshot`. The API commits both
before returning them. After a lost response, request a fresh challenge and
attendance proof using the same `requestId` to recover the original pair.

- Only the branch's current offline counter (the D13 nomination) may ask: the challenge itself
  is refused with 403 `IDENTITY_MISMATCH` for any other enrollment, before an attendance proof is
  spent or anything is stored. The desktop then waits 15 minutes before asking again.
- The grant needs the branch's selling hours: unset hours or an unusable timezone are 403
  `BRANCH_HOURS_NOT_CONFIGURED`; stored hours that fail validation are `TEMPORARILY_UNAVAILABLE`.
  Offline selling off, or nobody prepared on the counter with `sales.pos_use`, is `GRANT_INVALID`.
- Snapshots and issued pairs are immutable evidence (a trigger refuses update and delete), tied
  to the enrollment they were issued to.

Issuance requires `OFFLINE_AUTHORITY_KEY_ID` and an Ed25519 PKCS#8 PEM in
`OFFLINE_AUTHORITY_PRIVATE_KEY` (a `\n`-escaped single line is accepted; see
`apps/api/.env.example`). The desktop verifies responses against an independently provisioned
server public key (`POS_OFFLINE_AUTHORITY_KEY_ID`, `POS_OFFLINE_AUTHORITY_PUBLIC_KEY`).

**Renewal.** The same request, with a new `requestId`, renews: every issuance is a new
immutable version (the grant's `grantVersion` equals the snapshot's `snapshotVersion`, counting
from 1 per enrollment), its grant expires 24 hours after this issuance, and earlier versions are
kept. A `requestId` that was already issued always replays its own version, however many
versions followed.

- **Journal baseline (the rebase, P5 #51).** The snapshot's `includedThroughSequence` /
  `includedThroughHash` are the enrollment's accepted offline journal head: the highest
  `terminal_command_receipt` with an `offline_sequence`, and its digest. They are read in the
  issuance's own repeatable-read view together with the stock the snapshot signs, so every posted
  offline sale through the head is already out of the balances. While nothing is accepted, the
  baseline is 0 / `null`. Batches with an open `batch_sale_block` at the branch (whichever
  counter's journal opened the case) are `stockReviewRequired`, which covers the sales still
  pending reconciliation. Online receipts (no `offline_sequence`) are not journal. A new request
  is 403 `RECONCILIATION_REQUIRED` only while the journal is stuck past its head on an entry that
  was rejected or conflicts with the accepted chain (an `offline_journal_review` row): nothing
  after it can be accepted until it is reviewed. This is refused at the challenge already,
  unless the `requestId` is a replay. Held entries (a gap, a sign-in not uploaded yet) don't
  refuse.
- **Replaced counters.** Only the current nomination is issued to, replays included. Issuance holds
  the nomination, enrollment and terminal rows (`FOR SHARE`) until it commits, so moving the
  nomination, revoking the enrollment or retiring the terminal either waits for it or makes it
  retry, and the retry is refused with `IDENTITY_MISMATCH`.
- **Concurrency.** Concurrent renewals with different `requestId`s get consecutive versions;
  identical ones get one issuance. A conflict that persists after retries is
  `TEMPORARILY_UNAVAILABLE`.

**Desktop cadence.** The nominated counter renews whenever its installed snapshot is 5 minutes
old, checking once a minute while someone is signed in and the counter is unlocked, so a healthy
counter's saved stock is under 6 minutes old against the 15-minute outage-entry limit. It also
renews whenever an outage is draining or the installed snapshot doesn't include the whole local
journal, but never while journal entries recorded here wait for the server: a pair issued then
could not include them. Each
renewal is a fresh signed command and attendance proof. A transient failure (network, 5xx,
`TEMPORARILY_UNAVAILABLE`) is retried after 1, 2, 4, then every 5 minutes; a refusal that needs a
person (`GRANT_INVALID`, `BRANCH_HOURS_NOT_CONFIGURED`, `RECONCILIATION_REQUIRED`, or a pair
that will not install) backs off from 1 to 30 minutes. A request ID is kept until its response
arrives, then discarded.

**Desktop install.** The verified pair replaces the installed one in a single SQLite
transaction, only if it is newer and its watermark is exactly this computer's journal head
(`journalCoverage` in `pos-desktop/src/main/terminal/offline-journal.ts`). A pair whose watermark
is behind the local head is refused `local_usage` (upload first). One whose watermark names
entries this computer doesn't have is refused `journal_mismatch` and never installed. Installing
resets the consumption counted against the replaced snapshot, which the new one already
includes. During a reconnect drain it is the drain's last step, as described below. A pair that
fails verification, is older than the installed one, or claims a newer version with older
evidence is never installed. Only the current pair is kept on the counter; the server keeps
every version.

## Held offline evidence verification (P3)

`HeldEvidenceVerifier` (`apps/api/src/terminals/held-evidence-verifier.service.ts`) verifies held
offline evidence against the grants this server issued. P5 sync calls it on its own transaction,
after verifying the device journal it takes the evidence from; there is no HTTP route. The caller
must be live at the branch. Verification takes the same record lock as intake, and the grant is
looked up only among `offline_authority_issuance` rows of the record's own tenant, branch and
enrollment, so another counter's grant is as unknown as a made-up one.

- `verifyHoursAcknowledgement(tx, user, branchId, { enrollmentId, recordId, managerSignIn, outage })`
  for a held D8 acknowledgement. `managerSignIn` is the `OfflineStaffSignIn` the acknowledgement
  cites; `outage` is `{ offlineSessionId, offlineStartedAt }` from the journal command that relies
  on it. Both are parsed with exact keys. The record moves to `accepted`, or to `rejected` with the
  reason in `heldReason`.
- `verifySupportRecord(tx, user, branchId, { enrollmentId, recordId, staffSignIn })` for a held sale
  incident or card-attempt event. It moves to `rejected` when the check below fails. When the check
  passes it stays `held` under its existing reason (`sale_unverified`, `payment_unverified`): the
  sale and the card-machine result are P5's to verify. Support records still post no stock, cash or
  refund effect.

The result is `{ recordId, status, reason, decided }`, where `decided` is true only on the call that
moved the record. A record that is already decided is returned as stored, and the P1 trigger lets
the outcome move only once. A record held as `enrollment_revoked` or `attempt_mismatch` is not P3's
to settle, so it is returned unchanged.

The first check that fails names the reason. The order is fixed, so the same evidence always gets
the same reason: grant, then the sign-in (identity, staff, credential, times), then capability,
outage, window and mandatory limit for an acknowledgement, or work session and named staff for a
support record.

| Reason | Acknowledgement | Support record |
| --- | --- | --- |
| `grant_not_issued` | No grant with `grantId` was issued to this enrollment | Same, for the sign-in's `grantId` |
| `grant_binding_mismatch` | Grant version, nomination version or device identity differ | Device identity differs |
| `sign_in_mismatch` | The sign-in is not `managerSignInId`, or is for another grant, device, register or till | Same, for `staffSignInId` |
| `staff_not_prepared` | The signed-in person is not in the grant's `authorizedStaff` | Same, and for the incident recorder or the card-decline verifier |
| `credential_version_mismatch` | Another `staffAuthorizationId`, `credentialVersion` or method than the grant authorized | Same |
| `outside_grant_window` | Sign-in or record outside `[notBefore, expiresAt)`, sign-in after the record, or the window ends after `expiresAt` | Sign-in or record outside the grant, or sign-in after the record |
| `manager_lacks_capability` | The grant did not give the manager `acknowledge_business_hours` | — |
| `work_session_mismatch` | — | The record's work session is not the sign-in's |
| `outage_mismatch` | Another `offlineSessionId`, or the outage began outside the grant or after the record | — |
| `mandatory_window_overridden` | The window is not wholly inside the grant's `mandatoryOperatingWindows` (when not `null`) | — |

The acknowledgement window may extend routine
`operatingWindows`, which is what it is for. It may never reach past a mandatory limit or the
grant's expiry.

## Offline journal sync (P5 #51)

`POST /api/v1/terminals/offline-journal/sync` (counter route, `terminal.execute`, `x-branch-id`)
takes the shared `SyncRequest` and returns a server-signed `Signed<SyncResponse>` (Ed25519,
purpose `sync_response`, the same `OFFLINE_AUTHORITY_KEY_ID` / `OFFLINE_AUTHORITY_PRIVATE_KEY`
as issuance; without them the route is 403 `TEMPORARILY_UNAVAILABLE`). This slice is the
server-side intake; the desktop producer is P4 #50.

**Authentication.** The uploader is a signed-in user live at the branch with `terminal.execute`;
a PIN-opened counter login must belong to this enrollment (else `IDENTITY_MISMATCH`). The
request's identity must be the caller's tenant and branch and every sign-in and command must
name the same identity. Every `staffSignIns` and `commands` envelope is checked against the
enrollment's pinned key, never a supplied one, before anything is stored: a bad signature refuses
the whole request (`INVALID_SIGNATURE`) and keeps nothing. Malformed or unknown fields anywhere
are 400 `INVALID_COMMAND` before any signature or policy check. At most 25 sign-ins, 25 commands
and 25 support records per request (and the API's 100 kB body limit): send more in pages, each
continuing from the previous response's watermark.

**Revoked or retired counters** may still upload, so old signed evidence is recoverable: exact
replays return their original receipts, and any new command is `held` with `TERMINAL_REVOKED`
and kept for review. Nothing new is written for them.

**Order.** Support records (through the existing `OfflineSupportRecords.record`), then sign-ins
(kept once per tenant + enrollment + `staffSignInId` in `offline_staff_sign_in`; other content
under a used ID is kept as a conflict), then commands **sorted by sequence**, each in its own
transaction under the enrollment's journal lock:

1. **Receipt first.** The tenant + enrollment + command ID, then + sequence, receipt
   (`terminal_command_receipt` with `offline_sequence`). Same identity, ID, digest and sequence
   (`classifyCommandReplay`) is `duplicate` with the original receipt — before any grant, expiry
   or revocation rule, so it works after the grant expired. Anything else under that ID or
   sequence is `rejected` `REPLAY_CONFLICT`. A receipt written by a manager's settlement of a
   rejected entry answers `reviewed` instead
   ([Refused offline journal entries](#refused-offline-journal-entries-p5-51-slice-4)).
2. **A rejection stands.** Content this server already rejected (the same digest, outcome
   `rejected` in `offline_journal_review`) is answered `rejected` with the stored code, never
   judged again (a clock that has caught up or a shift opened since cannot change the answer),
   until a manager settles it.
3. **Next in line.** The sequence must be the accepted head + 1 (else `held` `SEQUENCE_GAP`) and
   `previousCommandHash` must be the head's digest (`null` at sequence 1; else `rejected`
   `REPLAY_CONFLICT`). The digest is SHA-256 of the domain-separated `command` signing text.
4. **Historical validation**, never against today's catalog or clock: the grant this server
   issued to this enrollment (`offline_authority_issuance`; else `GRANT_INVALID`) and, for a sale,
   the signed snapshot it cites (`offline_stock_snapshot`; else `SNAPSHOT_INVALID`); the cited
   signed sign-in (missing: `held` `SESSION_INVALID`, so uploading it later repairs the entry);
   a cited D8 acknowledgement and its manager's sign-in (missing: `held`
   `BUSINESS_HOURS_ACK_REQUIRED`); the command's own `occurredAt` as the trusted time (no more
   than 5 minutes ahead of the server and not before the latest entry accepted on its own — a
   settled entry's time may be why it was refused, so it is not evidence of the clock — else
   `CLOCK_UNTRUSTED`); usage recomputed from the accepted sales on the same snapshot. Sales go
   through `offlineSalePolicyError`, shifts through `offlineShiftTransition`, with state
   `offline`; their codes are returned as `rejected`. Late arrival alone is never a refusal.
5. **Commit**, in that one transaction: the effect, its audit and the receipt.

Processing **stops at the first `held` or `rejected` command**; later commands get no
acknowledgement and stay queued on the counter. Every refused upload (held, rejected or conflict)
is retained, never deleted, in `offline_journal_review` (one row per distinct signed content,
`attempts` counts repeats). If the same content is refused again more severely (for example held
for its sign-in, then rejected once judged), the row's `outcome` escalates
(held < rejected < conflict) and keeps that refusal's code. It never softens. `committedThroughSequence` / `committedThroughHash` are the accepted
head; sequences are accepted only contiguously from 1, so it is always the highest contiguous
point and never jumps a gap or a refused entry.

**Sales (approved D1).** The sale is created at the snapshot's prices and tax (D6), sold at
`occurredAt` by the signed-in staff member, on the replayed shift (`shiftId` = the D7b work
session), with `offlineCommandId` set and `workSessionId` naming the offline sign-in. Cash is
stored as tendered with the change beside it (as online); an external card payment is `card`
with the provider reference. Under the batch locks, if every batch has the units available
(on hand − quarantined − reserved) and none is held by an open case, the whole stock effect is
posted through `StockService.issue` (no bypass), dated `occurredAt`. Otherwise **nothing** is
posted: the sale and payments stand with `stockPosting: pending_reconciliation`, and one
`offline_stock_discrepancy` case is opened with a line per batch (`soldQuantity`,
`availableQuantityAtSync`, `shortfallQuantity`, and why: `shortfall`, `counted_after_sale`,
`batch_under_review` or `sale_pending`) and a `batch_sale_block` on each of the sale's batches.
A batch counted after the sale was made (a posted stocktake line, or another case's count) is
never posted into (`counted_after_sale`): that count already took the sale's units off. The ack carries
`stockPosting` and `reconciliationCaseId`; a retry returns the same, case included. The shared
`OfflineStockDiscrepancy` is one line of a case (case ID + batch).

**Loyalty (C1 #397 phase 5b).** An `ordinary_sale` may carry `loyaltyMobile`, the member's
mobile number the cashier typed (`OFFLINE_LOYALTY_MOBILE_PATTERN`: digits with an optional
leading `+`, 9 to 15 digits; any other value, or the key on another kind, is 400
`INVALID_COMMAND`). When the loyalty programme is on and exactly one active member's
`customer.phone` matches it (compared on its significant digits, so `0771234521`,
`077 123 4521` and `+94771234521` are the same number), the sale's `customerId` is that customer
and the member earns through `LoyaltyEarningService.earnForSale` in the same transaction, as an
online sale would, whether the stock posted or waits on a case. No match, several matches, a
member who left or the programme off: the sale posts as a walk-in sale and earns nothing. It
never creates a customer or a member. The `sale.offline_committed` audit records
`loyaltyMobileGiven` and `loyaltyCustomerId`, never the number. A manager's recorded settlement
of a refused entry ([slice 4](#refused-offline-journal-entries-p5-51-slice-4)) does the same.

While a block is open: central checkout refuses that batch by name with 409
`BATCH_STOCK_REVIEW` and FEFO skips it (other batches, including the same product's, keep
selling); offline snapshots mark it `stockReviewRequired`; a later offline sale from it is
pending too (`batch_under_review`). A pending sale cannot be voided or refunded (409
`STOCK_POSTING_PENDING`): that would put back stock it never took. This holds on every door that
restores a sale's units: the till refund, a void, and a refund request at both `prepare` and
`execute` (the browser route and the signed counter command share the same plan). Once a case
settles the sale, whether by posting it or by linking a count or write-off that already took its
units off, a refund restores only the units returned, up to what was sold. Cases are resolved, and their
blocks released, as in [Offline stock case resolution](#offline-stock-case-resolution-p5-51).

**Shifts (D7b).** `shift_open` creates the `till_shift` with the counter's work session ID, the
opening count (total only), the previous closed shift it names, `openCommandId` and the sign-in.
`shift_close` closes it with the counted cash, the server's expected cash from the replayed sales
(`expectedCashMinor`, so the variance is against the server's figure) and the counter's figure
beside it (`counterExpectedCashMinor`); an assisted close records the manager's sign-in, name and
reason. Each is replayed once: a resend is a `duplicate`, and a second close of a closed shift is
`rejected` `SESSION_INVALID`, never a reopen.

**Sync status for managers.** `GET /api/v1/terminals/offline-journal/sync-status`
(`tenant.management`, live at the branch; `x-branch-id`; not a counter route) returns
`CounterJournalSyncStatus`: the branch's `timezone` (times on the Counters page read in it) and
`enrollments`, read in one statement from the server's own tables and scoped by tenant and
branch: each counter's current enrollment, plus any earlier one (revoked key, retired computer)
whose journal stopped short or has stock cases open. Per enrollment: `head` (the highest accepted
`offline_sequence` and its receipt's `recordedAt`), `lastReceivedAt` (the latest accepted entry,
retained refusal or staff sign-in: the last upload that brought something new; an upload with
nothing new leaves no trace), `stoppedAt` (the lowest sequence past the head with a retained
refusal, most severe copy first: sequence, `held` / `rejected` / `conflict`, error code, first
received) and `openStockCases`. Intake stops at the first refusal, so there is at most one
stopping point and the server can't say how many entries follow it; a `rejected` or `conflict`
stop is the issuance's `RECONCILIATION_REQUIRED` rule. Refusals at or below the head are history.
The server sees only what a counter has sent; a counter offline now may hold more. Daily work
lists a current counter stopped on a `rejected` entry as `offline_journal.review` ("Review
refused offline entry", for `tenant.management`); conflicts and revoked or retired counters are
left to D11 journal recovery.

**Support acknowledgements.** `accepted` / `duplicate` for an accepted record; otherwise the
record is stored but still `held`, acknowledged `held` with `RECONCILIATION_REQUIRED` (its held
reason in the message), or `REPLAY_CONFLICT` for changed content under a used record ID. Gating
dependent commands on support-record verification is a later P5 slice.

**Desktop upload and reconnect drain (approved D12).** The nominated counter uploads its journal
(`pos-desktop/src/main/terminal/offline-journal-sync.ts`) every 15 seconds while someone is
signed in. It sends the entries the server hasn't accepted, in sequence order, 50 per request,
with every staff sign-in they cite. With nothing waiting, it sends an empty upload every
5 minutes, so the server confirms the whole journal.

- **Trust.** A reply is applied only if it verifies against the offline authority key (purpose
  `sync_response`) and names this identity. Its acknowledgements must match what was sent: one
  each, in order, with the exact hash, sequence and kind, nothing after a refusal and nothing
  committed past the watermark. Otherwise nothing in it is applied.
- **Outcomes.** `committed` / `duplicate` / `reviewed` entries are marked accepted, with the
  acknowledgement kept. `held` ones are resent after a minute. A `rejected` one is sent alone,
  at most once a minute, to learn whether a manager has settled it; nothing after it is sent
  until then. A lost reply is recovered by resending the same entries.
- **Watermark.** It is recorded only if it names this computer's own chain. One naming entries
  this computer doesn't have (`JOURNAL_MISMATCH`, e.g. a restored backup) is never adopted, and
  no new outage may start until it is recovered. Only a verified reply sets or clears it: a
  dropped connection or a reply that fails its checks leaves it in place.
- **Pause.** After an outage, new checkouts on that counter are refused `SYNC_PAUSED` until the
  drain finishes. Confirming an unconfirmed sale still works.
- **Finishing the drain.** The drain finishes, by `mayResumeOnlineCheckout`, when the journal is
  accepted through its last entry, nothing sent is `submitted` / `uncertain`, and a fresh pair
  rebased over the journal installs. That install ends the outage in the same transaction. If the
  server refuses the counter offline authority (no longer nominated, or `GRANT_INVALID`), the
  drain ends without a pair once the rest holds: online checkout checks stock centrally.

**Not yet (later P5 slices).**

- Support-record gating of dependent commands.
- Making and restoring backups (D11 recovers whatever a restore brings back).
- The retention policy for journal evidence (nothing is deleted today).

## Offline journal recovery (P5 #51, D11)

Approved D11 with the decisions of 2026-11-10: a counter whose journal is not the server's
recovers it, supervised, and the offline counter's journal is signed off before another counter
takes over. Approving and signing off need `tenant.management` and revised D13 authority (an
owner, or a manager with the owner's live delegation for the branch); otherwise 403
`OFFLINE_ASSIGNMENT_NOT_DELEGATED`. Every refusal below is a 409 with that `code`.

**Restored counter** (counter routes, `terminal.execute`, the counter's own enrollment only):

- `POST /api/v1/terminals/offline-journal/recovery/chain` `{ identity, afterSequence, limit ≤ 100 }`
  → `{ head, entries, staffSignIns }`: accepted entries after `afterSequence`, oldest first, as the
  counter signed them, and the sign-ins they cite. The counter verifies every entry with its own
  key and the chain before trusting `head`.
- `POST …/recovery/report` `{ report, unmatched ≤ 25, staffSignIns }` → `CounterJournalRecovery`.
  `report` is a device-signed `offline_journal_recovery_report` naming the server head, the
  common prefix and the local head; `unmatched` is the next page of local entries after the common
  prefix, continuing from the last one received. Resending the same `reportId` (and pages already
  received) is idempotent; a different report under the same ID is `JOURNAL_RECOVERY_INVALID`. A
  new report supersedes any open one. Refusals: `JOURNAL_RECOVERY_STALE` (the head is not the
  server's now), `JOURNAL_RECOVERY_INVALID` (the common prefix is not the server's, a page that
  doesn't continue, goes past the local head or names an accepted entry), `JOURNAL_RECOVERY_NOT_NEEDED`
  (the common prefix is the server head: the counter is only behind and uploads instead).
- `POST …/recovery/status` `{ identity, localHead }` → the counter's latest restore, or `null`.
  An open one whose server head moved, or that was reported from another local head than
  `localHead` (the counter was restored again, or its journal moved), is superseded first. The
  counter keeps asking while it holds an open recovery, even after its mismatch clears; `closed`
  and `superseded` mean it is over.
- `POST …/recovery/:id/complete` `{ completion }`: a device-signed
  `offline_journal_recovery_completion` stating exactly the approved positions (`journalHead` = the
  server head, `setAsideThrough` = the report's local head, `offlineAuthorityRemoved: true`). The
  same completion again returns the recovery; another is `JOURNAL_RECOVERY_INVALID`. Not approved:
  `JOURNAL_RECOVERY_NOT_APPROVED`. Head moved: the recovery is superseded, then `JOURNAL_RECOVERY_STALE`.

While a restore is `awaiting_approval` or `approved` and names the current accepted head, offline
authority issuance and its challenge refuse 403 `RECONCILIATION_REQUIRED`; one whose head the
journal has moved past is superseded there instead. Once an approved restore has finished
(`recovered`, or `closed` after approval), they refuse 403 `RESTORED_COUNTER_WAIT` with
`availableAt` (epoch ms) until every grant issued before it finished has expired, because the
computer the copy was made from may still hold one; online selling is not held. Unmatched entries
are kept as evidence and never posted.

**Back office** (`x-branch-id`):

- `GET /api/v1/offline-journal-recoveries` → the branch's `timezone` (the web shows these times in
  it), open restores, the newest 20 others, and `offlineCounter` (the nominated counter's cutoff, accepted head, retained refusals,
  `signOffAvailableAt`, current sign-off and `journalCleared`). `GET …/:id` → one recovery with
  its unmatched entries received so far (who, when, total, lines; the report names
  `localHead.sequence − commonPrefix.sequence`), `closure`, `offlineResumesAt` (when offline
  authority can be issued again after this restore, or `null`) and `stale`.
- `POST …/:id/approve` `{ reason, expectedServerHeadSequence, expectedUnmatched }`: approves
  exactly what was shown, `expectedUnmatched` being every record the report names. Checked in
  order: `JOURNAL_RECOVERY_NOT_APPROVED` if it is not awaiting approval; `JOURNAL_RECOVERY_STALE`
  if the server's journal moved (which supersedes it); `JOURNAL_RECOVERY_EVIDENCE_INCOMPLETE` with
  `received` and `unmatched` until every page arrived; `JOURNAL_RECOVERY_STALE` if the count
  differs from what was shown. The reason says how the unmatched entries' stock and cash were
  settled.
- `POST …/:id/close` `{ reason }`: closes an open restore that will never complete (the restored
  computer was wiped, or is not coming back). `JOURNAL_RECOVERY_NOT_OPEN` unless it is a restore
  awaiting approval or approved. A later approve or complete is `JOURNAL_RECOVERY_NOT_APPROVED`;
  closed after approval, the restore wait above applies.
- `POST …/missing-journal` `{ enrollmentId, expectedNominationVersion, expectedServerHeadSequence,
  reason }`: signs off the branch's offline counter's journal. `JOURNAL_SIGN_OFF_TOO_EARLY` with
  `availableAt` until its last issued grant has expired (even if revoked or retired);
  `NOMINATION_VERSION_CHANGED`, `JOURNAL_RECOVERY_STALE` (more journal arrived),
  `NO_OFFLINE_COUNTER`, `JOURNAL_RECOVERY_OPEN` with `recoveryId` while a restore of that counter
  is open (approve or close it first). A later sign-off supersedes the earlier one; one goes stale
  when the accepted head moves, the counter is issued another grant, or new evidence arrives
  (a retained refusal or a restore report, counted when it was signed off).

Audit: `terminal.journal_recovery_reported`, `_approved`, `_completed`, `_closed`,
`terminal.offline_journal_signed_off`.

## Refused offline journal entries (P5 #51 slice 4)

A command the server **rejected** stops its counter: entries are accepted only at head + 1, so
nothing after it can be accepted, and issuance refuses `RECONCILIATION_REQUIRED` while it stands.
A manager settles it here, remotely, so the counter can finish synchronising (approved D12).
Held entries are not settled here (the counter repairs them), and neither are conflicts with the
accepted chain or a revoked counter's journal (D11 journal recovery).

| Route | Permission | Notes |
| --- | --- | --- |
| `GET /offline-journal-reviews?status=open\|closed` | `sales.review_offline_entries` | The branch's rejected commands, newest first: `open` while one blocks its counter (unsettled, its sequence past the accepted head; never capped), `closed` once `settled` or `superseded` (overtaken; the newest 200). `occurredAt` is `null` where the counter's clock gave no date; `collectedNotSoldMinor` is the card money a not-honoured sale took |
| `GET /offline-journal-reviews/:id` | `sales.review_offline_entries` | The entry as signed, decoded (staff, shift, and for a sale its lines at the snapshot's prices with product and batch, and its payments); the refusal code with an explanation; attempts; the accepted head; `settleBlocker`; `recordable`; `notHonoured` (`{ ok, message }`: whether it may be not honoured, and what that leaves behind or why it must be recorded); every settlement with its approval evidence, `approvalReview` and `collectedPayments` |
| `POST /offline-journal-reviews/:id/settlements` | `sales.review_offline_entries` | Prepare `{ decision: "recorded" \| "not_honoured", reason }` (a reason is required, up to 500 characters); one waiting per entry. A preparer who may approve their own requests settles it at once. Optional `Idempotency-Key` (scope `offline_journal_settlement_prepare`): a retry replays the settlement, another decision or reason under the key is 400 |
| `POST /offline-journal-reviews/settlements/:id/approve` | `sales.review_offline_entries` | `{ approvalId, expectedVersion, expectedDigest }` from `approvalReview`. Approving settles; a retry with the same `approvalId` returns the settlement |
| `POST /offline-journal-reviews/settlements/:id/cancel` | `sales.review_offline_entries` | A decision still waiting for approval |

**Decisions.**

- `recorded` — the entry's effect is written as the counter recorded it, under the enrollment's
  journal lock, every condition checked again at approval:
  - **A sale** needs the grant and snapshot this server issued to the counter, the uploaded
    sign-in (this counter's, for the entry's own person and shift), the grant's register and
    till, figures that are exactly the snapshot's (lines in it, none repeated, its price, no
    discount, half-up tax per line, the total, cash tendered less change equal to the amount, a
    card's provider reference, payments equal to the total), its batches still at the branch,
    and its shift open on the server and the seller's own, opened on this counter. It is created
    as at intake (snapshot prices, seller, shift, payments, `offlineCommandId`), dated at `occurredAt` but
    never after the server first received the entry, and **always** `pending_reconciliation`: an
    offline stock case opens with every batch blocked (line reason `entry_reviewed`, or
    `shortfall` / `batch_under_review` where those apply). No stock moves on a remote approval;
    the case is resolved at the counter as in
    [Offline stock case resolution](#offline-stock-case-resolution-p5-51).
  - **A `shift_open`** needs no shift open on the till and its work session ID unused; it is
    replayed as at intake.
  - **A `shift_close`** needs the same shift still open (same till, register and cashier); it is
    replayed as at intake, its variance against the server's expected cash. An assisted close is
    signed in by the manager who closed it, on the same register and till.
  - Shift entries also need the uploaded sign-in, matched as for a sale.
  - Shift times are dated like a sale's, and a close never before its open. A counter time that
    is no date at all is dated when the server first received the entry.
  - The till is judged under intake's own locks, taken after the journal lock in intake's order
    (the counter row, and the shift for a close, `FOR UPDATE`; a sale's shift `FOR SHARE`), so
    a shift opened or closed by intake meanwhile is seen, not raced; a till whose shifts changed
    under a write anyway is 409.
  - Otherwise 409 with the reason; `recordable.blocker` is one of `grant_unknown`,
    `snapshot_unknown`, `sign_in_missing`, `lines_unknown`, `prices_differ`, `totals_differ`,
    `payments_differ`, `batch_missing`, `shift_not_open`, `shift_not_theirs`,
    `sign_in_mismatch`, `till_mismatch`, `till_has_open_shift` or `shift_id_used`.
- `not_honoured` — no sale, stock or shift change is written. Cash the counter took for a
  refused sale shows in that shift's variance when it closes. A card payment it took is kept as
  an `offline_collected_payment` (collected, not sold: method, amount, provider reference,
  approval code, the shift if the server has it, the seller), retained, for a refund or a
  re-sale at the counter; the settlement lists it as `collectedPayments`. **A shift record the
  till can take is recorded**: not honouring it is 409 (`notHonoured.ok: false`), because every
  later record in that shift would then be unrecordable.

**What every settlement writes**, in one transaction: the `terminal_command_receipt` at the
entry's own sequence with its own digest (operation `offline_journal:<kind>`, actor the
approver), whose result carries `review: { settlementId, refusalCode, settledAt }` and the
decision's outcome; the `offline_journal_settlement` (immutable apart from its progress; one
settled per entry and per sequence); and audit `offline_journal_settlement.settled` (with
`.prepared` and `.cancelled`; the sale's and shift's own audits carry `journalSettlementId`).
Later entries chain on that receipt like any other. Usage for later sales on the same snapshot
still counts a recorded sale.

**Nothing to settle** (`settleBlocker`, 409 on prepare or approve): `not_rejected`, `settled`,
`not_next` (the entry no longer follows the accepted head, or its command ID was accepted with
other content), `forked` (the counter also sent a different entry refused at the same sequence,
as after a restored backup: D11) and `counter_revoked` (a revoked or retired counter: D11).

**Approval** uses exact approval (`management_approval`, document type
`offline_journal_settlement`, action `offline_journal_settlement.execute`). The material is the
entry (review, identity, command ID, sequence, digest, outcome), the decision and reason, and the
accepted head it follows, so a different entry taking its place makes the approval
`APPROVAL_STALE`. `sales.review_offline_entries` (owner and manager by default) prepares and
approves, under the tenant's self-approval policy. It is management work: no counter, and no
stock moves.

**The counter learns it by resending.** Resending the refused content returns the stored refusal
until it is settled (a revoked or retired counter is answered `held` `TERMINAL_REVOKED` instead,
and the stored refusal stands). Then step 1 finds the settlement's receipt and acknowledges it
`status: "reviewed"` with `committedAt`, `review`, `commandKind` and `decision`; a recorded
sale adds `saleId`, `stockPosting: "pending_reconciliation"` and `reconciliationCaseId`, a
recorded shift entry `workSessionId`. The desktop accepts `reviewed` only from a verified reply
(a recorded sale must be pending on a case), marks the entry accepted and carries on with the rest
in the same cycle. Once the journal is accepted, issuance no longer refuses and the drain
finishes.

## Counter store restore (P5 #51)

Decisions of 2026-11-10. The POS desktop backs up its encrypted store on the computer that runs it
and can restore one of those backups onto a store that cannot be opened or holds no counter, never
over a working one. Anything the counter recorded after the backup and never uploaded is gone from
it, and the backup's offline authority pair may have been superseded since. So the desktop removes
that pair, its renewal requests and every PIN verifier at restore, and the server issues the
counter no offline authority until the restore is acknowledged in the back office.

Counter routes (`@CounterRoute`, `terminal.execute`, the journal uploader rule of
`POST /terminals/offline-journal/sync`; `TerminalErrorFilter` bodies):

- `POST /terminals/offline-journal/restore/report` — `{ report }`: one device-signed (purpose
  `command`) `OfflineCounterRestoreReport`: `restoreId`, `identity`, `reportedAt`, `backupId`,
  `backupTakenAt`, `restoredAt`, `journalHead`, `acceptedWatermark` (never past the journal
  head), `outageActive`, `removedGrantVersion` (≥ 1 or null). `backupTakenAt` is read from the
  encrypted backup copy (`store_backup_meta` and the journal), not from `backup.json`. The two
  times are the counter's own
  clock and are never compared: a computer back from repair often has its clock wrong, and
  refusing would block the restore for good, so a backup dated after its restore is recorded and
  shown to the back office (`clockSkew`). The envelope's key must be the
  report's own. The server stores it as received beside its own facts (accepted head, latest
  issued version, last contact with the counter before the restore) and answers
  `CounterStoreRestore` `{ restoreId, status, acknowledgedAt, latestGrantVersion }`. Resending
  the same report returns the same restore; other content under its `restoreId` is 409
  `STORE_RESTORE_INVALID`.
- `POST /terminals/offline-journal/restore/status` — `{ identity, restoreId }` → the same
  `CounterStoreRestore`, or `null` if the server has none by that ID (the counter then resends
  its report). `latestGrantVersion` is the highest version issued to the enrollment: the
  restored counter never installs a pair at or below it.

While a restore is `awaiting_acknowledgement`, issuance, the challenge **and replays of an
already-issued request** are refused 403 `RECONCILIATION_REQUIRED` (`counterRestoreOpen`). A
restored counter has no lost response to recover; outside a restore a request still replays its
own version, as before.

Back office (`tenant.management`; acknowledging also needs revised D13 authority, an owner or a
manager with a live delegation, else 403 `OFFLINE_ASSIGNMENT_NOT_DELEGATED`):

- `GET /offline-counter-restores` → `OfflineCounterRestoresView`: the branch's `timezone` (the web
  shows these times in it), restores awaiting acknowledgement, then the newest 20 others, each with the backup and restore times (the
  counter's clock), the restored journal head beside the server's accepted head, `outageActive`,
  `removedGrantVersion`, `latestGrantVersion`, `lastContactAt` (a sign-in counts, so it proves no
  upload: what may be missing is reckoned from the backup), `clockSkew` (null, or how far the
  backup is dated after the restore and how far the counter's times ran ahead of the server's
  receipt of the report, beyond five minutes) and the acknowledgement.
- `POST /offline-counter-restores/:id/acknowledge` — `{ reason }` (1–1000 characters: how
  receipts, cash and stock since the backup were checked). Once only: 409
  `STORE_RESTORE_NOT_AWAITING` after.

Online selling is not held back, unless the backup was taken during an outage: that outage's
reconnect drain (D12) then pauses online checkout until a fresh pair installs. The journal
reconciles as any other — upload, rebase, and D11 recovery when the restored journal is no longer
the server's. Records are kept for good (`offline_counter_restore`: a trigger refuses deletion and
any change but the one acknowledgement). Audit: `terminal.store_restore_reported`,
`terminal.store_restore_acknowledged`.

## Offline stock case resolution (P5 #51)

Approved D1 and revised D10: an offline sale whose stock could not post at sync waits on an
`offline_stock_discrepancy` case. A manager reviews the case and approves exactly how it is
resolved, remotely; the counter executes it. Review, plans and approval move nothing.

| Route | Permission | Notes |
| --- | --- | --- |
| `GET /offline-stock-cases?status=open\|resolved` | `inventory.resolve_stock_cases` | The branch's cases, newest first, with the sale, counter, pending and short units and the current plan |
| `GET /offline-stock-cases/:id` | `inventory.resolve_stock_cases` | The evidence (below) and every plan |
| `POST /offline-stock-cases/:id/resolutions` | `inventory.resolve_stock_cases` | Prepare a plan `{ kind, links?, note? }` (one open plan per case) |
| `POST /offline-stock-cases/resolutions/:id/approve` | `inventory.resolve_stock_cases` | `{ approvalId, expectedVersion, expectedDigest }` from the plan's `approvalReview` |
| `POST /offline-stock-cases/resolutions/:id/cancel` | `inventory.resolve_stock_cases` | A plan not yet executed |
| `GET /offline-stock-cases/resolutions/ready` | `inventory.manage` (counter route) | Approved plans here: batches to count (product, batch, expiry, sold quantity — never the system quantity), requester, approver, `approvalEvidenceId`, `approvalState` |
| `POST /offline-stock-cases/resolutions/:id/execute` | `inventory.manage` | Always 403 `TERMINAL_REQUIRED`: the route the signed operation names, never a browser execution |

**Evidence** (`GET /offline-stock-cases/:id`): the sale with its receipt lines, payments and
`stockPosting`; the offline evidence (counter, journal sequence and digest, `occurredAt`, the
signed sign-in and its staff member, when it synced and who uploaded it); the snapshot it was
sold from; and per batch: sold, available at sync, shortfall and why it waits, **pending units**
(this case's and every other open case's on the batch), on hand / quarantined / reserved /
available now, whether it is blocked, the **timeline since the snapshot** (every ledger movement:
online sales with their invoice numbers, receipts, transfers, stocktakes, quarantine, adjustments,
with actor and time; the latest 300 per batch, `timelineTruncated` when there are more, and then
no `timelineDigest`; execution digests the whole timeline), stocktake counts of the batch since
the snapshot (`settlesThisSale` when posted and counted after the sale), active reservations, and
write-off/correction movements after the sale with unlinked units (never a stock case's own count
correction). Plans carry requester,
approver and executor separately, `approvalState` (`none`, `matches`, `changed`, `revoked`) and
the `approvalReview` to approve; a resolved case lists one settlement per batch.

**Plans.** `kind` is one of:

- `post_now` — stock now covers every batch of the sale (for example after a receipt). The sale's
  full stock effect is posted through `StockService.issue`, dated at the sale, with the usual
  availability check; if it no longer covers, 409 `STOCK_NOT_COVERED` and nothing moves. If a
  posted stocktake counted one of the batches after the sale, the count already took the units
  off, so posting them again is refused 409 `SETTLEMENT_ALREADY_COUNTED` (at preparation and at
  execution): link that stocktake or count instead. So is another case's count of one of the
  batches made after the sale and before this case opened (a count made while this case was open
  kept its units pending).
- `count_and_correct` — the counter counts every batch of the case (all units of the batch at the
  branch, sellable or held, after the sale left the shelf). Each batch is corrected once
  (`adjustment_in` / `adjustment_out`, reference `offline_stock_resolution`) to
  **count + every open case's pending units on that batch**, then the sale posts. Central stock
  then equals the count plus what other open cases still owe, so nothing the count already
  reflects is deducted twice and no balancing stock is invented. The count covers held units
  too: they stay held as far as the count leaves room beside the sale's units, and any beyond
  that come off the quarantine bucket, so the sale always posts from sellable stock. If reserved
  units leave too little to post the sale, 409 `STOCK_NOT_COVERED`.
- `link_existing_settlement` — every batch names what already took the sold units off:
  `{ batchId, source: "stocktake", stocktakeId }` (a posted stocktake whose count of the batch was
  taken after the sale) or `{ batchId, source: "movements", ledgerEntryIds: [...] }` (write-offs or
  corrections on the batch after the sale; each movement's units are linked at most once across
  all cases, and they must cover every sold unit). Nothing is posted; the link is recorded.
  Otherwise 409 `SETTLEMENT_NOT_LINKABLE` (at preparation and again at execution).

A plan's content is immutable (database trigger); to change it, cancel it and prepare another.

**Approval** uses the exact-approval machinery (`management_approval`, document type
`offline_stock_resolution`, action `offline_stock_resolution.execute`): the material is the case
(sale, command, each line), the plan, and **the other cases holding each batch** — those still
open, and those resolved after the plan was prepared, so another case settling never changes what
was approved. Approval needs `inventory.resolve_stock_cases` (owner and manager by default) under
the tenant's self-approval policy; a preparer who may approve their own requests approves as they
prepare. Any material change — notably another offline sale on one of the batches opening a case
— makes the approval `APPROVAL_STALE` at execution and the plan `changed` in both lists and in
daily work ("Approve stock case plan again"); approve again.

**Execution** is a signed counter command only (`POST /terminal-commands/execute`, operation
above), local physical execution under revised D10: the browser route refuses, an unsigned
request is `TERMINAL_REQUIRED`, and it is never an offline journal command (a journal entry of any
other kind refuses the upload, 400). Executing needs `inventory.manage` live and the plan's
current approval. One READ COMMITTED transaction locks the case, the plan, then the case's batches
(id order), re-checks the exact approval under those locks, and then: posts, corrects or links;
writes one `offline_stock_settlement` per batch (method, sold, on hand before, pending on the
batch, count with time and counter, correction, posted, links, timeline digest, approval and
command IDs); sets the sale's `stockPosting` to `posted`; resolves the case; releases **this
case's** batch blocks; and audits `offline_stock_discrepancy.resolved` with requester, approver
and executor. A batch another open case holds stays blocked (`stillBlocked` in the result); other
batches and counters are never paused. A retry of the same signed command returns its original
receipt; a distinct later command for an executed plan is refused (`APPROVAL_INVALID`) and
changes nothing.

Result: `{ type: "offline_stock_case.resolved", resolutionId, caseId, saleId, approvalId, kind,
effect, batches: [{ batchId, method: posted|counted|linked, soldQty, countedQty, correctionQty,
postedQty, stillBlocked }] }`.

After resolution the sale voids and refunds normally, and new snapshots no longer mark its batches
`stockReviewRequired` unless another open case still holds them.

