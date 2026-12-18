import { fireEvent, render, screen } from "@testing-library/react";
import { DeliveriesThisWeekWidget, deliveryTiming } from "./deliveries-this-week";
import type { DashboardData } from "../hooks/use-dashboard-data";

jest.mock("@/lib/branch-date", () => ({ branchDateKey: () => "2026-12-18" }));

describe("deliveryTiming", () => {
  it("counts late days, today and weekdays against the branch's today", () => {
    expect(deliveryTiming("2026-12-06", "2026-12-18")).toMatchObject({ text: "12 days late", tone: "late" });
    expect(deliveryTiming("2026-12-17", "2026-12-18")).toMatchObject({ text: "1 day late", tone: "late" });
    expect(deliveryTiming("2026-12-18T00:00:00.000Z", "2026-12-18")).toMatchObject({ text: "Today", tone: "soon" });
    expect(deliveryTiming("2026-12-22", "2026-12-18")).toMatchObject({ tone: "neutral", days: 4 });
  });
});

const po = (id: string, expectedOn: string | null, supplier = `Supplier ${id}`) => ({
  id,
  poNumber: `PO-${id}`,
  expectedOn,
  supplier: { id: `s${id}`, code: id, name: supplier },
});

it("lists late and this week's deliveries, soonest first, three to a page", () => {
  render(
    <DeliveriesThisWeekWidget
      data={{
        canViewPurchasing: true,
        loading: false,
        failedSections: new Set<string>(),
        salesMetrics: { timezone: "Asia/Colombo" },
        openPoListFull: [
          po("1", "2026-12-22"),
          po("2", "2026-12-06", "Lanka Pharma Distributors"),
          po("3", null),
          po("4", "2027-01-30"),
          po("5", "2026-12-18"),
          po("6", "2026-12-20"),
        ],
      } as unknown as DashboardData}
    />,
  );
  const rows = screen.getAllByRole("link").filter((link) => link.getAttribute("href")?.startsWith("/purchasing?po="));
  expect(rows.map((row) => row.textContent)).toEqual([
    "Lanka Pharma DistributorsPO-212 days late",
    "Supplier 5PO-5Today",
    expect.stringContaining("Supplier 6"),
  ]);
  expect(screen.getByText("1–3 of 4")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  expect(screen.getByText(/Supplier 1/)).toBeInTheDocument();
  expect(screen.queryByText(/Supplier 4/)).not.toBeInTheDocument();
});

it("shows nothing without the purchasing permission", () => {
  const { container } = render(
    <DeliveriesThisWeekWidget
      data={{ canViewPurchasing: false, openPoListFull: [] } as unknown as DashboardData}
    />,
  );
  expect(container).toBeEmptyDOMElement();
});
