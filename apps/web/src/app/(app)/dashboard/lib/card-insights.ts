import { DISPLAY_LOCALE, type WidgetInsight, type WidgetInsightTone } from "@pharmaceylon/shared";
import { formatMoney } from "@/lib/money";
import { reportDaysFor } from "./dashboard-links";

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
  // The report opens on the range nearest the card's period (Dec 21).
  const days = /month/i.test(period) ? 30 : 7;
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
        { label: "Shift cash", href: `/reports?category=sales&report=shift-cash&days=${days}` },
      ),
    );
  }
  // The card's old "Cash leads" line, as a note (Dec 20 review).
  const leader = [...shares].sort((a, b) => b.value - a.value)[0];
  if (leader && !out.length) {
    out.push(
      note(
        "payment-mix.leader",
        "info",
        `${leader.label} leads with ${Math.round(leader.pct)}% of ${when === "today" ? "today's" : `${when}'s`} payments.`,
        `${formatMoney(leader.value)} paid by ${leader.label.toLowerCase()}.`,
        { label: "Payment methods", href: `/reports?category=sales&report=payment-methods&days=${days}` },
      ),
    );
  }
  return sorted(out);
}

// ── Cashier performance ────────────────────────────────────────────────────────────────────

const CASHIER_REPORT = { label: "Cashier report", href: "/reports?category=sales&report=cashier-performance&days=7" };

/** One person carrying the counter, or a cashier whose sales are much smaller than the rest. */
export function cashierInsights(
  rows: ReadonlyArray<{ name: string; sales: number; transactions: number }>,
): WidgetInsight[] {
  const active = rows.filter((row) => row.transactions > 0);
  // Dec 21 review: an empty card still says where things stand.
  if (!active.length)
    return [note("cashiers.none", "info", "No counter sales yet today.", "", CASHIER_REPORT)];
  const out: WidgetInsight[] = [];
  const total = active.reduce((sum, row) => sum + row.sales, 0);
  const top = [...active].sort((a, b) => b.sales - a.sales)[0];
  const share = pct(top.sales, total);
  if (active.length >= 2 && share >= 60) {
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
  if (!out.length) {
    out.push(
      note(
        "cashiers.top",
        "info",
        `${top.name} leads today with ${formatMoney(top.sales)} from ${plural(top.transactions, "sale", "sales")}.`,
        `${plural(active.length, "cashier has", "cashiers have")} served customers today.`,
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
  if (!products.length) return [];
  const [first, second] = [...products].sort((a, b) => b.qty - a.qty);
  if (second && first.qty >= 5 && first.qty >= second.qty * 2) {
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
  return [
    note(
      "top-products.top",
      "info",
      `${first.name} leads today with ${first.qty} sold.`,
      second ? `${second.name} is next with ${second.qty}.` : "",
      { label: "Open product", href: `/products/${first.id}` },
    ),
  ];
}

// ── Receiving & transfers ──────────────────────────────────────────────────────────────────

export function receivingInsights(input: {
  overdue: number;
  dueToday: number;
  awaiting?: number;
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
        { label: "See transfers", href: "/transfers?status=in_transit" },
      ),
    );
  }
  // The card's old "awaiting receipt" count, as a note (Dec 20 review).
  if (!out.length && input.canViewPurchasing && (input.awaiting ?? 0) > 0) {
    out.push(
      note(
        "receiving.awaiting",
        "good",
        `${plural(input.awaiting!, "order is", "orders are")} on the way, and none is late.`,
        "",
        { label: "Awaiting receipt", href: "/purchasing?status=receivable" },
      ),
    );
  }
  return sorted(out);
}

// ── Rewards programme ──────────────────────────────────────────────────────────────────────

const LOYALTY_REPORT = { label: "Rewards report", href: "/reports?category=loyalty&report=loyalty" };

export function loyaltyInsights(report: {
  members: { active: number; joined: number };
  lapsing: { total: number; days: number };
  expiringSoon: { points: number; members: number; days: number };
}): WidgetInsight[] {
  const out: WidgetInsight[] = [];
  // Dec 21 review: a programme nobody has joined yet gets a note too.
  if (report.members.active === 0) {
    return [
      note(
        "loyalty.empty",
        "attention",
        "No customer has joined the rewards programme yet.",
        "Offer it at the counter when a customer pays.",
        { label: "Rewards settings", href: "/settings/loyalty" },
      ),
    ];
  }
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

const BRANCH_SALES = { label: "Branch sales", href: "/reports?category=sales&report=branch-sales&days=30" };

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
  if (total > 0) {
    out.push(
      note(
        "branch-revenue.leader",
        "info",
        `${top.name} brings in ${pct(top.monthSales, total)}% of this month's sales.`,
        `${formatMoney(top.monthSales)} of ${formatMoney(total)} across ${rows.length} branches.`,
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
  outstanding?: number;
  canViewInvoices: boolean;
}): WidgetInsight[] {
  const action = input.canViewInvoices
    ? {
        label: "Pay invoices",
        href: `/purchasing/invoices?status=${input.overdue > 0 ? "overdue" : "outstanding"}`,
      }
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
  if (!out.length && (input.outstanding ?? 0) > 0) {
    out.push(
      note(
        "supplier-payments.on-time",
        "good",
        "No supplier invoice is overdue or due this week.",
        `${formatMoney(input.outstanding!)} is owed in all, due later.`,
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
  if (!withTarget.length) return [];
  if (expectedPct < 15) {
    const best = [...withTarget].sort((a, b) => b.achievementPct! - a.achievementPct!)[0];
    return [
      note(
        "sales-target.early",
        "info",
        `${best.name} is at ${Math.round(best.achievementPct!)}% of its monthly target so far.`,
        "It's early in the month, so the pace isn't judged yet.",
        BRANCH_SALES,
      ),
    ];
  }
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
  if (!items.length) return [];
  const action = { label: "Today's priorities", href: "/dashboard?work=branch&filter=counter" };
  const ages = items
    .map((item) => (now.getTime() - new Date(item.createdAt).getTime()) / 86_400_000)
    .filter((days) => Number.isFinite(days));
  const oldest = Math.floor(Math.max(0, ...ages));
  if (oldest >= 1) {
    return [
      note(
        "counter-waiting.old",
        oldest >= 3 ? "risk" : "attention",
        `The oldest counter job has waited ${plural(oldest, "day", "days")}.`,
        "Someone at the counter needs to finish it in PharmaCeylon POS.",
        action,
      ),
    ];
  }
  // The card's old "jobs wait" line, as a note (Dec 20 review).
  return [
    note(
      "counter-waiting.count",
      "info",
      `${plural(items.length, "job waits", "jobs wait")} for someone at the counter.`,
      "Each one is done in PharmaCeylon POS.",
      action,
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
  totalSoFar?: number;
  peakLabel?: string | null;
}): WidgetInsight[] {
  let actual = 0;
  let usual = 0;
  input.values.forEach((value, i) => {
    if (value == null) return;
    actual += value;
    usual += input.reference[i] ?? 0;
  });
  const action = { label: "Sales report", href: "/reports?category=sales&report=sales-summary&days=7" };
  if (usual >= 10) {
    const change = Math.round(((actual - usual) / usual) * 100);
    const detail = `${actual} so far, against about ${Math.round(usual)} (${input.referenceLabel}).`;
    if (change <= -25) {
      return [
        note("footfall.quiet", "attention", `${Math.abs(change)}% fewer ${input.unit} than usual for these hours.`, detail, action),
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
  }
  // The card's old "Peak" and "so far" line, as a note (Dec 20 review).
  if ((input.totalSoFar ?? 0) > 0) {
    return [
      note(
        "footfall.so-far",
        "info",
        input.peakLabel
          ? `${input.totalSoFar} ${input.unit} so far, busiest at ${input.peakLabel}.`
          : `${input.totalSoFar} ${input.unit} so far today.`,
        "",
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
  const when = input.periodLabel.toLowerCase();
  const days = reportDaysFor(input.periodLabel);
  const action = {
    label: "Purchase summary",
    href: `/reports?category=purchasing&report=purchase-summary&days=${days}`,
  };
  if (input.revenue <= 0) return [];
  if (input.purchases > input.revenue) {
    return [
      note(
        "business-overview.buying-more",
        "attention",
        `Purchases are ahead of sales ${when}.`,
        `${formatMoney(input.purchases)} ordered against ${formatMoney(input.revenue)} sold.`,
        action,
      ),
    ];
  }
  return [
    note(
      "business-overview.gap",
      "info",
      `Sales are ${formatMoney(input.revenue - input.purchases)} ahead of purchases ${when}.`,
      `${formatMoney(input.revenue)} sold against ${formatMoney(input.purchases)} ordered.`,
      { label: "Sales report", href: `/reports?category=sales&report=sales-summary&days=${days}` },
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
  const action = {
    ...BRANCH_SALES,
    href: `/reports?category=sales&report=branch-sales&days=${reportDaysFor(days)}`,
  };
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
  // The card's old leader line, as a note (Dec 20 review).
  const leader = [...branches].sort((a, b) => b.total - a.total)[0];
  if (!leader || leader.total <= 0) return [];
  const change = changes.find((branch) => branch.name === leader.name)?.change;
  return [
    note(
      "compare-branches.leader",
      "info",
      `${leader.name} leads with ${formatMoney(leader.total)} over ${days} days.`,
      change == null
        ? `First of ${branches.length} branches.`
        : `${change >= 0 ? "Up" : "Down"} ${Math.abs(change)}% on the ${days} days before; first of ${branches.length} branches.`,
      action,
    ),
  ];
}

// ── Top suppliers ──────────────────────────────────────────────────────────────────────────

export function topSuppliersInsights(input: {
  suppliers: ReadonlyArray<{ name: string; outstanding: number }>;
  totalOutstanding: number;
  totalSuppliers?: number;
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
  const performance = { label: "Supplier performance", href: "/reports?category=purchasing&report=supplier-performance" };
  if (top && input.suppliers.length > 1 && share >= 50) {
    out.push(
      note(
        "top-suppliers.one-owed",
        "info",
        `${top.name} is owed ${share}% of what you owe suppliers.`,
        `${formatMoney(top.outstanding)} of ${formatMoney(input.totalOutstanding)}.`,
        performance,
      ),
    );
  }
  // The card's old total line, as a note (Dec 20 review).
  if (!out.length && input.totalOutstanding > 0) {
    const count = input.totalSuppliers ?? input.suppliers.length;
    out.push(
      note(
        "top-suppliers.total",
        "info",
        `You owe ${formatMoney(input.totalOutstanding)} across ${plural(count, "supplier", "suppliers")}.`,
        top ? `${top.name} is owed the most, ${formatMoney(top.outstanding)}.` : "",
        performance,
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
  const action = { label: "View customers", href: "/customers" };
  const walkInShare = pct(activity.walkIn, activity.total);
  if (activity.total >= 10 && walkInShare >= 80) {
    out.push(
      note(
        "customers.walk-ins",
        "info",
        `${walkInShare}% of today's visits were walk-ins.`,
        "Taking their mobile number at the counter lets them join the rewards programme.",
        action,
      ),
    );
  }
  if (activity.newCustomers >= 5) {
    out.push(note("customers.new", "good", `${activity.newCustomers} new customers today.`, `Out of ${activity.total} visits.`, action));
  }
  if (!out.length && activity.total > 0) {
    out.push(
      note(
        "customers.registered",
        "info",
        `${100 - walkInShare}% of today's ${plural(activity.total, "visit was", "visits were")} from registered customers.`,
        activity.newCustomers ? `${plural(activity.newCustomers, "new customer", "new customers")} today.` : "",
        action,
      ),
    );
  }
  return sorted(out);
}

// ── All branches cards (Dec 21) ───────────────────────────────────────────────────────────

type Named = { name: string };

/** Which branch is most short of stock, so the owner knows where to look first. */
export function branchStockInsights(
  rows: ReadonlyArray<Named & { out: number; low: number }>,
): WidgetInsight[] {
  if (!rows.length) return [];
  const action = { label: "Stock health", href: "/reports?category=inventory&report=stock-health" };
  const totalOut = rows.reduce((n, row) => n + row.out, 0);
  const worst = [...rows].sort((a, b) => b.out - a.out || b.low - a.low)[0]!;
  if (worst.out > 0) {
    return [
      note(
        "branches-stock.out",
        worst.out >= 10 ? "risk" : "attention",
        `${worst.name} has ${plural(worst.out, "item", "items")} out of stock.`,
        rows.length > 1
          ? `${plural(totalOut, "item is", "items are")} out across ${plural(rows.length, "branch", "branches")}.`
          : "",
        action,
      ),
    ];
  }
  const low = [...rows].sort((a, b) => b.low - a.low)[0]!;
  if (low.low > 0) {
    return [
      note(
        "branches-stock.low",
        "info",
        `Nothing is out of stock. ${low.name} has the most running low, ${low.low}.`,
        "Ordering now keeps the shelves full.",
        action,
      ),
    ];
  }
  return [note("branches-stock.clear", "good", "No branch is short of stock.", "", action)];
}

/** Which branch has fallen behind on its work today. */
export function branchWorkInsights(rows: ReadonlyArray<Named & { overdue: number }>): WidgetInsight[] {
  if (!rows.length) return [];
  const action = { label: "Open overdue tasks", href: "/dashboard?work=branches&filter=overdue" };
  const total = rows.reduce((n, row) => n + row.overdue, 0);
  const worst = [...rows].sort((a, b) => b.overdue - a.overdue)[0]!;
  if (worst.overdue === 0) {
    return [note("branches-work.clear", "good", "No branch has overdue work.", "", action)];
  }
  return [
    note(
      "branches-work.behind",
      worst.overdue >= 5 ? "risk" : "attention",
      `${worst.name} has ${plural(worst.overdue, "overdue task", "overdue tasks")}.`,
      worst.overdue < total ? `${total} overdue across your branches.` : "Every overdue task is at this branch.",
      action,
    ),
  ];
}

/** Where today's customers went, and a branch where few of them are on record. */
export function branchVisitsInsights(
  rows: ReadonlyArray<Named & { total: number; walkIn: number }>,
): WidgetInsight[] {
  const busy = rows.filter((row) => row.total > 0);
  if (!busy.length) return [];
  const action = { label: "View customers", href: "/customers" };
  const walkIns = [...busy]
    .filter((row) => row.total >= 10)
    .sort((a, b) => pct(b.walkIn, b.total) - pct(a.walkIn, a.total))[0];
  if (walkIns && pct(walkIns.walkIn, walkIns.total) >= 80) {
    return [
      note(
        "branches-visits.walk-ins",
        "attention",
        `${pct(walkIns.walkIn, walkIns.total)}% of visits at ${walkIns.name} were walk-ins today.`,
        "Taking a phone number at the counter lets those customers earn points.",
        action,
      ),
    ];
  }
  const total = busy.reduce((n, row) => n + row.total, 0);
  const top = [...busy].sort((a, b) => b.total - a.total)[0]!;
  return [
    note(
      "branches-visits.busiest",
      "info",
      `${top.name} is busiest today with ${pct(top.total, total)}% of visits.`,
      `${top.total} of ${total} visits so far.`,
      action,
    ),
  ];
}

// ── Counter status ────────────────────────────────────────────────────────────────────────

/** A branch with no counters yet: the card is empty, so say how to fill it (Dec 21 review). */
export function counterSetupInsights(counters: number): WidgetInsight[] {
  if (counters > 0) return [];
  return [
    note(
      "counters.none",
      "attention",
      "No counters are set up at this branch yet.",
      "Add one so sales at the counter reach the dashboard.",
      { label: "Set up counters", href: "/settings/counters" },
    ),
  ];
}
