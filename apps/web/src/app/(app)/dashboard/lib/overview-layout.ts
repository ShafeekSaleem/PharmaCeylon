export const catalog = {
  insights: ["Sales insights", "Compare today with the same time yesterday."],
  performance: [
    "Branch performance",
    "Compare branch sales, targets and visits.",
  ],
  priorities: ["Today’s priorities", "Review the three most urgent actions."],
  trend: ["Sales trend", "Compare daily sales across two periods."],
  inventory: ["Inventory health", "Check shortages and expiry risks."],
  profit: [
    "Gross profit & margin",
    "Compare net revenue, cost and margin over 30 days.",
  ],
  payments: ["Payment methods", "See today’s recorded tender by method."],
  supplierDue: [
    "Supplier payments",
    "Review company-wide unpaid balances and due dates.",
  ],
  redistribution: [
    "Transfer opportunities",
    "Review branch shortages against available surplus.",
  ],
  approvals: [
    "Pending approvals",
    "Review decisions waiting for you in Daily work.",
  ],
  connectivity: [
    "Branch & counter connectivity",
    "Check counter status, unsynced sales and stock cases.",
  ],
} as const;
export type WidgetId = keyof typeof catalog;
export type OverviewLayout = {
  order: WidgetId[];
  wide: WidgetId[];
  footer: boolean;
};
export function defaults(current: boolean): OverviewLayout {
  return {
    order: [
      ...(current
        ? (["priorities", "insights"] as const)
        : (["performance", "priorities"] as const)),
      "trend",
      "inventory",
    ],
    wide: [],
    footer: true,
  };
}
export function available(current: boolean): WidgetId[] {
  return [
    ...defaults(current).order,
    "approvals",
    "connectivity",
    "profit",
    "payments",
    "supplierDue",
    "redistribution",
  ];
}
export function normalise(raw: unknown, current: boolean): OverviewLayout {
  const base = defaults(current);
  if (Array.isArray(raw))
    return {
      ...base,
      order: base.order.filter((id) => !raw.includes(catalog[id][0])),
      footer: !raw.includes("Counters"),
    };
  if (!raw || typeof raw !== "object") return base;
  const { order, wide, footer } = raw as Partial<OverviewLayout>;
  if (!Array.isArray(order)) return base;
  const valid = available(current);
  const ids = [...new Set(order.filter((id) => valid.includes(id)))];
  if (order.length && !ids.length) return base;
  return {
    order: ids,
    wide: ids.filter((id) => Array.isArray(wide) && wide.includes(id)),
    footer: footer !== false,
  };
}
export function pack({ order, wide }: OverviewLayout) {
  const rows: WidgetId[][] = [];
  for (const id of order) {
    const last = rows.at(-1);
    if (last?.length === 1 && !wide.includes(last[0]) && !wide.includes(id))
      last.push(id);
    else rows.push([id]);
  }
  return rows;
}
