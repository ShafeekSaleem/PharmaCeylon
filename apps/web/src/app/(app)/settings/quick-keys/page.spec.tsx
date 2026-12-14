import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "@/lib/api-error";
import QuickKeysSettingsPage from "./page";
import { quickKeysApi, type QuickKeyView, type QuickKeysView } from "./quick-keys-api";
import { addKey, moveKey, removeKey } from "./quick-keys-model";

jest.mock("@/lib/auth-client", () => ({
  apiJson: jest.fn(),
  fetchTenantBranches: jest.fn(() =>
    Promise.resolve([
      { id: "branch-1", code: "CMB", name: "Colombo — Main", city: null, timezone: "Asia/Colombo" },
      { id: "branch-2", code: "KDY", name: "Kandy", city: null, timezone: "Asia/Colombo" },
    ]),
  ),
}));
jest.mock("@/lib/use-auth", () => ({
  useAuth: () => ({
    branchId: "branch-1",
    user: { id: "me", branchRoles: [{ branchId: "branch-1", role: "owner", roleId: "r" }] },
    setBranchId: jest.fn(),
  }),
}));
jest.mock("./quick-keys-api", () => ({
  quickKeysApi: { get: jest.fn(), describe: jest.fn(), save: jest.fn(), search: jest.fn(), suggested: jest.fn() },
}));
const api = quickKeysApi as jest.Mocked<typeof quickKeysApi>;
const MAX_KEYS = 6;

const key = (n: number, name: string, extra: Partial<QuickKeyView> = {}): QuickKeyView => ({
  key: n,
  productId: `p-${n}`,
  name,
  strength: null,
  unit: "strip",
  packLabel: null,
  sellingPrice: "96.00",
  available: 40,
  problem: null,
  ...extra,
});
const saved: QuickKeysView = {
  branchId: "branch-1",
  version: 3,
  updatedAt: "2026-12-06T08:50:00.000Z",
  keys: [
    key(1, "Panadol 500mg Tablets"),
    key(2, "Siddhalepa Balm 25g", { unit: "jar", sellingPrice: null, available: 0, problem: "out_of_stock" }),
    key(3, "Piriton 4mg Tablets", { sellingPrice: null, available: 0, problem: "inactive" }),
  ],
};

beforeEach(() => {
  jest.clearAllMocks();
  api.get.mockResolvedValue(saved);
  api.search.mockResolvedValue({ items: [], total: 0, skip: 0, take: 8 });
  api.suggested.mockResolvedValue([]);
});

async function renderPage() {
  render(<QuickKeysSettingsPage />);
  await screen.findByRole("region", { name: "Quick keys" });
}

const rows = () => within(screen.getByRole("region", { name: "Quick keys" })).getAllByRole("listitem");

describe("Settings › Quick keys", () => {
  it("shows each key as the counter will, and says in words when one can't add its product", async () => {
    await renderPage();
    const [first, second, third] = rows();
    expect(first).toHaveTextContent("Ctrl 1");
    expect(first).toHaveTextContent("Panadol 500mg Tablets");
    expect(first).toHaveTextContent("Sold per strip");
    expect(first).toHaveTextContent("LKR 96.00");
    expect(first).toHaveTextContent("40 in stock");
    expect(second).toHaveTextContent("Out of stock");
    expect(third).toHaveTextContent("Inactive · can't be sold");
    // Three empty keys: the first takes the search, the rest wait their turn.
    expect(screen.getByLabelText("Add a product")).toBeInTheDocument();
    expect(screen.getAllByText(/keys fill in order/)).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Save quick keys" })).toBeDisabled();
  });

  it("reorders and removes keys, then saves the list with the version it loaded", async () => {
    api.save.mockResolvedValue({ ...saved, version: 4, keys: [key(1, "Siddhalepa Balm 25g")] });
    await renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Move Siddhalepa Balm 25g up" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove Piriton 4mg Tablets" }));
    expect(rows()[0]).toHaveTextContent("Siddhalepa Balm 25g");
    expect(rows()[0]).toHaveTextContent("Ctrl 1");
    fireEvent.click(screen.getByRole("button", { name: "Save quick keys" }));
    await waitFor(() => expect(api.save).toHaveBeenCalledWith("branch-1", 3, ["p-2", "p-1"]));
    expect(await screen.findByRole("status")).toHaveTextContent("The counters pick it up");
  });

  it("adds a searched product to the next key, described before it is saved", async () => {
    jest.useFakeTimers();
    api.search.mockResolvedValue({
      items: [{ id: "p-9", name: "ORS Sachet Orange", qtyOnHand: 210, requiresPrescription: false, isControlled: false }],
      total: 1,
      skip: 0,
      take: 8,
    } as never);
    api.describe.mockResolvedValue({
      ...saved,
      keys: [...saved.keys, key(4, "ORS Sachet Orange", { productId: "p-9", sellingPrice: "35.00", available: 210 })],
    });
    await act(async () => {
      render(<QuickKeysSettingsPage />);
    });
    fireEvent.change(screen.getByLabelText("Add a product"), { target: { value: "ors" } });
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    fireEvent.click(screen.getByRole("button", { name: /ORS Sachet Orange/ }));
    await act(async () => undefined);
    expect(api.describe).toHaveBeenCalledWith("branch-1", ["p-1", "p-2", "p-3", "p-9"]);
    expect(rows()[3]).toHaveTextContent("Ctrl 4");
    expect(rows()[3]).toHaveTextContent("LKR 35.00");
    jest.useRealTimers();
  });

  it("says what to do when someone else saved first", async () => {
    api.save.mockRejectedValue(new ApiError("stale", 409, null));
    await renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Remove Piriton 4mg Tablets" }));
    fireEvent.click(screen.getByRole("button", { name: "Save quick keys" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Someone else changed this branch's quick keys");
  });
});

describe("quick keys model", () => {
  it("moves, removes and adds within six keys, never twice", () => {
    expect(moveKey(["a", "b", "c"], 2, -1)).toEqual(["a", "c", "b"]);
    expect(moveKey(["a", "b"], 0, -1)).toEqual(["a", "b"]);
    expect(removeKey(["a", "b", "c"], 1)).toEqual(["a", "c"]);
    expect(addKey(["a"], "a")).toEqual(["a"]);
    expect(addKey(["a", "b", "c", "d", "e", "f"], "g")).toHaveLength(6);
  });

  it("offers starter keys for the empty slots and puts them on the keys without saving (OB1 C4)", async () => {
    api.suggested.mockResolvedValue([
      { ...key(1, "Panadol 500mg Tablets"), why: "best_seller", soldLast30Days: 214 },
      { ...key(4, "Jeevanee ORS Sachet"), why: "counter_favourite" },
      { ...key(5, "Elastoplast Fabric Plasters"), why: "in_stock" },
    ]);
    api.describe.mockImplementation(async (_b, ids) => ({
      ...saved,
      keys: ids.map((id, i) => key(i + 1, id === "p-4" ? "Jeevanee ORS Sachet" : id === "p-5" ? "Elastoplast Fabric Plasters" : `Key ${id}`)),
    }));
    await renderPage();
    const card = await screen.findByRole("region", { name: "Suggested keys" });
    // Panadol is already on Ctrl 1, so only the other two are offered.
    expect(within(card).queryByText("Panadol 500mg Tablets")).not.toBeInTheDocument();
    expect(within(card).getByText("Often asked for at the counter")).toBeInTheDocument();
    expect(within(card).getByText("In stock here")).toBeInTheDocument();
    fireEvent.click(within(card).getByRole("button", { name: "Use these for the empty keys" }));
    await waitFor(() => expect(rows()).toHaveLength(MAX_KEYS));
    expect(rows()[3]).toHaveTextContent("Jeevanee ORS Sachet");
    expect(rows()[4]).toHaveTextContent("Elastoplast Fabric Plasters");
    expect(api.save).not.toHaveBeenCalled();
    expect(screen.queryByRole("region", { name: "Suggested keys" })).not.toBeInTheDocument();
  });
});
