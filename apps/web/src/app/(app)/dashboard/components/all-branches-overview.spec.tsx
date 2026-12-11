import { render, screen } from "@testing-library/react";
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

it("loads company-wide payables once for an owner and skips branch deliveries", async () => {
  request.mockImplementation(async (path) => {
    if (path === payablesPath)
      return { payablesOutstanding: 1200, payablesSupplierCount: 2 };
    throw new Error("Unavailable");
  });
  renderRole("owner");

  await screen.findByText("Outstanding payables · 2 suppliers company-wide");
  await screen.findByText("2 accessible branches", { exact: false });
  expect(
    request.mock.calls.filter(([path]) => path === payablesPath),
  ).toHaveLength(1);
  expect(request.mock.calls.some(([path]) => path === ordersPath)).toBe(false);
});

it("counts due and overdue deliveries for a manager’s assigned branches at local midnight", async () => {
  request.mockImplementation(async (path, options) => {
    if (path !== ordersPath) throw new Error("Unavailable");
    const branch = new Headers(options?.headers).get("x-branch-id");
    return branch === "colombo"
      ? [
          { status: "issued", expectedOn: "2026-12-12T00:00:00.000Z" },
          { status: "issued", expectedOn: "2026-12-11" },
          { status: "draft", expectedOn: "2026-12-12" },
        ]
      : [
          { status: "partially_received", expectedOn: "2026-12-12" },
          { status: "issued", expectedOn: "2026-12-13" },
        ];
  });
  renderRole("manager");

  await screen.findByText("2 due today");
  expect(screen.getByText("1 overdue deliveries")).toBeInTheDocument();
  expect(
    request.mock.calls
      .filter(([path]) => path === ordersPath)
      .map(([, options]) => new Headers(options?.headers).get("x-branch-id")),
  ).toEqual(["colombo", "kandy"]);
  expect(request.mock.calls.some(([path]) => path === payablesPath)).toBe(
    false,
  );
});
