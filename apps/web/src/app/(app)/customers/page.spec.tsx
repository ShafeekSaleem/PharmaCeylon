import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import CustomersPage from "./page";
import { prescriptionLine } from "./customer-row-display";
import type { CustomerListItem } from "./types";
import { customersCsv } from "./utils";

const apiJson = jest.fn();
jest.mock("@/lib/auth-client", () => ({ apiJson: (...args: unknown[]) => apiJson(...args) }));
const push = jest.fn();
const replace = jest.fn();
let search = new URLSearchParams();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push }),
  useSearchParams: () => search,
}));
let permissionKeys = ["customers.create", "customers.manage"];
jest.mock("@/lib/permissions", () => ({
  usePermissions: () => ({ permissionKeys, loading: false }),
}));
jest.mock("./components/customer-form-modal", () => ({ CustomerFormModal: () => null }));
let roles = ["owner"];
jest.mock("@/lib/use-role-access", () => ({
  useRoleAccess: () => ({
    user: null,
    userRoles: roles,
    canAccess: (allowed: string[]) => allowed.some((r) => roles.includes(r)),
  }),
}));

function customer(overrides: Partial<CustomerListItem> = {}): CustomerListItem {
  return {
    id: "c1",
    fullName: "Gayani Silva",
    phone: "0771234513",
    email: null,
    address: null,
    notes: null,
    isActive: true,
    createdAt: "2026-01-05T00:00:00Z",
    _count: { sales: 43, prescriptions: 3 },
    lastVisitAt: "2026-12-08T04:00:00Z",
    spend: "112400.00",
    activePrescriptions: 2,
    nextPrescriptionEnd: "2026-12-15T00:00:00.000Z",
    ...overrides,
  };
}

beforeEach(() => {
  push.mockReset();
  replace.mockReset();
  search = new URLSearchParams();
  permissionKeys = ["customers.create", "customers.manage"];
  roles = ["owner"];
  apiJson.mockReset();
  apiJson.mockResolvedValue({
    items: [customer(), customer({ id: "c2", fullName: "Dilani Gunasekara", isActive: false, _count: { sales: 0, prescriptions: 0 }, lastVisitAt: null, spend: "0.00", activePrescriptions: 0, nextPrescriptionEnd: null })],
    total: 2,
    page: 1,
    pageSize: 25,
  });
});

it("shows last visit, what they bought and prescriptions, as on the board", async () => {
  render(<CustomersPage />);
  expect(await screen.findByText("43 visits")).toBeInTheDocument();
  expect(screen.getByText("LKR 112,400.00 in total")).toBeInTheDocument();
  expect(screen.getByText("2 active")).toBeInTheDocument();
  expect(screen.getByText("Never")).toBeInTheDocument();
  expect(screen.getByText("No purchases")).toBeInTheDocument();
  expect(screen.getAllByText("Inactive")).toHaveLength(2); // the chip and the badge
  expect(screen.getByText(/2 customers · what they bought/)).toBeInTheDocument();
});

it("filters by status with chips", async () => {
  render(<CustomersPage />);
  await screen.findByText("43 visits");
  fireEvent.click(screen.getByRole("button", { name: /^Inactive/ }));
  await waitFor(() => expect(apiJson.mock.calls.at(-1)?.[0]).toContain("status=inactive"));
});

it("shows what a customer owes, and the Owes money chip filters to them (#365)", async () => {
  apiJson.mockResolvedValue({
    items: [customer({ owes: "14200.00" }), customer({ id: "c2", fullName: "Amaya Dias", owes: "0.00" })],
    total: 2,
    page: 1,
    pageSize: 25,
    owesCount: 6,
    owesTotal: "38400.00",
  });
  render(<CustomersPage />);
  expect(await screen.findByText("LKR 14,200.00")).toBeInTheDocument();
  expect(screen.getByText("—")).toBeInTheDocument();
  expect(screen.getByText(/LKR 38,400.00 owed on credit by 6 customers/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /^Owes money/ }));
  await waitFor(() => expect(apiJson.mock.calls.at(-1)?.[0]).toContain("status=owes"));
});

it("flags a prescription that runs out within two weeks only", () => {
  const today = new Date(2026, 11, 8);
  expect(prescriptionLine(customer(), today)).toEqual({ main: "2 active", runsOut: "Runs out 15 Dec" });
  expect(prescriptionLine(customer({ nextPrescriptionEnd: "2027-03-01T00:00:00.000Z" }), today).runsOut).toBeNull();
  expect(prescriptionLine(customer({ activePrescriptions: 0, nextPrescriptionEnd: null }), today).main).toBe("None active");
});

it("opens a customer's own page from the row, and sends an old ?open= link there (C1 #397)", async () => {
  search = new URLSearchParams("open=c9");
  render(<CustomersPage />);
  expect(replace).toHaveBeenCalledWith("/customers/c9");
  fireEvent.click(await screen.findByText("Gayani Silva"));
  expect(push).toHaveBeenCalledWith("/customers/c1");
});

describe("loyalty on the directory (C1 #397)", () => {
  beforeEach(() => {
    permissionKeys = ["customers.manage", "loyalty.view"];
    apiJson.mockImplementation((url: string) => {
      if (url === "/loyalty/settings") {
        return Promise.resolve({
          enabled: true,
          tiers: [
            { id: "tier-member", rank: 0, name: "Member" },
            { id: "tier-gold", rank: 2, name: "Gold" },
          ],
        });
      }
      if (url.startsWith("/loyalty/members")) {
        return Promise.resolve({
          items: [
            { customerId: "c1", status: "active", tier: { id: "tier-gold", name: "Gold", rank: 2 }, pointsBalance: 1250, priority: true, qualifyingSpend: "96850.00" },
            { customerId: "c2", status: "left", tier: null, pointsBalance: 0, priority: false, qualifyingSpend: "0.00" },
          ],
        });
      }
      return Promise.resolve({ items: [customer(), customer({ id: "c2", fullName: "Amaya Dias" })], total: 2, page: 1, pageSize: 25 });
    });
  });

  it("shows each member's tier and points, and nothing for someone who left", async () => {
    render(<CustomersPage />);
    expect(await screen.findByText("1,250 pts")).toBeInTheDocument();
    const row = screen.getByText("1,250 pts").closest("tr") as HTMLElement;
    expect(within(row).getByText("Gold")).toBeInTheDocument();
    const left = screen.getByText("Amaya Dias").closest("tr") as HTMLElement;
    expect(within(left).queryByText(/pts/)).toBeNull();
    expect(apiJson).toHaveBeenCalledWith("/loyalty/members?customerIds=c1,c2");
  });

  it("filters to members, or to one tier", async () => {
    render(<CustomersPage />);
    await screen.findByText("1,250 pts");
    fireEvent.click(screen.getByRole("button", { name: /^Members/ }));
    await waitFor(() => expect(apiJson.mock.calls.some(([u]) => String(u).includes("loyalty=members"))).toBe(true));
    fireEvent.click(screen.getByRole("button", { name: /^Gold/ }));
    await waitFor(() => expect(apiJson.mock.calls.some(([u]) => String(u).includes("loyalty=tier-gold"))).toBe(true));
  });

  it("filters to the follow-up lists: close to next tier, lapsing and points expiring", async () => {
    render(<CustomersPage />);
    await screen.findByText("1,250 pts");
    fireEvent.click(screen.getByRole("button", { name: /^Close to next tier/ }));
    await waitFor(() => expect(apiJson.mock.calls.some(([u]) => String(u).includes("loyalty=close"))).toBe(true));
    fireEvent.click(screen.getByRole("button", { name: /^Lapsing \(no visit 90 days\)/ }));
    await waitFor(() => expect(apiJson.mock.calls.some(([u]) => String(u).includes("loyalty=lapsing"))).toBe(true));
    fireEvent.click(screen.getByRole("button", { name: /^Points expiring in 30 days/ }));
    await waitFor(() => expect(apiJson.mock.calls.some(([u]) => String(u).includes("loyalty=expiring"))).toBe(true));
  });

  it("shows 12-month spend and the export to the owner and managers only", async () => {
    render(<CustomersPage />);
    await screen.findByText("1,250 pts");
    expect(screen.getByText("12-month spend")).toBeInTheDocument();
    expect(screen.getByText("LKR 96,850.00")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Export CSV/ })).toBeInTheDocument();
  });

  it("hides 12-month spend and the export from a cashier", async () => {
    roles = ["cashier"];
    render(<CustomersPage />);
    await screen.findByText("1,250 pts");
    expect(screen.queryByText("12-month spend")).toBeNull();
    expect(screen.queryByRole("button", { name: /Export CSV/ })).toBeNull();
  });

  it("leaves loyalty off for staff without access to it", async () => {
    permissionKeys = ["customers.manage"];
    render(<CustomersPage />);
    await screen.findByText("Gayani Silva");
    expect(apiJson.mock.calls.every(([u]) => !String(u).startsWith("/loyalty"))).toBe(true);
    expect(screen.queryByRole("button", { name: /^Members/ })).toBeNull();
  });
});

describe("CSV export", () => {
  const rows = [customer(), customer({ id: "c2", fullName: "Amaya Dias" })];

  it("adds tier, points and 12-month spend for members when loyalty is shown", () => {
    const csv = customersCsv(rows, new Map([["c1", { tier: "Gold", pointsBalance: 1250, qualifyingSpend: "96850.00" }]]));
    const [header, gayani, amaya] = csv.split("\r\n");
    expect(header).toContain('"Tier","Points","12-month spend (LKR)"');
    expect(gayani).toContain('"Gold","1250","96850.00"');
    expect(amaya).toContain('"","",""');
  });

  it("leaves the loyalty columns out otherwise", () => {
    expect(customersCsv(rows).split("\r\n")[0]).not.toContain("Tier");
  });
});
