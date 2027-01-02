import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { productsApi } from "../api/products-api";
import { ScanBarcodesPage } from "./scan-barcodes-page";

jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("@/lib/use-auth", () => ({ useAuth: () => ({ branchId: "b1" }) }));
jest.mock("../api/products-api", () => ({
  productsApi: { barcodeQueue: jest.fn(), lookup: jest.fn(), addBarcode: jest.fn(), removeBarcode: jest.fn(), makeBarcodes: jest.fn(), detail: jest.fn() },
}));
const api = productsApi as jest.Mocked<typeof productsApi>;
const product = (id: string, name: string) => ({
  id, name, genericName: null, manufacturer: null, brandName: null, unit: "Tube", unitsPerPack: 1, packLabel: null,
  sellingPrice: "100", qtyOnHand: 20, barcodes: [],
});

beforeEach(() => {
  jest.clearAllMocks();
  window.scrollTo = jest.fn() as never;
  api.barcodeQueue.mockResolvedValue({ items: [product("p1", "Savlon liquid"), product("p2", "Crepe bandage")], total: 2 } as never);
  api.lookup.mockResolvedValue({ match: null } as never);
  api.addBarcode.mockResolvedValue([{ id: "c1", code: "4792029330416", quantity: 1, isPrimary: true, label: null }] as never);
});

const box = () => screen.findByPlaceholderText("Waiting for a scan");
const heading = (name: string) => screen.findByRole("heading", { name });

describe("scan barcodes", () => {
  it("saves each scan and brings up the next product", async () => {
    render(<ScanBarcodesPage />);
    await heading("Savlon liquid");
    await userEvent.type(await box(), "4792029330416{Enter}");
    await heading("Crepe bandage");
    expect(api.addBarcode).toHaveBeenCalledTimes(1);
    expect(api.addBarcode).toHaveBeenCalledWith("p1", { code: "4792029330416", quantity: 1, moveHere: false });
    expect(await box()).toHaveFocus();
  });

  it("changes nothing when the code is another product's, until told to move it", async () => {
    api.lookup.mockResolvedValue({ match: { product: { id: "x", name: "Budecort 200", rangeStatus: "RANGED" }, quantity: 1, label: null } } as never);
    render(<ScanBarcodesPage />);
    await heading("Savlon liquid");
    await userEvent.type(await box(), "4792029330416{Enter}");
    expect(await screen.findByText(/That code belongs to Budecort 200/)).toBeInTheDocument();
    expect(api.addBarcode).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Move it here" }));
    await waitFor(() => expect(api.addBarcode).toHaveBeenCalledWith("p1", { code: "4792029330416", quantity: 1, moveHere: true }));
  });
});
