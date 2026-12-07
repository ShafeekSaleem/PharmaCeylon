# W11 source audit (Daily work kinds)

Audit date: 2026-12-06. Scope: every kind in `DAILY_WORK_KINDS` (`packages/shared/src/dashboard.ts`)
against the registry (`daily-work-kinds.ts`), the step-permission map
(`daily-work-kind-permissions.ts`), the SQL sources and the notification scan
(`notifications.service.ts` → `workNotifications`).

Method: static read of the code. Nothing here was run against a database. "Has a source" means the
kind string is produced by a source query, found by searching `daily-work.service.ts`,
`sales/sales-recovery-work-sources.ts`, `setup/setup-work-source.ts` and
`terminals/journal/counter-journal-status.ts`.

## Result

| Check | Result |
| --- | --- |
| Every shared kind has a registry definition, and nothing else does | Pass (`daily-work-kinds.spec.ts`, existing) |
| Every physical approval-registry action has a waiting-at-the-counter kind | Pass (existing spec) |
| Every kind has a step permission or an approval-registry permission | Pass |
| Every kind has a source that can produce it | Fail for 2 kinds when audited; source added (Finding 1) |
| Notifications read the same projection as the dashboard | Pass: `workNotifications` calls `DailyWorkService.get` |

## Finding 1: supplier cash payouts never reach Daily work

`supplier_cash_payout.approve` and `supplier_cash_payout.execute` are registered and have step
permissions (`purchasing.approve`, `suppliers.pay`), but no source produces them. A payout is
`prepared` → `approved` → `executed` (`SupplierCashPayoutStatus`). Today:

- A `prepared` payout waiting for an approver appears in no queue and raises no notification.
- An `approved` payout waiting to be paid out appears only in the desktop Counter work list
  (`counter-work.service.ts` → `supplierCashPayouts`), not in Daily work or notifications.

This contradicts the W11 decision that Daily work is where cross-module tasks are discovered. It is
the one kind in the registry that cannot appear.

Fix: a `payout:` source in `daily-work.service.ts` (prepared → approve for `purchasing.approve`;
approved with execution evidence → execute for `suppliers.pay`; self-approval blocked the same way as
refunds) and a requester lookup in `daily-work-requester.ts`. Covered by
`test/integration/daily-work-supplier-payout.int-spec.ts`. The SQL was written without a database in
the authoring session, so CI's integration run is its first execution.

## Observations (not defects, need a decision)

- Approval kinds other than `goods_return.approve` and `sale_refund.approve` (purchase orders,
  transfers, stocktakes, held deliveries and so on) are not raised by `workNotifications`; only
  counter-waiting kinds and the sales-recovery kinds are. Whether those approvals are notified by
  their own module scans was not checked.
- `setup.*` kinds are intentionally not notified (noted in `notifications.service.ts`).
- Sales-recovery rows leave Daily work after 7 days (a constant, not a tenant setting); parked until UI1.

## Second pass (2026-12-07): against a database

`test/integration/daily-work-source-audit.int-spec.ts` runs what the first pass could only read.

| Check | Result |
| --- | --- |
| Purchase order: draft → approve → receive (also partly received) → gone when received or cancelled | Pass |
| Transfer: approve and ship at the sending branch only; receive at the receiving branch only, also when partly received; gone when received or rejected | Pass |
| Held write-off: approve → post → gone when accepted or rejected | Pass |
| Supplier return: draft → approve → complete (also in review) → gone when completed | Pass |
| Stocktake: prepare → count → approve → post → complete → gone when completed | Pass |
| For every filter, the page holds exactly `total` = `counts[filter]` rows, and each row matches the filter | Pass after fix (Finding 2) |
| `categories` (read by the web nav badges, `lib/nav-badges.ts`) add up to `counts.all` and match the rows per area; a category filter narrows `counts` but not `categories` | Pass |
| Paging at the default size returns every row exactly once | Pass |

Refunds, payouts, stock cases and mismatches are covered by their own int-specs
(`refund-requests`, `daily-work-supplier-payout`, `offline-stock-cases`, `dashboard`). The sales
recovery sources (incident notes, payment recovery, collected money) have Daily work checks
in `sales-phase-d`; their full transition set was not re-run here.

## Finding 2: the Team group was always empty for unassigned work

`team` was `NOT w.blocked AND NOT (s.assignee_user_id = me OR …) AND (…)`. A row nobody has
assigned has no `daily_work_item_state` row, so `s.assignee_user_id` is NULL, the inner test is
NULL, and `NOT NULL` is NULL. Every unassigned team row (receiving, dispatch, approvals and so on)
was left out of Team and `counts.team` was 0 unless a manager had assigned something. Fixed with
`COALESCE(…, false)` around `mine` and `team` in `daily-work.service.ts`.

## Still open

- The nav badges count every row in an area, including rows blocked for the viewer by the
  self-approval rule. That is consistent with the queue's area counts; whether a badge should leave
  out what the viewer can't act on is a product decision (W9 alignment).
- Approval kinds other than refunds and supplier returns are not notified (first-pass observation);
  this belongs to the W9 notification alignment box.
