import { render, screen } from "@testing-library/react";
import { DashboardFixedGrid } from "./dashboard-fixed-grid";
import type { DashboardData } from "../hooks/use-dashboard-data";

let mockSearch = "";

jest.mock("next/navigation", () => ({
  useRouter: () => ({ replace: jest.fn() }),
  usePathname: () => "/dashboard",
  useSearchParams: () => new URLSearchParams(mockSearch),
}));

jest.mock("./daily-work-queue", () => ({
  DailyWorkQueue: () => (
    <div data-testid="branches-overview">overview queue</div>
  ),
}));
jest.mock("./todays-priorities", () => ({
  TodaysPriorities: () => (
    <div data-testid="active-branch-queue">active queue</div>
  ),
}));
jest.mock("./sales-trend-card", () => ({
  SalesTrendCard: () => null,
}));
jest.mock("@/lib/permissions", () => ({
  usePermissions: () => ({
    permissionKeys: ["analytics.view_footfall"],
    accessResolved: true,
  }),
}));
jest.mock("../hooks/use-customer-breakdown", () => ({
  useCustomerBreakdown: () => ({
    data: {
      total: 20,
      registered: 8,
      walkIn: 12,
      newCustomers: 3,
      repeatCustomers: 5,
      activity: {
        total: 20,
        newCustomers: 3,
        returningCustomers: 5,
        walkIn: 12,
        yesterdayTotal: 16,
      },
    },
    loading: false,
  }),
}));
jest.mock("../hooks/use-daily-work", () => ({
  useDailyWork: () => ({
    data: {
      counts: { overdue: 2, approvals: 3, all: 8 },
      dueToday: 1,
      items: [],
      total: 3,
    },
    loading: false,
  }),
}));
const data = {
  branchId: "b-1",
  reload: jest.fn(),
  error: null,
  failedSections: new Set<string>(),
} as unknown as DashboardData;

describe("DashboardFixedGrid overview slot", () => {
  beforeEach(() => {
    mockSearch = "";
  });

  it("shows the overview and exact due totals on the active branch dashboard", () => {
    render(
      <DashboardFixedGrid
        role="owner"
        data={data}
        refreshKey={null}
        counterLive={false}
      />,
    );
    expect(
      screen.getByRole("heading", { name: "Today’s priorities" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Due now · 3" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Visits")).toBeInTheDocument();
    expect(screen.getByText("20")).toBeInTheDocument();
    expect(
      screen.getByText("3 new · 5 returning · 12 walk-in"),
    ).toBeInTheDocument();
    expect(screen.getByText("+25%")).toBeInTheDocument();
    expect(screen.getByText("vs yesterday")).toBeInTheDocument();
    expect(screen.getByText("Average sale", { exact: true })).toBeInTheDocument();
    expect(screen.getByText("Daily target")).toBeInTheDocument();
    expect(screen.queryByText("Needs attention today")).not.toBeInTheDocument();
    expect(screen.queryByTestId("branches-overview")).not.toBeInTheDocument();
  });

  it("swaps in the cross-branch queue when ?work=branches", () => {
    mockSearch = "work=branches";
    render(
      <DashboardFixedGrid
        role="owner"
        data={data}
        refreshKey={null}
        counterLive={false}
      />,
    );
    expect(screen.getByTestId("branches-overview")).toBeInTheDocument();
    expect(screen.queryByTestId("active-branch-queue")).not.toBeInTheDocument();
  });
  it("puts the branch signals under the key figures, each a link to its list", () => {
    render(
      <DashboardFixedGrid
        role="owner"
        data={{
          ...data,
          canViewPurchasing: true,
          overduePos: 1,
          inventory: { outOfStock: 15, lowStock: 26 },
          nearExpiryReviewCount: 16,
        } as unknown as DashboardData}
        refreshKey={null}
        counterLive={false}
      />,
    );
    const strip = screen.getByRole("list", { name: "Branch signals" });
    expect(strip).toHaveTextContent("Out of stock15products");
    expect(screen.getByRole("link", { name: /Low stock\s*26/ })).toHaveAttribute(
      "href",
      "/inventory?view=low",
    );
    expect(screen.getByRole("link", { name: /Overdue deliveries\s*1\s*purchase order/ })).toHaveAttribute(
      "href",
      "/dashboard?work=branch&filter=overdue_deliveries",
    );
    expect(screen.getByText("2 overdue · 3 waiting for your decision")).toBeInTheDocument();
  });
});
