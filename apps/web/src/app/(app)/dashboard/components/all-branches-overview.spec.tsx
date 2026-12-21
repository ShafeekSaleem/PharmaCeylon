import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { apiJson, fetchTenantBranches } from "@/lib/auth-client";
import { AllBranchesOverview } from "./all-branches-overview";

let mockRole = "owner";
const mockIds = ["colombo", "kandy", "unassigned"];
const mockAuth = {
  branchId: "colombo",
  setBranchId: jest.fn(),
  user: {
    branchRoles: mockIds
      .slice(0, 2)
      .map((branchId) => ({ branchId, role: "owner" })),
  },
};

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn() }),
}));
jest.mock("@/lib/use-auth", () => ({ useAuth: () => mockAuth }));
jest.mock("@/lib/permissions", () => ({
  usePermissions: () => ({
    permissionKeys:
      mockRole === "owner"
        ? ["reports.view", "analytics.view"]
        : ["purchasing.view"],
  }),
}));
jest.mock("@/lib/auth-client", () => ({
  apiJson: jest.fn(),
  fetchTenantBranches: jest.fn(),
  fetchTenantDisplayName: jest.fn().mockResolvedValue("Sample Pharmacy"),
}));
jest.mock("../hooks/use-daily-work", () => ({ useDailyWork: () => ({}) }));
jest.mock("./sales-trend-card", () => ({ SalesTrendCard: () => null }));

const request = jest.mocked(apiJson);
const ordersPath = "/purchasing/purchase-orders";
const payablesPath = "/analytics/financial-snapshot";
const marginPath = "/reports/margin-by-product?period=today&scope=tenant";
const pulsePath = "/analytics/sales-pulse";

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-11T20:00:00Z"));
  jest
    .mocked(fetchTenantBranches)
    .mockResolvedValue(
      mockIds.map((id) => ({
        id,
        name: id,
        code: id,
        city: null,
        timezone: "Asia/Colombo",
      })),
    );
});

afterEach(() => jest.restoreAllMocks());

function renderRole(role: string) {
  mockRole = role;
  mockAuth.user.branchRoles = mockIds
    .slice(0, 2)
    .map((branchId) => ({ branchId, role }));
  render(<AllBranchesOverview />);
}

it("titles an owner's view All branches and shows the business-wide Money today card", async () => {
  request.mockImplementation(async (path) => {
    if (path === payablesPath)
      return {
        receivablesOutstanding: 900,
        receivablesCustomerCount: 4,
        receivablesAge: { under30: 500, from30To60: 300, over60: 100 },
        payablesOutstanding: 1200,
        payablesSupplierCount: 2,
        payablesInvoiceCount: 3,
        payablesDue: { overdue: 200, nextSevenDays: 400, later: 600 },
        scope: "tenant",
      };
    if (path === marginPath) return [{ revenue: "1000", margin: "250" }];
    if (path === pulsePath)
      return {
        paymentMix: [
          { method: "cash", value: 600 },
          { method: "card", value: 400 },
        ],
        paymentMixScope: "today",
      };
    throw new Error("Unavailable");
  });
  renderRole("owner");

  expect(screen.getByRole("heading", { level: 1, name: "All branches" })).toBeInTheDocument();
  await screen.findByText("You owe suppliers");
  expect(screen.getByRole("heading", { name: "Money today" })).toBeInTheDocument();
  expect(screen.getByText("2 suppliers · 3 invoices")).toBeInTheDocument();
  expect(screen.getByText("200 overdue")).toBeInTheDocument();
  expect(screen.getByText("4 customers on credit")).toBeInTheDocument();
  expect(screen.getByText("100 over 60 days")).toBeInTheDocument();
  expect(await screen.findByText("Gross profit 250 · 25.0% margin")).toBeInTheDocument();
  expect(
    await screen.findByRole("img", { name: "Cash 60 percent, Card 40 percent" }),
  ).toBeInTheDocument();
  expect(screen.getByText("Card 40%")).toBeInTheDocument();
  expect(screen.getByText(/ · 2 branches · Updated just now$/)).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Expiring soon" })).toBeNull();
  // The default view is four cards that fit one screen (Dec 19): no tile row, no counters card,
  // no deliveries card until someone adds them in Customise.
  expect(screen.queryByRole("list", { name: "All branches signals" })).toBeNull();
  expect(screen.queryByRole("heading", { name: "Branches and counters" })).toBeNull();
  expect(screen.queryByRole("heading", { name: "Deliveries this week" })).toBeNull();
  expect(screen.getByRole("heading", { name: "Branch performance" })).toBeInTheDocument();
  expect(
    request.mock.calls.filter(([path]) => path === payablesPath),
  ).toHaveLength(1);
  expect(request.mock.calls.some(([path]) => path === ordersPath)).toBe(false);
});

it("titles a manager's view My branches and lists this week's deliveries across their branches", async () => {
  request.mockImplementation(async (path, options) => {
    // Deliveries this week is added in Customise (Dec 19); this manager has added it.
    if (path === "/dashboard/layout")
      return {
        widgets: [
          { key: "view:branches", x: 0, y: 0 },
          { key: "card:branches:performance", x: 0, y: 0 },
          { key: "card:branches:sales-trend", x: 1, y: 0 },
          { key: "card:branches:money", x: 1, y: 1 },
          { key: "card:branches:deliveries", x: 1, y: 2 },
        ],
        updatedAt: "2026-12-19T00:00:00Z",
      };
    if (path !== ordersPath) throw new Error("Unavailable");
    const branch = new Headers(options?.headers).get("x-branch-id");
    const po = (id: string, status: string, expectedOn: string) => ({
      id,
      poNumber: `PO-${id}`,
      supplier: { name: `Supplier ${id}` },
      status,
      expectedOn,
    });
    return branch === "colombo"
      ? [
          po("c1", "issued", "2026-12-12T00:00:00.000Z"),
          po("c2", "issued", "2026-12-11"),
          po("c3", "draft", "2026-12-12"),
        ]
      : [
          po("k1", "partially_received", "2026-12-12"),
          po("k2", "issued", "2026-12-25"),
        ];
  });
  renderRole("manager");

  expect(screen.getByRole("heading", { level: 1, name: "My branches" })).toBeInTheDocument();
  const deliveries = await screen.findByRole("list", { name: "Deliveries this week" });
  const rows = within(deliveries).getAllByRole("link");
  expect(rows.map((row) => row.textContent)).toEqual([
    "Supplier c2PO-c2 · colombo1 day late",
    "Supplier c1PO-c1 · colomboToday",
    "Supplier k1PO-k1 · kandyToday",
  ]);
  expect(rows[0]).toHaveAttribute("href", "/purchasing?po=c2");
  expect(screen.queryByRole("list", { name: "My branches signals" })).toBeNull();
  expect(screen.getByRole("heading", { name: "Expiring soon" })).toBeInTheDocument();
  expect(
    request.mock.calls
      .filter(([path]) => path === ordersPath)
      .map(([, options]) => new Headers(options?.headers).get("x-branch-id")),
  ).toEqual(["colombo", "kandy"]);
  expect(
    request.mock.calls.some(([path]) =>
      [payablesPath, marginPath, pulsePath].includes(String(path)),
    ),
  ).toBe(false);
});

it("customises All branches like Current branch: key figures, the gallery and hiding, saved for this view only", async () => {
  const user = userEvent.setup();
  const saved = [{ key: "branch.sales-trend", x: 8, y: 0 }];
  request.mockImplementation(async (path, options) => {
    if (path !== "/dashboard/layout") throw new Error("Unavailable");
    if (options?.method === "PUT") return JSON.parse(String(options.body));
    return { widgets: saved, updatedAt: "2026-12-18T00:00:00Z" };
  });
  renderRole("owner");

  await user.click(await screen.findByRole("button", { name: "Customise" }));
  expect(screen.getByText(/Customising the All branches view/)).toBeInTheDocument();
  expect(screen.getByText(/the page never has gaps/)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Key figure 4" }));
  await user.click(screen.getByRole("option", { name: "Completed sales" }));
  // Dec 21: the same gallery as Current branch, with this view's widgets to add.
  await user.click(screen.getByRole("button", { name: "Add a widget" }));
  await user.click(screen.getByRole("button", { name: "Add Branches and counters" }));
  await user.click(screen.getByRole("button", { name: "Add Stock gaps by branch" }));
  await user.click(screen.getByRole("button", { name: "Done" }));
  await user.click(screen.getByRole("button", { name: "Hide Branch performance" }));
  await user.click(screen.getByRole("button", { name: "Save layout" }));

  await waitFor(() =>
    expect(request.mock.calls.some(([, options]) => options?.method === "PUT")).toBe(true),
  );
  const put = request.mock.calls.find(([, options]) => options?.method === "PUT")!;
  const keys = JSON.parse(String(put[1]!.body)).widgets.map(
    (widget: { key: string }) => widget.key,
  );
  expect(keys).toEqual(
    expect.arrayContaining([
      "branch.sales-trend",
      "view:branches",
      "figure:branches:completed-sales",
      "canvas:branches",
      "tile:branches:branches.counters",
      "tile:branches:branches.stock",
      "tile:branches:branch.sales-trend",
    ]),
  );
  expect(keys).not.toContain("tile:branches:branches.performance");
  expect(screen.queryByRole("heading", { name: "Branch performance" })).toBeNull();
  expect(screen.getByRole("heading", { name: "Branches and counters" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Stock gaps by branch" })).toBeInTheDocument();
});
