import { DISPLAY_LOCALE, type WidgetInsight, type WidgetInsightTone } from "@pharmaceylon/shared";
import { formatMoney } from "@/lib/money";

/**
 * Widget insights for gallery cards (Dec 20 review): notes each card works out from the figures it
 * already shows, so most widgets in the gallery get a note without another trip to the server.
 * The rules here only read what the card has; the eight core widgets get theirs from the API.
 * Each function returns its notes most urgent first, and an empty list when there's nothing to say.
 */

const TONE_ORDER: Record<WidgetInsightTone, number> = { risk: 0, attention: 1, info: 2, good: 3 };

function note(
  id: string,
  tone: WidgetInsightTone,
  headline: string,
  detail: string,
  action: { label: string; href: string },
): WidgetInsight {
  return { id, tone, headline, detail, action, why: "" };
}

const sorted = (list: WidgetInsight[]) =>
  [...list].sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone]);

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// ── How customers paid ─────────────────────────────────────────────────────────────────────

/** Credit sales are money not yet in hand; a lot of cash is worth a banking reminder. */
export function paymentMixInsights(
  shares: ReadonlyArray<{ label: string; value: number; pct: number }>,
  period: string,
): WidgetInsight[] {
  const out: WidgetInsight[] = [];
  const when = period.toLowerCase();
  const credit = shares.find((s) => /credit|account/i.test(s.label));
  if (credit && credit.pct >= 20) {
    out.push(
      note(
        "payment-mix.credit",
        "attention",
        `${Math.round(credit.pct)}% of payments ${when} were on credit.`,
        `${formatMoney(credit.value)} is still to be collected from customers.`,
        { label: "Customer balances", href: "/reports?category=loyalty&report=receivables-ageing" },
      ),
    );
  }
  const cash = shares.find((s) => /cash/i.test(s.label));
  if (cash && cash.pct >= 70) {
    out.push(
      note(
        "payment-mix.cash",
        "info",
        `${Math.round(cash.pct)}% of payments ${when} were cash.`,
        `${formatMoney(cash.value)} in cash, worth banking before the day ends.`,
        { label: "Shift cash", href: "/reports?category=sales&report=shift-cash" },
      ),
    );
  }
  return sorted(out);
}

// ── Cashier performance ────────────────────────────────────────────────────────────────────

const CASHIER_REPORT = { label: "Cashier report", href: "/reports?category=sales&report=cashier-performance" };

/** One person carrying the counter, or a cashier whose sales are much smaller than the rest. */
export function cashierInsights(
  rows: ReadonlyArray<{ name: string; sales: number; transactions: number }>,
): WidgetInsight[] {
  const active = rows.filter((row) => row.transactions > 0);
  if (active.length < 2) return [];
  const out: WidgetInsight[] = [];
  const total = active.reduce((sum, row) => sum + row.sales, 0);
  const top = [...active].sort((a, b) => b.sales - a.sales)[0];
  const share = pct(top.sales, total);
  if (share >= 60) {
    out.push(
      note(
        "cashiers.one-carries",
        "info",
        `${top.name} took ${share}% of today's sales.`,
        `${plural(active.length, "cashier has", "cashiers have")} served customers today.`,
        CASHIER_REPORT,
      ),
    );
  }
  const average = (row: { sales: number; transactions: number }) => row.sales / row.transactions;
  const others = (row: (typeof active)[number]) => {
    const rest = active.filter((other) => other !== row);
    const sales = rest.reduce((sum, other) => sum + other.sales, 0);
    const count = rest.reduce((sum, other) => sum + other.transactions, 0);
    return count > 0 ? sales / count : 0;
  };
  const small = active.find(
    (row) => row.transactions >= 5 && others(row) > 0 && average(row) <= others(row) * 0.5,
  );
  if (small) {
    out.push(
      note(
        "cashiers.small-sales",
        "info",
        `${small.name}'s sales average ${formatMoney(average(small))}, half the others' or less.`,
        `The others average ${formatMoney(others(small))} a sale today.`,
        CASHIER_REPORT,
      ),
    );
  }
  return sorted(out);
}

// ── Top products today ─────────────────────────────────────────────────────────────────────

/** A product far ahead of the rest is worth a stock check before it runs out. */
export function topProductsInsights(
  products: ReadonlyArray<{ id: string; name: string; qty: number }>,
): WidgetInsight[] {
  if (products.length < 2) return [];
  const [first, second] = [...products].sort((a, b) => b.qty - a.qty);
  if (first.qty < 5 || first.qty < second.qty * 2) return [];
  return [
    note(
      "top-products.leader",
      "info",
      `${first.name} is selling fastest today, ${first.qty} sold.`,
      `That is at least twice the next product (${second.qty} sold). Check there's enough on the shelf.`,
      { label: "Check stock", href: `/products/${first.id}` },
    ),
  ];
}

// ── Receiving & transfers ──────────────────────────────────────────────────────────────────

export function receivingInsights(input: {
  overdue: number;
  dueToday: number;
  transfersOnTheWay: number;
  canViewPurchasing: boolean;
}): WidgetInsight[] {
  const out: WidgetInsight[] = [];
  if (input.canViewPurchasing && input.overdue > 0) {
    out.push(
      note(
        "receiving.overdue",
        "attention",
        `${plural(input.overdue, "delivery is", "deliveries are")} past the expected date.`,
        "A call to the supplier can confirm when it will arrive.",
        { label: "Overdue orders", href: "/purchasing?status=overdue" },
      ),
    );
  }
  if (input.canViewPurchasing && input.dueToday > 0) {
    out.push(
      note(
        "receiving.today",
        "info",
        `${plural(input.dueToday, "delivery is", "deliveries are")} expected today.`,
        "Someone will need to receive and check it at the counter.",
        { label: "Due today", href: "/purchasing?status=receivable&expected=today" },
      ),
    );
  }
  if (input.transfersOnTheWay > 0) {
    out.push(
      note(
        "receiving.transfers",
        "info",
        `${plural(input.transfersOnTheWay, "transfer is", "transfers are")} on the way.`,
        "Receive each one when it arrives so both branches' stock stays right.",
        { label: "See transfers", href: "/transfers" },
      ),
    );
  }
  return sorted(out);
}

// ── Rewards programme ──────────────────────────────────────────────────────────────────────

const LOYALTY_REPORT = { label: "Loyalty report", href: "/reports?category=loyalty&report=loyalty" };

export function loyaltyInsights(report: {
  members: { active: number; joined: number };
  lapsing: { total: number; days: number };
  expiringSoon: { points: number; members: number; days: number };
}): WidgetInsight[] {
  const out: WidgetInsight[] = [];
  if (report.expiringSoon.points > 0) {
    out.push(
      note(
        "loyalty.expiring",
        "attention",
        `${plural(report.expiringSoon.members, "member's", "members'")} points expire in ${report.expiringSoon.days} days.`,
        `${report.expiringSoon.points.toLocaleString(DISPLAY_LOCALE)} points in all. A reminder may bring them back to spend them.`,
        LOYALTY_REPORT,
      ),
    );
  }
  if (report.lapsing.total > 0) {
    out.push(
      note(
        "loyalty.lapsing",
        "info",
        `${plural(report.lapsing.total, "member hasn't", "members haven't")} bought anything in ${report.lapsing.days} days.`,
        "They may be buying elsewhere.",
        LOYALTY_REPORT,
      ),
    );
  }
  if (report.members.joined > 0) {
    out.push(
      note(
        "loyalty.joined",
        "good",
        `${plural(report.members.joined, "new member", "new members")} joined in the last 30 days.`,
        `${report.members.active.toLocaleString(DISPLAY_LOCALE)} members in all.`,
        LOYALTY_REPORT,
      ),
    );
  }
  return sorted(out);
}

// ── All branches · revenue ─────────────────────────────────────────────────────────────────

const BRANCH_SALES = { label: "Branch sales", href: "/reports?category=sales&report=branch-sales" };

export function branchRevenueInsights(
  rows: ReadonlyArray<{ name: string; monthSales: number }>,
): WidgetInsight[] {
  if (rows.length < 2) return [];
  const out: WidgetInsight[] = [];
  const total = rows.reduce((sum, row) => sum + row.monthSales, 0);
  const silent = rows.filter((row) => row.monthSales <= 0);
  if (total > 0 && silent.length > 0) {
    out.push(
      note(
        "branch-revenue.silent",
        "attention",
        silent.length === 1
          ? `${silent[0].name} has no sales this month.`
          : `${silent.length} branches have no sales this month.`,
        "Check the branch is open and its counters are sending sales.",
        BRANCH_SALES,
      ),
    );
  }
  const top = [...rows].sort((a, b) => b.monthSales - a.monthSales)[0];
  const share = pct(top.monthSales, total);
  if (total > 0 && share >= 60 && silent.length === 0) {
    out.push(
      note(
        "branch-revenue.leader",
        "info",
        `${top.name} brings in ${share}% of this month's sales.`,
        `Across ${rows.length} branches.`,
        BRANCH_SALES,
      ),
    );
  }
  return sorted(out);
}

// ── Supplier payments ──────────────────────────────────────────────────────────────────────

export function supplierPaymentInsights(input: {
  overdue: number;
  nextSevenDays: number;
  canViewInvoices: boolean;
}): WidgetInsight[] {
  const action = input.canViewInvoices
    ? { label: "Pay invoices", href: "/purchasing/invoices" }
    : { label: "Spend by supplier", href: "/reports?category=purchasing&report=supplier-spend" };
  const out: WidgetInsight[] = [];
  if (input.overdue > 0) {
    out.push(
      note(
        "supplier-payments.overdue",
        "risk",
        `${formatMoney(input.overdue)} of supplier invoices are overdue.`,
        "Paying or agreeing a date keeps supplies coming.",
        action,
      ),
    );
  }
  if (input.nextSevenDays > 0) {
    out.push(
      note(
        "supplier-payments.week",
        "attention",
        `${formatMoney(input.nextSevenDays)} falls due in the next 7 days.`,
        "Worth planning cash for before the dates arrive.",
        action,
      ),
    );
  }
  return sorted(out);
}

// ── Branch sales vs target ─────────────────────────────────────────────────────────────────

export function salesTargetInsights(
  rows: ReadonlyArray<{ name: string; achievementPct: number | null; targetAmount: number | null }>,
  expectedPct: number,
): WidgetInsight[] {
  const withTarget = rows.filter((row) => row.targetAmount != null && row.achievementPct != null);
  if (!withTarget.length || expectedPct < 15) return [];
  const behind = withTarget
    .filter((row) => row.achievementPct! < expectedPct - 10)
    .sort((a, b) => a.achievementPct! - b.achievementPct!);
  if (behind.length) {
    const worst = behind[0];
    return [
      note(
        "sales-target.behind",
        worst.achievementPct! < expectedPct - 25 ? "risk" : "attention",
        `${worst.name} is at ${Math.round(worst.achievementPct!)}% of its target, with ${Math.round(expectedPct)}% of the month gone.`,
        behind.length > 1 ? `${behind.length} branches are behind their month pace.` : "",
        BRANCH_SALES,
      ),
    ];
  }
  return [
    note(
      "sales-target.on-pace",
      "good",
      withTarget.length === 1
        ? `${withTarget[0].name} is on pace for its monthly target.`
        : `All ${withTarget.length} branches are on pace for their targets.`,
      "",
      BRANCH_SALES,
    ),
  ];
}

// ── Waiting at the counter ─────────────────────────────────────────────────────────────────

export function counterWaitingInsights(
  items: ReadonlyArray<{ createdAt: string }>,
  now = new Date(),
): WidgetInsight[] {
  const ages = items
    .map((item) => (now.getTime() - new Date(item.createdAt).getTime()) / 86_400_000)
    .filter((days) => Number.isFinite(days));
  const oldest = Math.floor(Math.max(0, ...ages));
  if (oldest < 1) return [];
  return [
    note(
      "counter-waiting.old",
      oldest >= 3 ? "risk" : "attention",
      `The oldest counter job has waited ${plural(oldest, "day", "days")}.`,
      "Someone at the counter needs to finish it in PharmaCeylon POS.",
      { label: "Today's priorities", href: "/dashboard?work=branch" },
    ),
  ];
}

// ── Footfall ───────────────────────────────────────────────────────────────────────────────

/** Visits so far against the usual for the same hours. */
export function footfallInsights(input: {
  values: ReadonlyArray<number | null>;
  reference: ReadonlyArray<number>;
  referenceLabel: string;
  unit: string;
}): WidgetInsight[] {
  let actual = 0;
  let usual = 0;
  input.values.forEach((value, i) => {
    if (value == null) return;
    actual += value;
    usual += input.reference[i] ?? 0;
  });
  if (usual < 10) return [];
  const change = Math.round(((actual - usual) / usual) * 100);
  const action = { label: "Sales report", href: "/reports?category=sales&report=sales-summary" };
  const detail = `${actual} so far, against about ${Math.round(usual)} (${input.referenceLabel}).`;
  if (change <= -25) {
    return [
      note(
        "footfall.quiet",
        "attention",
        `${Math.abs(change)}% fewer ${input.unit} than usual for these hours.`,
        detail,
        action,
      ),
    ];
  }
  if (change >= 25) {
    return [
      note(
        "footfall.busy",
        "good",
        `${change}% more ${input.unit} than usual for these hours.`,
        `${detail} Check the counter has enough people.`,
        action,
      ),
    ];
  }
  return [];
}

// ── Business overview ──────────────────────────────────────────────────────────────────────

/** Ordering more than is being sold ties cash up in stock. */
export function businessOverviewInsights(input: {
  revenue: number;
  purchases: number;
  periodLabel: string;
}): WidgetInsight[] {
  if (input.revenue <= 0 || input.purchases <= input.revenue) return [];
  return [
    note(
      "business-overview.buying-more",
      "attention",
      `Purchases are ahead of sales ${input.periodLabel.toLowerCase()}.`,
      `${formatMoney(input.purchases)} ordered against ${formatMoney(input.revenue)} sold.`,
      { label: "Purchase summary", href: "/reports?category=purchasing&report=purchase-summary" },
    ),
  ];
}

// ── Compare branches ───────────────────────────────────────────────────────────────────────

export function compareBranchesInsights(
  branches: ReadonlyArray<{ name: string; total: number; previousTotal: number }>,
  days: number,
): WidgetInsight[] {
  const changes = branches
    .filter((branch) => branch.previousTotal > 0)
    .map((branch) => ({
      ...branch,
      change: Math.round(((branch.total - branch.previousTotal) / branch.previousTotal) * 100),
    }));
  const action = BRANCH_SALES;
  const down = changes.filter((branch) => branch.change <= -20).sort((a, b) => a.change - b.change)[0];
  if (down) {
    return [
      note(
        "compare-branches.down",
        "attention",
        `${down.name} sold ${Math.abs(down.change)}% less than the ${days} days before.`,
        `${formatMoney(down.total)} against ${formatMoney(down.previousTotal)}.`,
        action,
      ),
    ];
  }
  const up = changes.filter((branch) => branch.change >= 20).sort((a, b) => b.change - a.change)[0];
  if (up) {
    return [
      note(
        "compare-branches.up",
        "good",
        `${up.name} sold ${up.change}% more than the ${days} days before.`,
        `${formatMoney(up.total)} against ${formatMoney(up.previousTotal)}.`,
        action,
      ),
    ];
  }
  return [];
}

// ── Top suppliers ──────────────────────────────────────────────────────────────────────────

export function topSuppliersInsights(input: {
  suppliers: ReadonlyArray<{ name: string; outstanding: number }>;
  totalOutstanding: number;
  totalOverduePos: number;
}): WidgetInsight[] {
  const out: WidgetInsight[] = [];
  if (input.totalOverduePos > 0) {
    out.push(
      note(
        "top-suppliers.overdue-orders",
        "attention",
        `${plural(input.totalOverduePos, "purchase order is", "purchase orders are")} past the expected date.`,
        "A call to the supplier can confirm when it will arrive.",
        { label: "Overdue orders", href: "/purchasing?status=overdue" },
      ),
    );
  }
  const top = [...input.suppliers].sort((a, b) => b.outstanding - a.outstanding)[0];
  const share = top ? pct(top.outstanding, input.totalOutstanding) : 0;
  if (top && input.suppliers.length > 1 && share >= 50) {
    out.push(
      note(
        "top-suppliers.one-owed",
        "info",
        `${top.name} is owed ${share}% of what you owe suppliers.`,
        `${formatMoney(top.outstanding)} of ${formatMoney(input.totalOutstanding)}.`,
        { label: "Supplier performance", href: "/reports?category=purchasing&report=supplier-performance" },
      ),
    );
  }
  return sorted(out);
}

// ── Customer breakdown ─────────────────────────────────────────────────────────────────────

export function customerBreakdownInsights(activity: {
  total: number;
  newCustomers: number;
  walkIn: number;
}): WidgetInsight[] {
  const out: WidgetInsight[] = [];
  const walkInShare = pct(activity.walkIn, activity.total);
  if (activity.total >= 10 && walkInShare >= 80) {
    out.push(
      note(
        "customers.walk-ins",
        "info",
        `${walkInShare}% of today's visits were walk-ins.`,
        "Taking their mobile number at the counter lets them join the rewards programme.",
        { label: "View customers", href: "/customers" },
      ),
    );
  }
  if (activity.newCustomers >= 5) {
    out.push(
      note(
        "customers.new",
        "good",
        `${activity.newCustomers} new customers today.`,
        `Out of ${activity.total} visits.`,
        { label: "View customers", href: "/customers" },
      ),
    );
  }
  return sorted(out);
}
