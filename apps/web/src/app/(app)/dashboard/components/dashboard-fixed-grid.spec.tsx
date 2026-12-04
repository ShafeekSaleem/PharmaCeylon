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
  DailyWorkQueue: () => <div data-testid="branches-overview">overview queue</div>,
}));
jest.mock("./todays-priorities", () => ({
  TodaysPriorities: () => <div data-testid="active-branch-queue">active queue</div>,
}));
jest.mock("./sales-trend-card", () => ({
  SalesTrendCard: () => null,
}));
jest.mock("../widgets/registry", () => ({
  WIDGET_REGISTRY: [
    {
      key: "owner.inventory-health",
      title: "H",
      component: () => null,
    },
    {
      key: "owner.payment-mix",
      title: "S",
      component: () => null,
    },
  ],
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

  it("shows TodaysPriorities on the active branch dashboard", () => {
    render(
      <DashboardFixedGrid
        role="owner"
        data={data}
        refreshKey={null}
        counterLive={false}
      />,
    );
    expect(screen.getByTestId("active-branch-queue")).toBeInTheDocument();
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
});