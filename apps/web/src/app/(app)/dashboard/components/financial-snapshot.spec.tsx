import { render, screen } from "@testing-library/react";
import { FinancialSnapshot } from "./financial-snapshot";
import type { DashboardData } from "../hooks/use-dashboard-data";

const base = {
  branchName: "Colombo — Main",
  netSalesToday: { sales: 59551, previousSales: 47069, asOf: null },
  hasMarginData: true,
  marginPct: 26.34,
  ownerGrossProfit30d: 15662,
  marginToday: { pct: 26.3, grossProfit: 15662, revenue: 59551 },
  paymentMix: [
    { label: "Cash", value: 52, color: "var(--a)" },
    { label: "Card", value: 38, color: "var(--b)" },
    { label: "Credit", value: 10, color: "var(--c)" },
  ],
  paymentMixIsPlaceholder: false,
  paymentMixLabel: "Today",
} as unknown as DashboardData;

it("shows today's margin on today's sales and how customers paid", () => {
  render(<FinancialSnapshot data={base} financial={null} marginFailed={false} />);
  expect(screen.getByText("Gross margin today")).toBeInTheDocument();
  expect(screen.getByText("26.3%")).toBeInTheDocument();
  expect(screen.getByText(/15,662\.00 on .*59,551\.00 sales/)).toBeInTheDocument();
  expect(screen.getByText(/^How customers paid/)).toBeInTheDocument();
  expect(
    screen.getByRole("img", { name: "Cash 52 percent, Card 38 percent, Credit 10 percent" }),
  ).toBeInTheDocument();
  expect(screen.getByText("Card 38%")).toBeInTheDocument();
});

it("says so when nobody has paid yet", () => {
  render(
    <FinancialSnapshot
      data={{ ...base, paymentMix: [] } as DashboardData}
      financial={null}
      marginFailed
    />,
  );
  expect(screen.getByText("No payments recorded today.")).toBeInTheDocument();
  expect(screen.getByText("No margin figures yet")).toBeInTheDocument();
});

it("says when nothing has sold yet today", () => {
  render(
    <FinancialSnapshot
      data={{ ...base, marginToday: { pct: null, grossProfit: 0, revenue: 0 } } as DashboardData}
      financial={null}
      marginFailed={false}
    />,
  );
  expect(screen.getByText("No sales yet today")).toBeInTheDocument();
});
