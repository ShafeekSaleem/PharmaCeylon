import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { apiJson } from "@/lib/auth-client";
import { OpeningStockDrafts } from "./opening-stock-drafts";
import { rowProblem, toStagedRows } from "./manual-stock-entry";

let permissionKeys = ["products.import", "costs.view"];
jest.mock("@/lib/use-auth", () => ({ useAuth: () => ({ branchId: "branch-a" }) }));
jest.mock("@/lib/permissions", () => ({ usePermissions: () => ({ permissionKeys }) }));
jest.mock("@/lib/auth-client", () => ({ apiJson: jest.fn() }));
const api = apiJson as jest.Mock;

const paracetamol = { id: "p-1", name: "Paracetamol 500mg", sku: "PCM-500", startingPrice: "3.50", categories: [{ id: "c", name: "Medicines" }] };

beforeEach(() => {
  permissionKeys = ["products.import", "costs.view"];
  api.mockReset();
  api.mockImplementation(async (path: string, options?: { method?: string }) => {
    if (path.startsWith("/products/import/history")) return [];
    if (path.startsWith("/products?")) return { items: [paracetamol], total: 1, skip: 0, take: 8 };
    if (path === "/products/import/manual" && options?.method === "POST")
      return { importId: "imp-9", version: 1, rows: [], stagedBy: "u", postedAt: null };
    if (path === "/products/import/imp-9/stock") return { importId: "imp-9", version: 1, rows: [], stagedBy: "u", postedAt: null };
    throw new Error(`Unexpected ${path}`);
  });
});

async function openEntry() {
  render(<OpeningStockDrafts />);
  fireEvent.click(await screen.findByRole("button", { name: "Enter opening stock by hand" }));
  const form = screen.getByRole("region", { name: "Enter opening stock by hand" });
  jest.useFakeTimers();
  fireEvent.change(within(form).getByLabelText("Search your products"), { target: { value: "para" } });
  await act(async () => { jest.advanceTimersByTime(300); });
  jest.useRealTimers();
  fireEvent.click(await within(form).findByRole("button", { name: "Paracetamol 500mg · PCM-500" }));
  return form;
}

it("stages typed rows as a draft with no file, then opens it for review", async () => {
  const form = await openEntry();
  const save = within(form).getByRole("button", { name: /Save draft/ });
  expect(save).toBeDisabled();
  expect(within(form).getByLabelText("Selling price for Paracetamol 500mg")).toHaveValue("3.50");
  expect(within(form).getByText(/Needs a batch number/)).toBeInTheDocument();
  fireEvent.change(within(form).getByLabelText("Batch for Paracetamol 500mg"), { target: { value: " B-77 " } });
  fireEvent.change(within(form).getByLabelText("Expiry for Paracetamol 500mg"), { target: { value: "2028-03-31" } });
  fireEvent.change(within(form).getByLabelText("Quantity for Paracetamol 500mg"), { target: { value: "24" } });
  fireEvent.change(within(form).getByLabelText("Cost for Paracetamol 500mg"), { target: { value: "2.5" } });
  fireEvent.change(within(form).getByLabelText("Selling price for Paracetamol 500mg"), { target: { value: "4" } });
  fireEvent.change(within(form).getByLabelText(/Draft name/), { target: { value: "Shelf 3" } });
  fireEvent.click(within(form).getByRole("button", { name: "Save draft (1 row)" }));
  await waitFor(() => expect(api).toHaveBeenCalledWith("/products/import/manual", expect.objectContaining({ method: "POST" })));
  const call = api.mock.calls.find(([p]) => p === "/products/import/manual")![1];
  expect(call.headers["Idempotency-Key"]).toMatch(/^manual-stock-/);
  const body = JSON.parse(call.body);
  expect(body).toEqual({ label: "Shelf 3", rows: [{ rowNumber: 1, productId: "p-1", name: "Paracetamol 500mg",
    categoryName: "Medicines", qty: 24, costPrice: 2.5, sellingPrice: 4, batchNo: "B-77", expiryDate: "2028-03-31T00:00:00.000Z" }] });
  // Opens the saved draft in the review editor.
  await waitFor(() => expect(api).toHaveBeenCalledWith("/products/import/imp-9/stock", expect.anything()));
  expect(screen.queryByRole("region", { name: "Enter opening stock by hand" })).toBeNull();
});

it("is offered only to people who may see costs, which a draft carries", async () => {
  permissionKeys = ["products.import"];
  render(<OpeningStockDrafts />);
  await screen.findByText(/No completed opening-stock drafts/);
  expect(screen.queryByRole("button", { name: "Enter opening stock by hand" })).toBeNull();
});

it("never saves an empty box as 0, and needs a positive whole quantity", () => {
  const row = { key: "k", productId: "p", name: "P", categoryName: null, batchNo: "B", expiry: "", qty: "3", cost: "1", price: "2" };
  expect(rowProblem(row)).toBeNull();
  expect(rowProblem({ ...row, cost: "" })).toBe("a cost price (0 or more)");
  expect(rowProblem({ ...row, qty: "0" })).toBe("a whole quantity above 0");
  expect(rowProblem({ ...row, qty: "1.5" })).toBe("a whole quantity above 0");
  expect(rowProblem({ ...row, price: "1.234" })).toBe("a selling price (0 or more)");
  expect(toStagedRows([row])[0]).toMatchObject({ rowNumber: 1, expiryDate: null, costPrice: 1, sellingPrice: 2 });
});
