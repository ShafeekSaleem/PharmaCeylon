import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { productsApi } from "../api/products-api";
import type { Product, ProductDetail, ProductPrices } from "../types";
import { ProductSheet } from "./product-sheet";

jest.mock("../api/products-api", () => ({
  productsApi: { detail: jest.fn(), prices: jest.fn(), priceHistory: jest.fn(), update: jest.fn(), setPrices: jest.fn() },
}));
jest.mock("@/lib/use-auth", () => ({ useAuth: () => ({ branchId: "b1" }) }));
jest.mock("../hooks/use-product-meta", () => ({
  useProductMeta: () => ({ categories: [], tags: [], loading: false, refresh: jest.fn() }),
}));
const api = productsApi as jest.Mocked<typeof productsApi>;

const product = {
  id: "p1", sku: "SKU1", source: "MANUAL", name: "Amoxil 500", genericName: "Amoxicillin", manufacturer: "GSK",
  brandName: null, unit: "Strip", unitHolds: 10, unitsPerPack: 10, packLabel: "Box of 10", reorderLevel: 30,
  requiresPrescription: true, isControlled: false, schedule: "II B", isActive: true, rangeStatus: "RANGED",
  categories: [], tags: [], aliases: [], imageUrl: null, sellingPrice: "480",
  barcodes: [{ id: "c1", code: "4791045211181", quantity: 1, label: null, isPrimary: true }],
} as unknown as Product;
const detail = {
  product, qtyOnHand: 154, stockStatus: "ok", branchName: "Kandy", batches: [], movements: [], branchStock: [], history: [],
  insights: { sold30Days: { units: 212, amount: "101760" }, usualSupplier: null, branches: [] },
} as unknown as ProductDetail;
const prices = {
  productId: "p1", unit: "Strip", sellingPrice: "480.00", maxRetailPrice: null, marginPercent: 24, lastCost: "365", set: null,
  branches: [],
} as ProductPrices;

beforeEach(() => {
  jest.clearAllMocks();
  api.detail.mockResolvedValue(detail);
  api.prices.mockResolvedValue(prices);
  api.priceHistory.mockResolvedValue([]);
  api.update.mockResolvedValue(product);
  api.setPrices.mockResolvedValue(prices);
});

function open(over: Partial<React.ComponentProps<typeof ProductSheet>> = {}) {
  const props = {
    row: { id: "p1", name: "Amoxil 500" }, canManage: true, canPrice: true, orderHref: null, pageHref: "/products/p1",
    onClose: jest.fn(), onChanged: jest.fn(), ...over,
  };
  render(<ProductSheet {...props} />);
  return props;
}

async function type(label: string, value: string) {
  const box = await screen.findByLabelText(label);
  await userEvent.clear(box);
  await userEvent.type(box, value);
}

describe("product panel", () => {
  it("saves a price and a reorder level in one request", async () => {
    const props = open({ startEditing: true });
    await type("Selling price", "498");
    await type("Reorder at", "40");
    await userEvent.click(screen.getByRole("button", { name: "Save 2 changes" }));

    await waitFor(() => expect(props.onChanged).toHaveBeenCalled());
    expect(api.update).toHaveBeenCalledTimes(1);
    expect(api.update).toHaveBeenCalledWith("p1", {
      reorderLevel: 40,
      prices: expect.objectContaining({ sellingPrice: 498, applyTo: "stock" }),
    });
    expect(await screen.findByText("Price and reorder level changed.")).toBeInTheDocument();
  });

  it("asks before closing over typing, and keeps it when told to", async () => {
    const props = open({ startEditing: true });
    await type("Selling price", "498");
    await userEvent.click(screen.getByRole("button", { name: /close/i }));
    expect(props.onClose).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(screen.getByLabelText("Selling price")).toHaveValue("498");

    await userEvent.click(screen.getAllByRole("button", { name: /close/i })[0]!);
    await userEvent.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(props.onClose).toHaveBeenCalled();
    expect(api.update).not.toHaveBeenCalled();
  });

  it("sends a price alone for someone who may only price", async () => {
    open({ startEditing: true, canManage: false });
    await type("Selling price", "498");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.setPrices).toHaveBeenCalledWith("p1", expect.objectContaining({ sellingPrice: 498 })));
    expect(api.update).not.toHaveBeenCalled();
  });

  it("keeps what was typed when the save is refused", async () => {
    api.update.mockRejectedValue(new Error("That barcode is taken"));
    open({ startEditing: true });
    await type("Reorder at", "40");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("That barcode is taken")).toBeInTheDocument();
    expect(screen.getByLabelText("Reorder at")).toHaveValue("40");
  });

  it("offers no edit to someone who can only look", async () => {
    open({ canManage: false, canPrice: false });
    const panel = await screen.findByRole("dialog");
    await within(panel).findByText("Stock at your branches");
    expect(within(panel).queryByRole("button", { name: "Edit" })).toBeNull();
    expect(within(panel).queryByRole("button", { name: "Change price" })).toBeNull();
  });
});
