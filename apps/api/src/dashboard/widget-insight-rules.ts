import {
  DISPLAY_LOCALE,
  type WidgetInsight,
  type WidgetInsightTone,
} from "@pharmaceylon/shared";

/**
 * Widget insights (Dec 20, 2026): the rules behind the short notes at the bottom of each
 * dashboard widget. Pure functions over facts the service has already read, so every rule is
 * tested on its own and the wording stays in one place. Each rule says the fact, then its size or
 * why it matters, and points at one page with the right filter on.
 */

export type InsightScope = "branch" | "branches";

const TONE_ORDER: Record<WidgetInsightTone, number> = {
  risk: 0,
  attention: 1,
  info: 2,
  good: 3,
};

/** Most urgent first; a stable order inside a tone (the order the rules ran in). */
export function sortInsights(insights: WidgetInsight[]): WidgetInsight[] {
  return insights
    .map((insight, index) => ({ insight, index }))
    .sort(
      (a, b) =>
        TONE_ORDER[a.insight.tone] - TONE_ORDER[b.insight.tone] ||
        a.index - b.index,
    )
    .map(({ insight }) => insight);
}

export const whole = (n: number) =>
  Math.round(n).toLocaleString(DISPLAY_LOCALE, { maximumFractionDigits: 0 });
export const lkr = (n: number) => `LKR ${whole(n)}`;
const pct = (n: number) => `${Math.round(n * 100)}%`;
const plural = (n: number, one: string, many: string) =>
  `${whole(n)} ${n === 1 ? one : many}`;
const DAY_MS = 24 * 60 * 60 * 1000;

function insight(
  id: string,
  tone: WidgetInsightTone,
  headline: string,
  detail: string,
  action: WidgetInsight["action"],
  why: string,
): WidgetInsight {
  return { id, tone, headline, detail, action, why };
}

// ── Today's priorities ────────────────────────────────────────────────────────────────────

/** The few fields of a Daily work row the rules read. */
export type WorkRow = {
  branchId: string;
  branchName: string;
  kind: string;
  title: string;
  overdue: boolean;
  approval: boolean;
  createdAt: string;
  dueAt: string | null;
  hasAssignee: boolean;
  canAssign: boolean;
};

/** What a group of tasks is called in a sentence, by the first part of the task kind. */
const KIND_GROUP_LABELS: Record<string, [string, string]> = {
  batch: ["expiry check", "expiry checks"],
  purchase_order: ["purchase order task", "purchase order tasks"],
  held_delivery: ["held delivery", "held deliveries"],
  prepared_receipt: ["prepared receipt", "prepared receipts"],
  held_adjustment: ["stock adjustment", "stock adjustments"],
  transfer: ["transfer task", "transfer tasks"],
  goods_return: ["supplier return", "supplier returns"],
  stocktake: ["stocktake task", "stocktake tasks"],
  held_sale: ["held sale", "held sales"],
  sale_refund: ["refund", "refunds"],
  offline_stock_case: ["offline stock case", "offline stock cases"],
  offline_journal: ["counter journal check", "counter journal checks"],
  supplier_cash_payout: ["supplier cash payout", "supplier cash payouts"],
  counter_mismatch: ["counter mismatch", "counter mismatches"],
  sale_incident: ["sale incident", "sale incidents"],
  payment_recovery: ["payment recovery", "payment recoveries"],
  collected_money: ["collected money check", "collected money checks"],
  reorder: ["reorder suggestion", "reorder suggestions"],
  stock_request: ["stock request", "stock requests"],
  todo: ["to-do", "to-dos"],
  routine: ["routine check", "routine checks"],
};

function kindGroup(kind: string): string {
  return kind.split(".")[0];
}

export function prioritiesInsights(input: {
  scope: InsightScope;
  rows: WorkRow[];
  now: Date;
  /** Overdue tasks in the same scope about 7 days ago, from the daily count; null when unknown. */
  overdueWeekAgo: number | null;
}): WidgetInsight[] {
  const { scope, rows, now } = input;
  const base = scope === "branches" ? "/dashboard?work=branches" : "/dashboard?work=branch";
  const overdueHref = `${base}&filter=overdue`;
  const approvalsHref = `${base}&filter=approvals`;
  const overdue = rows.filter((row) => row.overdue);
  const out: WidgetInsight[] = [];

  // 1. A pile of one kind, or one very late task.
  const byGroup = new Map<string, WorkRow[]>();
  for (const row of overdue) {
    const list = byGroup.get(kindGroup(row.kind)) ?? [];
    list.push(row);
    byGroup.set(kindGroup(row.kind), list);
  }
  const biggest = [...byGroup.entries()].sort(
    (a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]),
  )[0];
  const daysLate = (row: WorkRow) =>
    row.dueAt ? Math.floor((now.getTime() - new Date(row.dueAt).getTime()) / DAY_MS) : 0;
  const oldest = [...overdue].sort((a, b) => daysLate(b) - daysLate(a))[0];
  if (biggest && biggest[1].length >= 3) {
    const [group, list] = biggest;
    const label = KIND_GROUP_LABELS[group];
    const name = label ? (list.length === 1 ? label[0] : label[1]) : `"${list[0].title}" tasks`;
    const late = Math.max(...list.map(daysLate));
    out.push(
      insight(
        `priorities.pile.${group}`,
        "attention",
        list.length === overdue.length
          ? `All ${whole(overdue.length)} overdue tasks are ${name}.`
          : `${whole(list.length)} of the ${whole(overdue.length)} overdue tasks are ${name}.`,
        late >= 1 ? `The oldest is ${plural(late, "day", "days")} late.` : "",
        { label: "Open overdue tasks", href: overdueHref },
        `Shown when 3 or more overdue tasks are of one kind. ${whole(list.length)} of ${whole(overdue.length)} overdue tasks are ${name}.`,
      ),
    );
  } else if (oldest && daysLate(oldest) > 14) {
    out.push(
      insight(
        "priorities.very-late",
        "attention",
        `"${oldest.title}" is ${plural(daysLate(oldest), "day", "days")} late.`,
        scope === "branches" ? `At ${oldest.branchName}.` : "",
        { label: "Open overdue tasks", href: overdueHref },
        "Shown when a task is more than 14 days past its due date.",
      ),
    );
  }

  // 2. Overdue tasks nobody has taken.
  const unassigned = overdue.filter((row) => !row.hasAssignee && row.canAssign);
  if (unassigned.length > 0) {
    out.push(
      insight(
        "priorities.unassigned",
        "attention",
        unassigned.length === 1
          ? "1 overdue task has nobody assigned."
          : `${whole(unassigned.length)} overdue tasks have nobody assigned.`,
        "Giving each one to a person makes sure it gets done.",
        { label: "Assign tasks", href: overdueHref },
        `Shown when an overdue task you may assign has no assignee. ${whole(unassigned.length)} of ${whole(overdue.length)} overdue tasks have none.`,
      ),
    );
  }

  // 3. Decisions left waiting.
  const waiting = rows.filter(
    (row) => row.approval && now.getTime() - new Date(row.createdAt).getTime() > 2 * DAY_MS,
  );
  if (waiting.length > 0) {
    out.push(
      insight(
        "priorities.decisions-waiting",
        "attention",
        waiting.length === 1
          ? "1 decision has waited more than 2 days."
          : `${whole(waiting.length)} decisions have waited more than 2 days.`,
        "The work behind them can't move until someone decides.",
        { label: "Review decisions", href: approvalsHref },
        "Shown when a task waiting for a decision was raised more than 48 hours ago.",
      ),
    );
  }

  // 4. All branches: one branch holds most of the overdue work.
  if (scope === "branches" && overdue.length >= 3) {
    const byBranch = new Map<string, WorkRow[]>();
    for (const row of overdue) {
      const list = byBranch.get(row.branchId) ?? [];
      list.push(row);
      byBranch.set(row.branchId, list);
    }
    if (byBranch.size > 1) {
      const [, top] = [...byBranch.entries()].sort((a, b) => b[1].length - a[1].length)[0];
      if (top.length * 2 >= overdue.length) {
        out.push(
          insight(
            `priorities.branch-share.${top[0].branchId}`,
            "attention",
            `${top[0].branchName} has ${whole(top.length)} of the ${whole(overdue.length)} overdue tasks.`,
            "That branch may need a hand today.",
            { label: "Open overdue tasks", href: overdueHref },
            "Shown when one branch holds half or more of the overdue tasks.",
          ),
        );
      }
    }
  }

  // 5. The week's trend, from the daily count.
  if (input.overdueWeekAgo != null) {
    const before = input.overdueWeekAgo;
    const nowCount = overdue.length;
    if (before >= 4 && nowCount <= before * 0.75) {
      out.push(
        insight(
          "priorities.trend-down",
          "good",
          `Overdue tasks fell from ${whole(before)} to ${whole(nowCount)} this week.`,
          "",
          { label: "Open daily work", href: base },
          "Shown when overdue tasks are down by a quarter or more against 7 days ago.",
        ),
      );
    } else if (nowCount >= before + 3 && nowCount >= before * 1.25) {
      out.push(
        insight(
          "priorities.trend-up",
          "attention",
          `Overdue tasks rose from ${whole(before)} to ${whole(nowCount)} this week.`,
          "",
          { label: "Open overdue tasks", href: overdueHref },
          "Shown when overdue tasks are up by a quarter, and by 3 or more, against 7 days ago.",
        ),
      );
    }
  }
  return sortInsights(out);
}

/** Pending approvals widget: the same "decisions waiting" note. */
export function approvalsInsights(input: {
  scope: InsightScope;
  rows: WorkRow[];
  now: Date;
}): WidgetInsight[] {
  return prioritiesInsights({ ...input, overdueWeekAgo: null }).filter(
    (item) => item.id === "priorities.decisions-waiting",
  );
}

// ── Sales ─────────────────────────────────────────────────────────────────────────────────

export type DayValue = { date: string; value: number };

function weekdayDate(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString(DISPLAY_LOCALE, {
    weekday: "long",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

export function salesInsights(input: {
  scope: InsightScope;
  /** The last 7 days, oldest first, today last. */
  days: DayValue[];
  /** The 7 days before them, oldest first: index i is the same weekday as days[i]. */
  previous: DayValue[];
  /** This month against target, summed over the branches that have a target. */
  month: { sales: number; target: number; elapsed: number; label: string } | null;
  /** All branches: the last 6 full days against the same days last week, per branch. */
  branches: Array<{ name: string; current: number; previous: number }>;
}): WidgetInsight[] {
  const out: WidgetInsight[] = [];
  const { days, previous } = input;
  const reportHref = "/reports?category=sales&report=sales-summary&days=7";

  // 1. Below the same weekday last week, several days running (today is not a full day yet).
  if (days.length >= 2 && previous.length === days.length) {
    let run = 0;
    let now = 0;
    let before = 0;
    for (let i = days.length - 2; i >= 0; i--) {
      if (!(days[i].value < previous[i].value)) break;
      run++;
      now += days[i].value;
      before += previous[i].value;
    }
    if (run >= 3 && before > 0) {
      out.push(
        insight(
          "sales.below-last-week",
          "attention",
          `Sales were below last week for ${run} days running.`,
          `${pct(1 - now / before)} down on the same days last week.`,
          { label: "Open sales report", href: reportHref },
          "Shown when 3 or more full days in a row are below the same weekday last week.",
        ),
      );
    }
  }

  // 2. One branch: no sales since an earlier day.
  if (input.scope === "branch" && days.length >= 2) {
    const yesterday = days[days.length - 2];
    const today = days[days.length - 1];
    const last = [...days].reverse().find((day) => day.value > 0);
    if (yesterday.value === 0 && today.value === 0 && last) {
      out.push(
        insight(
          "sales.no-sales",
          "risk",
          `No sales recorded since ${weekdayDate(last.date)}.`,
          "Check that the counters are sending their sales.",
          { label: "Check counters", href: "/settings/counters" },
          "Shown when yesterday and today have no sales after a day that had some.",
        ),
      );
    }
  }

  // 3. Month pace against target.
  const month = input.month;
  if (month && month.target > 0 && month.elapsed >= 0.2 && month.elapsed < 0.97) {
    const projected = month.sales / month.elapsed;
    const share = projected / month.target;
    if (share < 0.95) {
      out.push(
        insight(
          "sales.month-pace",
          "attention",
          `At this pace ${month.label} ends at ${pct(share)} of target.`,
          `About ${lkr(month.target - projected)} short.`,
          { label: "Open branch sales", href: "/reports?category=sales&report=branch-sales&days=30" },
          `Shown when this month's sales, carried on at the same daily rate, end under 95% of the target. ${lkr(month.sales)} so far with ${pct(month.elapsed)} of the month gone, against ${lkr(month.target)}.`,
        ),
      );
    } else if (share >= 1.05) {
      out.push(
        insight(
          "sales.month-pace-ahead",
          "good",
          `On pace to pass the ${month.label} target by ${pct(share - 1)}.`,
          "",
          { label: "Open branch sales", href: "/reports?category=sales&report=branch-sales&days=30" },
          "Shown when this month's sales, carried on at the same daily rate, end 5% or more above the target.",
        ),
      );
    }
  }

  // 4. All branches: one branch moving against the rest.
  if (input.scope === "branches" && input.branches.length >= 2) {
    const changes = input.branches
      .filter((b) => b.previous > 0)
      .map((b) => ({ ...b, change: b.current / b.previous - 1 }))
      .sort((a, b) => a.change - b.change);
    const worst = changes[0];
    if (worst && worst.change <= -0.15) {
      const others = input.branches.filter((b) => b.name !== worst.name);
      const otherNow = others.reduce((s, b) => s + b.current, 0);
      const otherBefore = others.reduce((s, b) => s + b.previous, 0);
      if (otherBefore > 0) {
        const otherChange = otherNow / otherBefore - 1;
        if (otherChange - worst.change >= 0.15) {
          const rest =
            others.length === 1 ? others[0].name : "the other branches";
          const move =
            otherChange >= 0.02
              ? `${rest} grew ${pct(otherChange)}`
              : otherChange <= -0.02
                ? `${rest} fell ${pct(-otherChange)}`
                : `${rest} held level`;
          out.push(
            insight(
              `sales.branch-diverging`,
              "attention",
              `${worst.name} fell ${pct(-worst.change)} in the last 6 days`,
              `while ${move}, against the same days last week.`,
              { label: "Compare branches", href: "/reports?category=sales&report=branch-sales&days=30" },
              "Shown when one branch is down 15% or more against last week and the others are at least 15 points better.",
            ),
          );
        }
      }
    }
  }
  return sortInsights(out);
}

// ── Stock health ──────────────────────────────────────────────────────────────────────────

export function stockInsights(input: {
  scope: InsightScope;
  /** Reorder suggestions with nothing on order. */
  lowNoOrder: number;
  /** Reorder suggestions that are short even with an order open. */
  shortWithOrder: number;
  overduePos: number;
  controlledLow: number;
  controlledNearExpiry: number;
  /** Low, out and expiring items now and 7 days ago; null when unknown. */
  attention: { now: number; before: number } | null;
  /** Out-of-stock items that sold in the last 28 days; null without the figures. */
  stockoutDemand: { items: number; units: number; top: string | null } | null;
  /** At cost; null without `costs.view`. */
  expiring: { value: number; batches: number } | null;
  dead: { value: number; items: number } | null;
}): WidgetInsight[] {
  const out: WidgetInsight[] = [];
  const controlled = input.controlledLow + input.controlledNearExpiry;
  if (controlled > 0) {
    const parts = [
      input.controlledLow > 0 ? `${whole(input.controlledLow)} low` : "",
      input.controlledNearExpiry > 0 ? `${whole(input.controlledNearExpiry)} expiring soon` : "",
    ].filter(Boolean);
    out.push(
      insight(
        "stock.controlled",
        "risk",
        controlled === 1
          ? "1 controlled drug needs attention."
          : `${whole(controlled)} controlled drugs need attention.`,
        `${parts.join(", ")}.`,
        { label: "Open controlled stock", href: "/inventory?controlled=controlled" },
        "Shown when a controlled drug is at or below its reorder level, or expires within 30 days.",
      ),
    );
  }
  if (input.stockoutDemand && input.stockoutDemand.items > 0) {
    const d = input.stockoutDemand;
    out.push(
      insight(
        "stock.stockout-demand",
        "risk",
        d.items === 1
          ? `1 out-of-stock item sold ${plural(d.units, "unit", "units")} in the last 4 weeks.`
          : `${whole(d.items)} out-of-stock items sold ${plural(d.units, "unit", "units")} in the last 4 weeks.`,
        d.top ? `${d.top} sold the most.` : "",
        { label: "Reorder these", href: "/inventory?view=out" },
        "Shown when an item with no stock left to sell had sales in the last 28 days.",
      ),
    );
  }
  if (input.lowNoOrder > 0) {
    out.push(
      insight(
        "stock.low-no-order",
        "attention",
        input.lowNoOrder === 1
          ? "1 low-stock item has no open order."
          : `${whole(input.lowNoOrder)} low-stock items have no open order.`,
        "The reorder suggestions have a quantity ready for each.",
        { label: "Create orders", href: "/purchasing?action=suggest" },
        "Shown when an item is at or below its reorder level and nothing is on order for it.",
      ),
    );
  }
  if (input.shortWithOrder > 0) {
    out.push(
      insight(
        "stock.short-with-order",
        "attention",
        input.shortWithOrder === 1
          ? "1 item is still short with an order open."
          : `${whole(input.shortWithOrder)} items are still short with orders open.`,
        input.overduePos > 0
          ? `${plural(input.overduePos, "order is", "orders are")} past the expected delivery date.`
          : "The open orders don't cover the reorder level.",
        {
          label: input.overduePos > 0 ? "Open late orders" : "Open orders",
          href: input.overduePos > 0 ? "/purchasing?status=overdue" : "/purchasing",
        },
        "Shown when stock plus what is on order is still at or below the reorder level.",
      ),
    );
  }
  if (input.attention) {
    const { now, before } = input.attention;
    if (now - before >= 5) {
      out.push(
        insight(
          "stock.problems-up",
          "attention",
          `Stock problems rose from ${whole(before)} to ${whole(now)} this week.`,
          "Low, out-of-stock and expiring items, counted together.",
          { label: "Open low stock", href: "/inventory?view=low" },
          "Shown when low, out-of-stock and expiring items are up by 5 or more against 7 days ago.",
        ),
      );
    } else if (before - now >= 5) {
      out.push(
        insight(
          "stock.problems-down",
          "good",
          `Stock problems fell from ${whole(before)} to ${whole(now)} this week.`,
          "",
          { label: "Open low stock", href: "/inventory?view=low" },
          "Shown when low, out-of-stock and expiring items are down by 5 or more against 7 days ago.",
        ),
      );
    }
  }
  if (input.expiring && input.expiring.value > 0) {
    out.push(
      insight(
        "stock.expiring-value",
        "info",
        `${lkr(input.expiring.value)} of stock expires in the next 30 days.`,
        `${plural(input.expiring.batches, "batch", "batches")}, at cost.`,
        { label: "Plan expiries", href: "/inventory/batches?nearExpiryDays=30" },
        "The cost of every unit still on hand in batches that expire within 30 days.",
      ),
    );
  }
  if (input.dead && input.dead.value > 0) {
    out.push(
      insight(
        "stock.dead-value",
        "info",
        `Dead stock ties up ${lkr(input.dead.value)}.`,
        `${plural(input.dead.items, "item has", "items have")} had no sale in 90 days.`,
        {
          label: "Open stock health",
          href: `/reports?category=inventory&report=stock-health${input.scope === "branch" ? "&scope=branch" : ""}`,
        },
        "The cost of stock on hand for items with no sale in 90 days.",
      ),
    );
  }
  return sortInsights(out);
}

// ── Money today ───────────────────────────────────────────────────────────────────────────

function payablesDetail(nextSevenDays: number, cover: number | null): string {
  const parts: string[] = [];
  if (nextSevenDays > 0) parts.push(`${lkr(nextSevenDays)} more falls due this week`);
  if (cover != null && cover >= 1)
    parts.push(`about ${plural(Math.round(cover), "day", "days")} of takings in all`);
  if (parts.length === 0) return "";
  const text = parts.join(", ");
  return `${text[0].toUpperCase()}${text.slice(1)}.`;
}

export function moneyInsights(input: {
  payablesOverdue: number;
  payablesNextSevenDays: number;
  /** Average net sales a day over the last 7 full days. */
  averageDailySales: number;
  receivablesOver60: number;
  /** Customers behind the credit over 60 days; null without the list. */
  oldCredit: { customers: number; top: { name: string; amount: number } | null } | null;
  /** Credit's share of takings today and this month, 0 to 1; null without payments. */
  creditShare: { today: number; month: number; todayTotal: number } | null;
  /** Today's and the last 30 days' gross margin, 0 to 100; null without sales. */
  margin: { today: number | null; todayRevenue: number; last30: number | null } | null;
  canViewInvoices: boolean;
}): WidgetInsight[] {
  const out: WidgetInsight[] = [];
  const days = (amount: number) =>
    input.averageDailySales > 0 ? amount / input.averageDailySales : null;
  const invoiceAction = input.canViewInvoices
    ? {
        label: "Plan supplier payments",
        href: `/purchasing/invoices?status=${input.payablesOverdue > 0 ? "overdue" : "outstanding"}`,
      }
    : { label: "Open financial reports", href: "/reports?category=profitability" };
  if (input.payablesOverdue > 0) {
    const cover = days(input.payablesOverdue + input.payablesNextSevenDays);
    out.push(
      insight(
        "money.payables-overdue",
        "risk",
        `${lkr(input.payablesOverdue)} to suppliers is overdue.`,
        payablesDetail(input.payablesNextSevenDays, cover),
        invoiceAction,
        "Shown when a supplier invoice is past its due date and still unpaid.",
      ),
    );
  } else if (input.payablesNextSevenDays > 0) {
    const cover = days(input.payablesNextSevenDays);
    if (cover != null && cover >= 5) {
      out.push(
        insight(
          "money.payables-week",
          "attention",
          `${lkr(input.payablesNextSevenDays)} falls due to suppliers this week.`,
          `About ${plural(Math.round(cover), "day", "days")} of takings.`,
          invoiceAction,
          "Shown when supplier invoices due in the next 7 days come to 5 or more days of average takings.",
        ),
      );
    }
  }
  if (input.receivablesOver60 > 0) {
    const old = input.oldCredit;
    out.push(
      insight(
        "money.old-credit",
        "attention",
        `${lkr(input.receivablesOver60)} has been owed for over 60 days.`,
        old && old.customers > 0
          ? old.top && old.customers > 1
            ? `${plural(old.customers, "customer", "customers")}. ${old.top.name} owes the most, ${lkr(old.top.amount)}.`
            : old.top
              ? `All of it by ${old.top.name}.`
              : `${plural(old.customers, "customer", "customers")}.`
          : "",
        { label: "Open credit owed", href: "/reports?category=loyalty&report=receivables-ageing" },
        "Shown when a credit sale is more than 60 days old and still unpaid.",
      ),
    );
  }
  const share = input.creditShare;
  if (share && share.todayTotal > 0 && share.today > 0 && share.today - share.month >= 0.05) {
    out.push(
      insight(
        "money.credit-share",
        "info",
        `Credit sales are ${pct(share.today)} of today's takings.`,
        `Up from ${pct(share.month)} across this month.`,
        { label: "View credit customers", href: "/customers?status=owes" },
        "Shown when today's share of sales on credit is 5 points or more above this month's.",
      ),
    );
  }
  const margin = input.margin;
  if (
    margin &&
    margin.today != null &&
    margin.last30 != null &&
    margin.todayRevenue >= 10_000 &&
    margin.today <= margin.last30 - 4
  ) {
    out.push(
      insight(
        "money.margin-low",
        "attention",
        `Margin is ${margin.today.toFixed(1)}% today.`,
        `Against ${margin.last30.toFixed(1)}% over the last 30 days.`,
        { label: "Open margin report", href: "/reports?category=profitability&report=gross-profit" },
        "Shown when today's gross margin is 4 points or more below the 30-day margin, once today's sales reach LKR 10,000.",
      ),
    );
  }
  return sortInsights(out);
}

// ── Branch performance ────────────────────────────────────────────────────────────────────

export function branchInsights(input: {
  rows: Array<{ id: string; name: string; monthSales: number; target: number | null }>;
  /** Share of the month gone, 0 to 1. */
  elapsed: number;
  monthLabel: string;
  canSetTargets: boolean;
  /** Branches whose newest counter check-in is older than 2 hours, in opening hours. */
  silent: Array<{ name: string; hours: number }>;
  transfers: { count: number; receiver: string; donor: string } | null;
}): WidgetInsight[] {
  const out: WidgetInsight[] = [];
  const reportHref = "/reports?category=sales&report=branch-sales&days=30";
  if (input.elapsed >= 0.15) {
    const behind = input.rows
      .filter((row) => row.target != null && row.target > 0)
      .map((row) => ({ ...row, share: row.monthSales / row.target! }))
      .filter((row) => input.elapsed - row.share >= 0.1)
      .sort((a, b) => a.share / input.elapsed - b.share / input.elapsed);
    const worst = behind[0];
    if (worst) {
      out.push(
        insight(
          `branches.behind.${worst.id}`,
          "risk",
          `${worst.name} is at ${pct(worst.share)} of its ${input.monthLabel} target with ${pct(input.elapsed)} of the month gone.`,
          `At this pace it ends near ${pct(worst.share / input.elapsed)}.${behind.length > 1 ? ` ${plural(behind.length - 1, "other branch is", "other branches are")} behind too.` : ""}`,
          { label: "Open branch sales", href: reportHref },
          "Shown when a branch is 10 points or more behind the share of the month gone.",
        ),
      );
    }
  }
  const noTarget = input.rows.filter((row) => row.target == null || row.target <= 0);
  if (noTarget.length > 0 && input.canSetTargets) {
    out.push(
      insight(
        "branches.no-target",
        "attention",
        noTarget.length === 1
          ? `${noTarget[0].name} has no target for ${input.monthLabel}.`
          : `${whole(noTarget.length)} branches have no target for ${input.monthLabel}.`,
        "Without one, the dashboard can't tell whether they are on track.",
        { label: "Set targets", href: "/settings/branches#targets" },
        "Shown when a branch has no sales target for this month.",
      ),
    );
  }
  const silent = [...input.silent].sort((a, b) => b.hours - a.hours)[0];
  if (silent) {
    out.push(
      insight(
        "branches.counters-silent",
        "attention",
        `${silent.name}'s counters haven't checked in for ${plural(silent.hours, "hour", "hours")}.`,
        "Sales made there may not be showing yet.",
        { label: "Open counters", href: "/settings/counters" },
        "Shown when no counter at a branch has checked in for 2 hours during the day.",
      ),
    );
  }
  if (input.transfers && input.transfers.count > 0) {
    const t = input.transfers;
    out.push(
      insight(
        "branches.transfers",
        "info",
        t.count === 1
          ? `1 item short at ${t.receiver} is spare at ${t.donor}.`
          : `${whole(t.count)} items short at ${t.receiver} are spare at ${t.donor}.`,
        "A transfer is quicker and cheaper than a new order.",
        { label: "Request a transfer", href: "/transfers?action=create" },
        "Shown when a branch is below the reorder level of an item another branch holds well beyond its own.",
      ),
    );
  }
  return sortInsights(out);
}

// ── Counters, deliveries ──────────────────────────────────────────────────────────────────

export function counterInsights(input: {
  unsent: { sales: number; totalMinor: number; counters: number; oldestMinutes: number } | null;
  /** Shifts closed in the last 24 hours with a cash difference. */
  shortShifts: Array<{ shiftNumber: string; varianceMinor: number }>;
}): WidgetInsight[] {
  const out: WidgetInsight[] = [];
  const u = input.unsent;
  if (u && u.sales > 0 && u.oldestMinutes >= 30) {
    out.push(
      insight(
        "counters.unsent",
        "risk",
        `${plural(u.sales, "sale", "sales")} worth ${lkr(u.totalMinor / 100)} haven't reached the server.`,
        `From ${plural(u.counters, "counter", "counters")}, the oldest waiting ${plural(u.oldestMinutes, "minute", "minutes")}.`,
        { label: "Open counters", href: "/settings/counters" },
        "Shown when a counter reports sales it has not sent for 30 minutes or more.",
      ),
    );
  }
  const worst = [...input.shortShifts].sort(
    (a, b) => Math.abs(b.varianceMinor) - Math.abs(a.varianceMinor),
  )[0];
  if (worst) {
    const amount = lkr(Math.abs(worst.varianceMinor) / 100);
    out.push(
      insight(
        `counters.variance.${worst.shiftNumber}`,
        "attention",
        `Shift ${worst.shiftNumber} closed ${amount} ${worst.varianceMinor < 0 ? "short" : "over"}.`,
        input.shortShifts.length > 1
          ? `${plural(input.shortShifts.length - 1, "other shift", "other shifts")} also had a cash difference.`
          : "",
        { label: "Review shifts", href: "/reports?category=sales&report=shift-cash" },
        "Shown when a shift closed in the last 24 hours with counted cash different from expected.",
      ),
    );
  }
  return sortInsights(out);
}

export function deliveryInsights(input: {
  late: Array<{ supplier: string; daysLate: number }>;
}): WidgetInsight[] {
  if (input.late.length === 0) return [];
  const oldest = [...input.late].sort((a, b) => b.daysLate - a.daysLate)[0];
  return [
    insight(
      "deliveries.late",
      "attention",
      input.late.length === 1
        ? "1 delivery is late."
        : `${whole(input.late.length)} deliveries are late.`,
      `The oldest, from ${oldest.supplier}, is ${plural(oldest.daysLate, "day", "days")} past its expected date.`,
      { label: "Open late orders", href: "/purchasing?status=overdue" },
      "Shown when an issued order is past its expected delivery date.",
    ),
  ];
}
