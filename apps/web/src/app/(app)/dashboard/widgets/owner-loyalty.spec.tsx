import { render, screen } from "@testing-library/react";
import type { DashboardData } from "../hooks/use-dashboard-data";
import { fetchLoyaltyReport } from "../../reports/lib/fetchers";
import { loyaltyReport } from "../../reports/sections/loyalty-report-fixture";
import { OwnerLoyaltyWidget } from "./owner-loyalty";

jest.mock("@/lib/permissions", () => ({
  usePermissions: () => ({ permissionKeys: ["reports.view"] }),
}));

jest.mock("../../reports/lib/fetchers", () => ({ fetchLoyaltyReport: jest.fn() }));
jest.mock("../components/dashboard-panel", () => ({
  DashboardPanel: ({
    title,
    children,
    footerHref,
    footerLabel,
  }: {
    title: string;
    children: React.ReactNode;
    footerHref?: string;
    footerLabel?: string;
  }) => (
    <section>
      <h2>{title}</h2>
      {children}
      <a href={footerHref}>{footerLabel}</a>
    </section>
  ),
}));

const fetchReport = fetchLoyaltyReport as jest.MockedFunction<typeof fetchLoyaltyReport>;
const data = { branchId: "b1", lastUpdatedAt: "2026-12-11T06:00:00Z" } as unknown as DashboardData;

describe("OwnerLoyaltyWidget (C1 #397 phase 6)", () => {
  beforeEach(() => fetchReport.mockReset());

  it("shows members, points owed, member share, lapsing members and points about to expire", async () => {
    fetchReport.mockResolvedValue(loyaltyReport);
    render(<OwnerLoyaltyWidget data={data} />);

    expect(await screen.findByText("1,240")).toBeTruthy();
    expect(fetchReport).toHaveBeenCalledWith(30);
    expect(screen.getByText("+38 joined")).toBeTruthy();
    expect(screen.getByText("LKR 48,500.00")).toBeTruthy();
    expect(screen.getByText("48,500 pts")).toBeTruthy();
    expect(screen.getByText("41%")).toBeTruthy();
    expect(screen.getByText("Not back in 90 days")).toBeTruthy();
    expect(screen.getByText("64")).toBeTruthy();
    expect(screen.getByText("1,500 pts")).toBeTruthy();
    expect(screen.getByText("12 members")).toBeTruthy();
    expect(screen.getByRole("link", { name: "See them" }).getAttribute("href")).toBe("/customers?loyalty=lapsing");
    expect(screen.getByRole("link", { name: "Open report" }).getAttribute("href")).toBe(
      "/reports?category=loyalty&report=loyalty",
    );
  });

  it("says so quietly when the figures don't load", async () => {
    fetchReport.mockRejectedValue(new Error("Forbidden"));
    render(<OwnerLoyaltyWidget data={data} />);
    expect(await screen.findByText("The rewards figures couldn’t load right now.")).toBeTruthy();
  });
});
