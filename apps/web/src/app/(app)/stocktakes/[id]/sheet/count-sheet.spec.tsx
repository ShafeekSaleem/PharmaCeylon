import { render, screen, within } from "@testing-library/react";
import type { StocktakeListItem } from "../../types";
import { CountSheet } from "./count-sheet";

const sheet = (blindCount: boolean, systemQty: number | null) => ({
  id: "st", stocktakeNumber: "ST-0012", title: "Front shelves", areaLabel: "Aisle 2", scheduledFor: null, blindCount,
  assignments: [{ id: "a", areaLabel: null, user: { id: "u", fullName: "Kasun J." } }],
  lines: [{ id: "l1", systemQty, product: { id: "p", sku: "P1", name: "Paracetamol 500mg" },
    batch: { id: "b", batchNo: "B1", expiryDate: "2027-06-01T00:00:00.000Z" } }],
}) as unknown as StocktakeListItem;

it("prints a row per batch with blank boxes for the count and who counted it", () => {
  render(<CountSheet stocktake={sheet(false, 24)} />);
  const table = screen.getByRole("table");
  expect(within(table).getByRole("columnheader", { name: "Expected" })).toBeInTheDocument();
  const row = within(table).getAllByRole("row")[1]!;
  expect(row).toHaveTextContent("Paracetamol 500mgP1B12027-0624");
  expect(screen.getByText("Counting: Kasun J.")).toBeInTheDocument();
});

it("prints no expected quantities for a blind count", () => {
  render(<CountSheet stocktake={sheet(true, null)} />);
  expect(screen.queryByRole("columnheader", { name: "Expected" })).toBeNull();
  expect(screen.getByText("Blind count: expected quantities are not printed.")).toBeInTheDocument();
});

it("prints no expected quantities for a blind count even if a figure reaches the page (review on #283)", () => {
  render(<CountSheet stocktake={sheet(true, 24)} />);
  expect(screen.queryByRole("columnheader", { name: "Expected" })).toBeNull();
  expect(screen.queryByText("24")).toBeNull();
});
