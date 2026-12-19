import { COUNTER_WORK_DAILY_KIND } from "./counter-work";
import { DAILY_WORK_KINDS, type DailyWorkKind } from "./dashboard";

/**
 * W11 #145 coverage matrix: what each surface does with each Daily work kind, so a rollout can't
 * imply every app supports every action.
 *
 * - `available`: the surface lists the task and can take the next step (or open the screen that does).
 * - `count_only`: the desktop counter shows only "N tasks need you on the web" (decision 7 Dec 2026);
 *   no titles, and the step is done on the web.
 * - `planned`: not on this surface yet. The native owner and manager app is built under M2 #398;
 *   its column flips to `available` per kind as its Daily work and approval screens land.
 */
export type DailyWorkSurfaceSupport = "available" | "count_only" | "planned";

export type DailyWorkSurfaceCoverage = Readonly<{
  /** Back office Daily work (single branch and the owner/manager overview). */
  web: DailyWorkSurfaceSupport;
  /** The same web app on a phone browser. */
  mobileWeb: DailyWorkSurfaceSupport;
  /** Desktop POS: the restricted Counter work projection (`GET /counter-work`). */
  desktop: DailyWorkSurfaceSupport;
  /** Native mobile app (Expo). */
  mobileNative: DailyWorkSurfaceSupport;
}>;

const COUNTER_EXECUTED: readonly DailyWorkKind[] = Object.values(COUNTER_WORK_DAILY_KIND);

/**
 * M2 #398 Phase 3: the decisions the phone app takes on its Approvals screen. Counter jobs never
 * join this list (D6); the server refuses them from a phone session (`@CounterWork()`).
 */
export const MOBILE_NATIVE_DECISION_KINDS: readonly DailyWorkKind[] = [
  "sale_refund.approve",
  "purchase_order.approve",
  "transfer.approve",
  "held_adjustment.approve",
  "supplier_cash_payout.approve",
  "stocktake.approve",
  "held_delivery.approve",
  // Phone app plan Phase 2 item 6: approving moves nothing; dispatch and receiving stay at the counter.
  "goods_return.approve",
  "prepared_receipt.approve",
];

/**
 * Phone Work phase 3b: rows whose button starts the next step on the phone itself (a purchase
 * order, a transfer, the expiry plan), filled in from the row.
 */
export const MOBILE_NATIVE_START_KINDS: readonly DailyWorkKind[] = [
  "reorder.suggest",
  "stock_request.respond",
  "batch.expiry_plan",
];

/** Phone Work phase 4: to-dos and routines, marked done on the phone. */
export const MOBILE_NATIVE_DONE_KINDS: readonly DailyWorkKind[] = ["todo.do", "routine.check"];

export const DAILY_WORK_SURFACE_COVERAGE: Readonly<Record<DailyWorkKind, DailyWorkSurfaceCoverage>> =
  Object.fromEntries(
    DAILY_WORK_KINDS.map((kind) => [
      kind,
      {
        web: "available",
        mobileWeb: "available",
        desktop: COUNTER_EXECUTED.includes(kind) ? "available" : "count_only",
        mobileNative:
          MOBILE_NATIVE_DECISION_KINDS.includes(kind) ||
          MOBILE_NATIVE_START_KINDS.includes(kind) ||
          MOBILE_NATIVE_DONE_KINDS.includes(kind)
            ? "available"
            : "planned",
      },
    ]),
  ) as Record<DailyWorkKind, DailyWorkSurfaceCoverage>;
