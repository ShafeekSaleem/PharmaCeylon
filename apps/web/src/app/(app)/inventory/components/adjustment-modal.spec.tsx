import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { apiJson } from "@/lib/auth-client";
import { useBranchRollout } from "@/lib/branch-rollout";
import { AdjustmentModal } from "./adjustment-modal";

jest.mock("@/lib/auth-client", () => ({ apiJson: jest.fn() }));
jest.mock("@/lib/branch-rollout", () => ({ useBranchRollout: jest.fn() }));
jest.mock("@/lib/permissions", () => ({ usePermissions: () => ({ canSelfApprove: true }) }));
jest.mock("../hooks/use-inventory-access", () => ({
  useInventoryAccess: () => ({ ready: true, canAdjustIn: true, canWriteOff: true, canViewCost: true }),
}));
jest.mock("../hooks/use-inventory-stock", () => ({
  useInventoryStock: () => ({ hasBranch: true, rows: [
    { productId: "p1", qtyOnHand: 10, availableQty: 10, startingPrice: "150.00", product: { id: "p1", name: "Paracetamol", sku: "P1" } },
  ] }),
}));
jest.mock("../hooks/use-inventory-batches", () => ({
  useInventoryBatches: () => ({ loading: false, rows: [
    { id: "b1", batchNo: "B1", expiryDate: "2028-01-01", qtyOnHand: 10, quarantinedQty: 0, reservedQty: 0, costPrice: "1.00" },
  ] }),
}));

function rollout(state: "not_live" | "live" | "fallback" | null) {
  jest.mocked(useBranchRollout).mockReturnValue({
    rollout: state ? { state, liveSince: null, fallback: null } : null,
    loading: false, resolved: state !== null, failed: false,
  } as never);
}

beforeEach(() => {
  jest.mocked(apiJson).mockReset();
  jest.mocked(apiJson).mockImplementation(async (path: string) =>
    path.startsWith("/inventory/write-offs/policy") ? { threshold: null } : { held: true });
});

const open = () => render(<AdjustmentModal open onClose={jest.fn()} onSuccess={jest.fn()} initialProductId="p1" initialBatchId="b1" />);

it("at a live branch hands added stock to the counter and never posts it", () => {
  rollout("live");
  open();
  fireEvent.click(screen.getByRole("radio", { name: /Found extra stock/ }));
  expect(screen.getByText(/Add stock at/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Add stock" })).toBeDisabled();
});

it.each(["live", null] as const)("sends a write-off for approval, never a direct post, when the branch is %s", async (state) => {
  rollout(state);
  open();
  fireEvent.click(screen.getByRole("radio", { name: /Lost or missing/ }));
  const send = await screen.findByRole("button", { name: "Send for approval" });
  fireEvent.click(send);
  await waitFor(() => expect(apiJson).toHaveBeenCalledWith("/inventory/adjustment-requests", expect.objectContaining({ method: "POST" })));
  expect(apiJson).not.toHaveBeenCalledWith("/inventory/adjustments", expect.anything());
});

it.each(["not_live", "fallback"] as const)("still posts directly when the branch is %s", async (state) => {
  rollout(state);
  open();
  fireEvent.click(screen.getByRole("radio", { name: /Found extra stock/ }));
  expect(screen.queryByText(/Add stock at/)).toBeNull();
  expect(screen.getByRole("button", { name: "Add stock" })).toBeInTheDocument();
});

it("posts a write-off directly during an owner's fallback (review on #288)", async () => {
  rollout("fallback");
  jest.mocked(apiJson).mockImplementation(async (path: string) =>
    path.startsWith("/inventory/write-offs/policy") ? { threshold: null } : { held: false });
  open();
  fireEvent.click(screen.getByRole("radio", { name: /Lost or missing/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Write off" }));
  await waitFor(() => expect(apiJson).toHaveBeenCalledWith("/inventory/adjustments", expect.objectContaining({ method: "POST" })));
  expect(apiJson).not.toHaveBeenCalledWith("/inventory/adjustment-requests", expect.anything());
});

it("starts a new batch at the product's price, and keeps what someone types, also when cleared", () => {
  rollout("not_live");
  open();
  fireEvent.click(screen.getByRole("radio", { name: /Opening stock/ }));
  const price = screen.getByLabelText("Selling price");
  expect(price).toHaveValue(150);
  fireEvent.change(price, { target: { value: "" } });
  expect(price).toHaveValue(null);
  fireEvent.change(price, { target: { value: "140" } });
  expect(price).toHaveValue(140);
});
