/**
 * What each widget shows, for the Add a widget gallery (Dec 20): one line for the card and a few
 * points for the detail panel, so owners and managers can see what a widget holds before adding
 * it. Widgets without an entry show only their title and size.
 */
export type WidgetInfo = { summary: string; shows: string[] };

export const WIDGET_INFO: Record<string, WidgetInfo> = {
  "branches.performance": {
    summary: "Every branch side by side: sales today, this month against target, and visits.",
    shows: ["Net sales today against yesterday", "This month against each branch's target", "Stockouts, overdue work and last counter check-in"],
  },
  "branches.counters": {
    summary: "Every branch's counters, so a quiet one stands out.",
    shows: ["Counters checked in, delayed or needing a look", "Sales waiting to sync", "Each branch's last check-in"],
  },
  "branches.expiring": {
    summary: "Batches expiring within 30 days, one line for each branch.",
    shows: ["Branches with the most batches near expiry first", "Open a branch's near-expiry batches"],
  },
  "branches.stock": {
    summary: "Items out of stock and running low at each branch.",
    shows: ["Branches with the most stockouts first", "Out of stock and low stock counts", "Open a branch's out-of-stock list"],
  },
  "branches.work": {
    summary: "Tasks past their due time at each branch.",
    shows: ["Branches with the most overdue work first", "Open a branch's overdue tasks"],
  },
  "branches.customers": {
    summary: "Customer visits today at each branch.",
    shows: ["Busiest branches first", "Visits so far today", "A note when most visits go unrecorded"],
  },
  "branch.sales-trend": {
    summary: "Daily sales for the past week, with the week before to compare.",
    shows: ["Sales for each of the last 7 days", "Today's sales so far", "The week before, for comparison"],
  },
  "branch.financial": {
    summary: "Money in today, what customers owe and what is due to suppliers.",
    shows: [
      "Money in today against this time yesterday",
      "Customer credit split into fresh, ageing and old",
      "Supplier bills due this week and overdue",
    ],
  },
  "counter.status": {
    summary: "Each counter's last check-in, so you can spot one that has gone quiet.",
    shows: ["Each counter's health, such as online or check-in delayed", "When each counter last synced", "A note when web checkout fallback is on"],
  },
  "branch.deliveries": {
    summary: "Purchase orders expected this week, at this branch or across every branch.",
    shows: ["Deliveries by day", "Supplier for each order", "Orders that are late"],
  },
  "owner.business-overview": {
    summary: "Revenue, orders placed and sales against purchase order value.",
    shows: ["Sales trend for 7, 14 or 30 days", "Total revenue and orders placed", "Sales less purchase order value"],
  },
  "owner.cash-flow": {
    summary: "How takings split by payment method today, this week or this month.",
    shows: ["Amount for each payment method", "Switch between today, this week and this month"],
  },
  "owner.branch-sales-trend": {
    summary: "Every branch's daily sales side by side.",
    shows: ["A line for each branch", "Last 7, 14 or 30 days", "Which branch leads"],
  },
  "owner.top-suppliers": {
    summary: "The suppliers you owe the most to.",
    shows: ["Suppliers ranked by unpaid balance", "Amount owed to each"],
  },
  "owner.pending-approvals": {
    summary: "Returns and transfers waiting for your decision.",
    shows: ["Each request with its type", "Open it to approve or reject"],
  },
  "manager.pending-approvals": {
    summary: "Returns and transfers waiting for your decision.",
    shows: ["Each request with its type", "Open it to approve or reject"],
  },
  "owner.supplier-payments-due": {
    summary: "What this branch owes suppliers and when it is due.",
    shows: ["Total owed to suppliers", "Overdue, due in 7 days and later", "Number of suppliers and open invoices"],
  },
  "owner.loyalty": {
    summary: "How the rewards programme is doing.",
    shows: ["Number of members", "Members' share of sales", "Points owed and points expiring soon"],
  },
  "owner.branch-revenue-contribution": {
    summary: "Each branch's share of this month's sales.",
    shows: ["Share of the month's sales by branch", "Link to branch sales"],
  },
  "owner.inventory-health": {
    summary: "Stock problems that need attention, with the value of stock held.",
    shows: ["Low and out of stock items", "Batches expiring in 30 days", "Dead stock and total stock value"],
  },
  "manager.inventory-health": {
    summary: "Stock problems that need attention, with the value of stock held.",
    shows: ["Low and out of stock items", "Batches expiring in 30 days", "Dead stock and total stock value"],
  },
  "owner.payment-mix": {
    summary: "How customers paid, as one bar with each method's share.",
    shows: ["Amount and share for each payment method", "The period the figures cover"],
  },
  "manager.business-overview": {
    summary: "The branch's sales, orders and purchase order value in one place.",
    shows: ["Sales trend for 7, 14 or 30 days", "Total revenue and orders placed", "Sales less purchase order value"],
  },
  "manager.branch-sales-vs-target": {
    summary: "Month-to-date sales against target for your branches.",
    shows: ["Sales so far this month for each branch", "How much of the target each has reached", "Which branches are below target"],
  },
  "manager.staff-productivity": {
    summary: "Sales and transactions by cashier today.",
    shows: ["Sales for each cashier", "Number of transactions", "Each cashier's share of sales"],
  },
  "manager.customer-breakdown": {
    summary: "Who you served today: registered, repeat and walk-in customers.",
    shows: ["Customers served today", "Registered and walk-in split", "Repeat customers"],
  },
  "manager.transfer-po-pipeline": {
    summary: "Deliveries to receive and transfers between branches that are still open.",
    shows: ["Purchase orders on their way, with expected dates", "Open transfers in and out"],
  },
  "manager.top-products-today": {
    summary: "Today's best sellers.",
    shows: ["Products ranked by quantity sold today", "Link to each product"],
  },
  "manager.footfall": {
    summary: "How busy the branch has been, today or this week.",
    shows: ["Customer visits over the day or week", "The busiest time", "Switch between today and this week"],
  },
};
