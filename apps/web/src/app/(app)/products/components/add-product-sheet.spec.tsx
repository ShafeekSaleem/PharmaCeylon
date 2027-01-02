import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiError } from "@/lib/api-error";
import { productsApi } from "../api/products-api";
import { AddProductSheet } from "./add-product-sheet";

jest.mock("@/lib/use-auth", () => ({ useAuth: () => ({ branchId: "b1" }) }));
jest.mock("@/lib/auth-client", () => ({
  ...jest.requireActual("@/lib/auth-client"),
  apiJson: jest.fn().mockResolvedValue({ branchRoles: [{ branchId: "b1", branch: { name: "Kandy" } }] }),
}));
jest.mock("@/lib/branch-rollout", () => ({ useBranchRollout: () => ({ resolved: true, rollout: { state: "not_live" } }) }));
jest.mock("../hooks/use-product-meta", () => {
  // One object, as the hook keeps it: a new list on every render would restart the category guess.
  const meta = {
    categories: [
      { id: "m", name: "Medicines", canonicalKey: "MEDICINES", dimension: "COMMERCIAL", isActive: true, parentCategoryId: null },
      { id: "c1", name: "Antibiotics", dimension: "COMMERCIAL", isActive: true, parentCategoryId: "m" },
    ],
    tags: [], loading: false, refresh: jest.fn(),
  };
  return { useProductMeta: () => meta };
});
jest.mock("../api/products-api", () => ({
  productsApi: {
    find: jest.fn(), lookup: jest.fn(), create: jest.fn(), addFromRegister: jest.fn(), addBarcode: jest.fn(),
    guessCategory: jest.fn(), openingStock: jest.fn(), openingStockDraft: jest.fn(),
  },
}));
const api = productsApi as jest.Mocked<typeof productsApi>;
const reference = {
  id: "r1", name: "Moxilen 500", genericName: "Amoxicillin", dosageForm: "CAPSULES", unit: "Strip", packSize: null,
  maxRetailPrice: null, categories: [], tags: [], barcodes: [], rangeStatus: "REFERENCE", source: "NMRA",
} as never;

beforeEach(() => {
  jest.clearAllMocks();
  api.find.mockResolvedValue({ items: [], total: 0 } as never);
  api.lookup.mockResolvedValue({ code: "", match: null } as never);
  api.guessCategory.mockResolvedValue({ id: "c1", name: "Antibiotics", parentCategoryId: "m" } as never);
});

const open = (canPrice = true) =>
  render(
    <AddProductSheet
      reference={reference}
      may={{ canPrice, canStock: true, canDraftStock: false, canImport: false, canUpload: false }}
      onClose={jest.fn()} onAdded={jest.fn()} onOpen={jest.fn()} onSeeRegister={jest.fn()}
    />,
  );

it("saves what is in the form when the question is answered, not what was there when it was asked", async () => {
  api.addFromRegister.mockRejectedValueOnce(
    new ApiError("It is taken", 409, { code: "BARCODE_TAKEN", owner: { id: "x", name: "Budecort 200" } }),
  );
  api.addFromRegister.mockResolvedValue({ id: "r1", name: "Moxilen 500" } as never);
  open();
  await userEvent.type(screen.getByLabelText("Barcode"), "4791045211181");
  await userEvent.type(screen.getByLabelText("Selling price"), "1200");
  // The category is guessed from the name a moment after opening.
  await screen.findByRole("button", { name: "Antibiotics", pressed: true });
  await userEvent.click(screen.getByRole("button", { name: "Add to my products" }));
  await screen.findByText(/That barcode belongs to Budecort 200/);
  await userEvent.clear(screen.getByLabelText("Selling price"));
  await userEvent.type(screen.getByLabelText("Selling price"), "120");
  await userEvent.click(screen.getByRole("button", { name: "Move it here" }));
  await waitFor(() => expect(api.addFromRegister).toHaveBeenCalledTimes(2));
  expect(api.addFromRegister.mock.calls[1]![1]).toMatchObject({ sellingPrice: 120 });
});

it("drops the question when the barcode changes", async () => {
  api.addFromRegister.mockRejectedValue(
    new ApiError("It is taken", 409, { code: "BARCODE_TAKEN", owner: { id: "x", name: "Budecort 200" } }),
  );
  open();
  await userEvent.type(screen.getByLabelText("Barcode"), "4791045211181");
  await userEvent.type(screen.getByLabelText("Selling price"), "1200");
  // The category is guessed from the name a moment after opening.
  await screen.findByRole("button", { name: "Antibiotics", pressed: true });
  await userEvent.click(screen.getByRole("button", { name: "Add to my products" }));
  await screen.findByText(/That barcode belongs to/);
  await userEvent.type(screen.getByLabelText("Barcode"), "9");
  expect(screen.queryByRole("button", { name: "Move it here" })).toBeNull();
});

it("doesn't offer to count stock to someone who can't set its price", async () => {
  open(false);
  expect(await screen.findByText(/has to price it first/)).toBeInTheDocument();
  expect(screen.queryByLabelText("Quantity")).toBeNull();
});

it("leaves the cursor where someone put it while the form was opening", async () => {
  open();
  const price = screen.getByLabelText("Selling price");
  await userEvent.click(price);
  await new Promise((resolve) => setTimeout(resolve, 150));
  expect(price).toHaveFocus();
});

it("puts the cursor in the barcode box of a register medicine", async () => {
  open();
  await waitFor(() => expect(screen.getByLabelText("Barcode")).toHaveFocus());
});

it("sends the count again under the same key when a gateway gives up, and not when the API refuses", async () => {
  api.addFromRegister.mockResolvedValue({ id: "r1", name: "Moxilen 500" } as never);
  api.openingStock.mockRejectedValueOnce(new ApiError("Gateway Timeout", 504, null)).mockResolvedValue({} as never);
  open();
  await userEvent.type(screen.getByLabelText("Selling price"), "1200");
  await userEvent.type(screen.getByLabelText("Quantity"), "10");
  await userEvent.type(screen.getByLabelText(/^Cost/), "900");
  await userEvent.type(screen.getByLabelText(/^Expiry/), "12/2029");
  await screen.findByRole("button", { name: "Antibiotics", pressed: true });
  await userEvent.click(screen.getByRole("button", { name: "Add to my products" }));
  await waitFor(() => expect(api.openingStock).toHaveBeenCalledTimes(2));
  expect(api.openingStock.mock.calls[1]![1]).toBe(api.openingStock.mock.calls[0]![1]);
});
