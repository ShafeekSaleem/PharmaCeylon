import { render, screen } from "@testing-library/react";
import type { DashboardData } from "../hooks/use-dashboard-data";
import type { UseDashboardLayoutResult } from "../hooks/use-dashboard-layout";
import { OwnerDashboard } from "./owner-dashboard";
import { PosHiddenContext } from "../lib/pos-links";

jest.mock("../components/dashboard-canvas", () => ({
  DashboardCanvas: ({
    priorities,
    bodies,
  }: {
    priorities: React.ReactNode;
    bodies: Record<string, React.ReactNode>;
  }) => (
    <>
      {priorities}
      {Object.entries(bodies).map(([key, body]) => (
        <div key={key}>{body}</div>
      ))}
    </>
  ),
}));

jest.mock("next/navigation", () => ({
  useRouter: () => ({ replace: jest.fn() }),
  usePathname: () => "/dashboard",
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock("@/lib/permissions", () => ({
  usePermissions: () => ({ permissionKeys: [], accessResolved: true }),
}));
jest.mock("../components/sales-trend-card", () => ({
  SalesTrendCard: () => null,
}));
jest.mock("../hooks/use-daily-work", () => ({
  useDailyWork: () => ({
    data: {
      items: [
        {
          id: "stale",
          title: "Stale task",
          href: "/sales",
          action: "View sale",
          overdue: true,
        },
      ],
      counts: { overdue: 1, all: 1, approvals: 0 },
      dueToday: 0,
      total: 1,
      asOf: "2026-12-10T00:00:00Z",
      timezone: "Asia/Colombo",
    },
    loading: false,
  }),
}));

const layout = { layout: [] } as unknown as UseDashboardLayoutResult;

function ownerData(
  patch: Partial<DashboardData> & {
    failedSections?: Set<string>;
  },
): DashboardData {
  return {
    loading: false,
    refreshing: false,
    branchId: "branch-1",
    branchName: "Colombo",
    branchLabel: "Colombo",
    ownerScope: "this_branch",
    ownerScopeLabel: "This branch",
    todaySalesTotal: 999_999,
    todaySalesCount: 42,
    yesterdaySalesTotal: 1_250_000,
    canViewReports: true,
    ownerTodayTxnCount: 42,
    ownerSalesTrendLabel: "+12%",
    ownerSalesTrendPositive: true,
    ownerGrossProfit30d: 50_000,
    branchesReportingToday: 1,
    branchesReportingTotal: 2,
    hasMarginData: true,
    marginPct: 12,
    financial: {
      receivablesOutstanding: 10_000,
      receivablesCustomerCount: 3,
      payablesOutstanding: 5_000,
      payablesSupplierCount: 2,
    },
    salesTrend7d: [
      { label: "Mon", value: 1 },
      { label: "Tue", value: 2 },
    ],
    salesMetrics: { timezone: "Asia/Colombo" },
    purchaseOrders: [],
    overduePos: 0,
    inventory: null,
    ownerLowStock: 0,
    lowStockCount: 0,
    nearExpiryCount: 0,
    error: null,
    failedSections: new Set<string>(),
    reload: jest.fn(),
    ...patch,
  } as unknown as DashboardData;
}

describe("OwnerDashboard v6 offline states", () => {
  it("does not render the quick actions bar", () => {
    render(
      <PosHiddenContext.Provider value={false}>
        <OwnerDashboard
          data={ownerData({})}
          catalog={[]}
          layout={layout}
          refreshKey={null}
          counterLive={false}
        />
      </PosHiddenContext.Provider>,
    );
    expect(screen.queryByText(/Owner Quick Actions/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Quick actions/i)).not.toBeInTheDocument();
  });

  it("hides stale hero figures when the server is unreachable", () => {
    render(
      <PosHiddenContext.Provider value={false}>
        <OwnerDashboard
          data={ownerData({
            error: "Failed to fetch",
            failedSections: new Set([
              "Sales metrics",
              "Stock metrics",
              "Inventory summary",
            ]),
          })}
          catalog={[]}
          layout={layout}
          refreshKey={null}
          counterLive={false}
        />
      </PosHiddenContext.Provider>,
    );
    expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("Unavailable").length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(/999,999/)).not.toBeInTheDocument();
    expect(screen.queryByText("Stale task")).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Couldn’t load priorities.",
    );
  });

  it("shows a widget-only failure without marking sales unavailable", () => {
    render(
      <PosHiddenContext.Provider value={false}>
        <OwnerDashboard
          data={ownerData({
            failedSections: new Set(["Inventory summary", "Stock metrics"]),
          })}
          catalog={[]}
          layout={layout}
          refreshKey={null}
          counterLive={false}
        />
      </PosHiddenContext.Provider>,
    );
    expect(screen.getByText("Customers today")).toBeInTheDocument();
    expect(screen.getByText("42 completed sales")).toBeInTheDocument();
  });
});
