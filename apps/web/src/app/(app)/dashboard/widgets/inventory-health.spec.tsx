import { render, screen, within } from "@testing-library/react";
import { InventoryHealthWidget } from "./inventory-health";
import type { DashboardData } from "../hooks/use-dashboard-data";

jest.mock("@/lib/permissions", () => {
  const mock = {
    keys: [] as string[],
    usePermissions: () => ({ permissionKeys: mock.keys }),
  };
  return mock;
});

const data = {
  loading: false,
  failedSections: new Set<string>(),
  inventory: { outOfStock: 3, lowStock: 0, stockValue: 1250000 },
  nearExpiryReviewCount: 7,
  deadStockCount: 2,
} as unknown as DashboardData;

it("shows the stock value and one linked row for each stock problem", () => {
  render(<InventoryHealthWidget data={data} />);
  expect(screen.getByRole("heading", { name: "Stock health" })).toBeInTheDocument();
  expect(screen.getByText("Stock value")).toBeInTheDocument();
  const rows = within(screen.getByRole("list", { name: "Stock problems" }));
  expect(rows.getByRole("link", { name: /Out of stock\s*3/ })).toHaveAttribute(
    "href",
    "/inventory?view=out",
  );
  expect(rows.getByRole("link", { name: /Low stock\s*0/ })).toHaveAttribute(
    "href",
    "/inventory?view=low",
  );
  expect(rows.getByRole("link", { name: /Expiring in 30 days\s*7/ })).toHaveAttribute(
    "href",
    "/inventory/batches?nearExpiryDays=30",
  );
  expect(rows.getByText("Dead stock").closest("a")).toBeNull();
});

it("shows a dash for expiring stock when the expiry check failed", () => {
  render(
    <InventoryHealthWidget
      data={{ ...data, failedSections: new Set(["Expiry batches"]) } as DashboardData}
    />,
  );
  expect(screen.getByRole("link", { name: /Expiring in 30 days\s*—/ })).toBeInTheDocument();
});

describe("Reorder low stock", () => {
  const permissions = jest.requireMock("@/lib/permissions") as { keys: string[] };
  const lowData = { ...data, inventory: { outOfStock: 3, lowStock: 4, stockValue: 1 } } as unknown as DashboardData;

  it("opens the reorder suggestions when stock is low and the user can order", () => {
    permissions.keys = ["purchasing.manage", "costs.view"];
    render(<InventoryHealthWidget data={lowData} />);
    expect(screen.getByRole("link", { name: "Reorder low stock" })).toHaveAttribute(
      "href",
      "/purchasing?action=suggest",
    );
  });

  it("stays hidden without the ordering grants or with nothing low", () => {
    permissions.keys = ["purchasing.manage"];
    const { unmount } = render(<InventoryHealthWidget data={lowData} />);
    expect(screen.queryByRole("link", { name: "Reorder low stock" })).toBeNull();
    unmount();
    permissions.keys = ["purchasing.manage", "costs.view"];
    render(<InventoryHealthWidget data={data} />);
    expect(screen.queryByRole("link", { name: "Reorder low stock" })).toBeNull();
  });
});
