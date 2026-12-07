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

## Not audited

Status-transition correctness inside each SQL source, pending-count agreement between the
`counts` object and the item list for every filter, and the web nav badge (`lib/nav-badges.ts`).
Those need running queries and are open for the next pass.
