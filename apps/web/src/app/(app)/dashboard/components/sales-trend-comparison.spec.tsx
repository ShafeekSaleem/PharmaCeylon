import { fireEvent, render, screen } from "@testing-library/react";
import { apiJson } from "@/lib/auth-client";
import { SalesTrendCard } from "./sales-trend-card";

jest.mock("@/lib/auth-client", () => ({ apiJson: jest.fn() }));

it("shows the previous range and switches chart type without fetching again", async () => {
  const request = jest.mocked(apiJson);
  request.mockResolvedValue({
    salesTrend: [
      { date: "2026-12-10", label: "Thu", value: 100 },
      { date: "2026-12-11", label: "Fri", value: 210 },
    ],
    previousSalesTrend: [{ value: 80 }, { value: 120 }],
  });
  const { container } = render(
    <SalesTrendCard analyticsBranchId="colombo" fallback={[]} />,
  );

  await screen.findByText("Previous 7 days");
  expect(request).toHaveBeenCalledWith(
    "/analytics/sales-pulse?days=7&compare=previous&branchId=colombo",
    expect.objectContaining({ headers: { "x-branch-id": "colombo" } }),
  );
  expect(screen.getByRole("button", { name: "Bar chart" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(container.querySelectorAll("polyline")).toHaveLength(1);

  fireEvent.click(screen.getByRole("button", { name: "Line chart" }));
  expect(screen.getByRole("button", { name: "Line chart" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(container.querySelectorAll("polyline")).toHaveLength(2);
  expect(request).toHaveBeenCalledTimes(1);
});
