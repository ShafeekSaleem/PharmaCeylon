import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { CashierDashboard } from "../roles/cashier-dashboard";
import { PharmacistDashboard } from "../roles/pharmacist-dashboard";
import type { DashboardData } from "../hooks/use-dashboard-data";
import type { UseDashboardLayoutResult } from "../hooks/use-dashboard-layout";
import { catalogForRole } from "../widgets/registry";
import { dashboardHref, isPosHref } from "./pos-links";

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn() }),
}));
jest.mock("../components/dashboard-canvas", () => ({
  DashboardCanvas: () => null,
}));
jest.mock("../hooks/use-customer-breakdown", () => ({
  useCustomerBreakdown: () => ({ data: null }),
}));
jest.mock("@/components/role-access", () => ({
  RoleLink: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

const data = {
  loading: false,
  branchId: "branch-1",
  branchName: "Colombo 03",
  todaySalesTotal: 1200,
  todaySalesCount: 4,
  salesTrendLabel: null,
  salesTrendPositive: true,
  billsTrendLabel: null,
  billsTrendPositive: true,
  holdCount: 7,
  holdValue: 900,
  pharmacistHolds: [],
  returnsTodayCount: 1,
  returnsTodayTotal: 100,
  hourlyToday: [],
  hourlyUnitsToday: [],
  lowStockRows: [],
  lowStockCount: 0,
  nearExpiryCount: 0,
  nearExpiryItems: [],
  dispensedToday: 10,
  dispensedTrendLabel: null,
  dispensedTrendPositive: true,
  controlledAttentionCount: 0,
  controlledLowStockCount: 0,
  controlledNearExpiryCount: 0,
  salesMetrics: { scope: "personal", holds: { count: 7, value: 900, pharmacist: 2 } },
  failedSections: new Set<string>(),
} as unknown as DashboardData;
const layout = { layout: [] } as unknown as UseDashboardLayoutResult;

function posLinks(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll("a"))
    .map((a) => a.getAttribute("href") ?? "")
    .filter((href) => isPosHref(href));
}

describe("dashboard /pos links (W9 #71, P7 #53)", () => {
  it("drops every web-till link and nothing else", () => {
    expect(isPosHref("/pos?panel=holds")).toBe(true);
    expect(isPosHref("/position-report")).toBe(false);
    expect(dashboardHref("/pos")).toBeUndefined();
    expect(dashboardHref("/pos?mode=returns")).toBeUndefined();
    expect(dashboardHref("/prescriptions")).toBe("/prescriptions");
  });

  it.each([
    ["cashier", CashierDashboard],
    ["pharmacist", PharmacistDashboard],
  ])("the %s dashboard opens no /pos link", (_role, Dashboard) => {
    const { container } = render(<Dashboard data={data} catalog={[]} layout={layout} />);
    expect(posLinks(container)).toEqual([]);
  });

  it("shows the cashier a counter handoff and no held-bills widget", () => {
    render(<CashierDashboard data={data} catalog={[]} layout={layout} />);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Do this at the counter in PharmaCeylon POS.",
    );
    expect(screen.queryByText("Branch Held Bills")).not.toBeInTheDocument();
    expect(catalogForRole("cashier").map((w) => w.key)).not.toContain("cashier.held-bills");
  });

  it("sends pharmacists to the prescriptions register, not /pos", () => {
    const { container } = render(<PharmacistDashboard data={data} catalog={[]} layout={layout} />);
    expect(screen.getByRole("link", { name: "Open prescriptions" })).toHaveAttribute(
      "href",
      "/prescriptions",
    );
    expect(container.querySelector('a[href^="/pos?panel=holds"]')).toBeNull();
  });

  it("offers the waiting-at-the-counter widget where the queue doesn't already show it", () => {
    // Owners and managers see counter work as the queue's "At the counter" group (UI1 #205).
    expect(catalogForRole("pharmacist").map((w) => w.key)).toContain("counter.waiting");
    expect(catalogForRole("inventory_clerk").map((w) => w.key)).toContain("counter.waiting");
    expect(catalogForRole("manager").map((w) => w.key)).not.toContain("counter.waiting");
    expect(catalogForRole("owner").map((w) => w.key)).not.toContain("counter.waiting");
    expect(catalogForRole("cashier").map((w) => w.key)).not.toContain("counter.waiting");
  });
});
