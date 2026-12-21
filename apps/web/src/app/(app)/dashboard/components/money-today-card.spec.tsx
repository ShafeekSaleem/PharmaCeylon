import { render, screen } from "@testing-library/react";
import { MoneyTodayCard } from "./money-today-card";
import type { FinancialSnapshot } from "../hooks/use-dashboard-data";

const financial = {
  receivablesOutstanding: 262494,
  receivablesCustomerCount: 14,
  receivablesNote: "",
  receivablesAge: { under30: 162000, from30To60: 70000, over60: 30494 },
  payablesOutstanding: 1248300,
  payablesSupplierCount: 9,
  payablesInvoiceCount: 23,
  payablesDue: { overdue: 182000, nextSevenDays: 410000, later: 656300 },
} as FinancialSnapshot;

const props = {
  titleId: "money",
  scopeLabel: "Colombo — Main",
  asOf: "as of 19:12",
  sales: { today: 48210, yesterday: 69032 },
  margin: { pct: 24.1, grossProfit: 11620, revenue: 48210 },
  financial,
  payShares: [
    { label: "Card", pct: 40, value: 40, color: "var(--a)" },
    { label: "Cash", pct: 60, value: 60, color: "var(--b)" },
  ],
  payPeriod: "Today",
  reportsHref: "/reports",
  canViewInvoices: true,
};

it("shows what came in, what customers owe and what is owed to suppliers", () => {
  render(<MoneyTodayCard {...props} />);
  expect(screen.getByRole("heading", { name: "Money today" })).toBeInTheDocument();
  expect(screen.getByText("Colombo — Main · as of 19:12")).toBeInTheDocument();
  expect(screen.getByText("69,032 by now yesterday")).toBeInTheDocument();
  expect(screen.getByText("Gross profit 11,620 · 24.1% margin")).toBeInTheDocument();
  expect(screen.getByText("14 customers on credit")).toBeInTheDocument();
  expect(screen.getByText("30,494 over 60 days")).toBeInTheDocument();
  expect(screen.getByText("9 suppliers · 23 invoices")).toBeInTheDocument();
  expect(screen.getByText("182,000 overdue")).toBeInTheDocument();
  expect(
    screen.getByRole("link", { name: /Review supplier payments/ }),
  ).toHaveAttribute("href", "/purchasing/invoices?status=outstanding");
  expect(screen.getByRole("img", { name: "Card 40 percent, Cash 60 percent" })).toBeInTheDocument();
});

it("says so when nothing has sold or been paid yet", () => {
  render(
    <MoneyTodayCard
      {...props}
      margin={{ pct: null, grossProfit: 0, revenue: 0 }}
      payShares={[]}
      canViewInvoices={false}
    />,
  );
  expect(screen.getByText("No sales yet today")).toBeInTheDocument();
  expect(screen.getByText("No payments recorded today.")).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: /Review supplier payments/ })).toBeNull();
});

it("says the balances are unavailable when they couldn't load", () => {
  render(<MoneyTodayCard {...props} financial={null} financialFailed margin={null} />);
  expect(screen.getAllByText("Unavailable")).toHaveLength(2);
  expect(screen.getByText("No margin figures yet")).toBeInTheDocument();
});
