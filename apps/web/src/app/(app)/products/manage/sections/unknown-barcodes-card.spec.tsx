import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { productsApi } from "../../api/products-api";
import { UnknownBarcodesCard } from "./unknown-barcodes-card";

const push = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
jest.mock("../../api/products-api", () => ({
  productsApi: { unknownBarcodes: jest.fn(), ignoreUnknownBarcode: jest.fn(), addBarcode: jest.fn() },
}));
const api = productsApi as jest.Mocked<typeof productsApi>;
const code = { id: "u1", code: "4791234567898", scans: 2, branchName: "Kandy", lastScannedAt: "2027-01-02T05:23:00.000Z", register: null };

beforeEach(() => {
  jest.clearAllMocks();
  api.unknownBarcodes.mockResolvedValue({ items: [code], total: 1 } as never);
  api.ignoreUnknownBarcode.mockResolvedValue({} as never);
});

describe("codes counters scanned that no product has", () => {
  it("opens the add panel on the code", async () => {
    render(<UnknownBarcodesCard canWrite />);
    expect(await screen.findByText(/Scanned 2 times · Kandy/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add product" }));
    expect(push).toHaveBeenCalledWith("/products?add=4791234567898");
  });

  it("ignores one for good", async () => {
    render(<UnknownBarcodesCard canWrite />);
    await userEvent.click(await screen.findByRole("button", { name: /barcode 4791234567898/ }));
    await userEvent.click(await screen.findByText("Ignore it"));
    await waitFor(() => expect(api.ignoreUnknownBarcode).toHaveBeenCalledWith("u1"));
    expect(await screen.findByText(/won't be listed again/)).toBeInTheDocument();
  });

  it("shows nothing when there is nothing to do, and no buttons to who can't change products", async () => {
    const { unmount } = render(<UnknownBarcodesCard canWrite={false} />);
    await screen.findByText("4791234567898");
    expect(screen.queryByRole("button", { name: "Add product" })).toBeNull();
    unmount();
    api.unknownBarcodes.mockResolvedValue({ items: [], total: 0 } as never);
    const { container } = render(<UnknownBarcodesCard canWrite />);
    await waitFor(() => expect(api.unknownBarcodes).toHaveBeenCalledTimes(2));
    expect(container).toBeEmptyDOMElement();
  });
});
