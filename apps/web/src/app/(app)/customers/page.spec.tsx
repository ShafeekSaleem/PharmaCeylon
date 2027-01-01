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
    views: { all: 23, owes: 21, refill: 3, active: 21, inactive: 2 },
    refillDue: { count: 3, by: "2026-12-22" },
  });
});

it("shows last visit, what they bought and prescriptions, as on the board", async () => {
  render(<CustomersPage />);
  expect(await screen.findByText("43 visits")).toBeInTheDocument();
  expect(screen.getByText("LKR 112,400.00")).toBeInTheDocument();
  expect(screen.getByText("2 active")).toBeInTheDocument();
  expect(screen.getByText("Never")).toBeInTheDocument();
  expect(screen.getAllByText("Inactive")).toHaveLength(2); // the chip and the badge
  expect(screen.getByText("23 customers")).toBeInTheDocument();
  expect(screen.getByText("3 have a prescription running out by 22 Dec")).toBeInTheDocument();
});

it("filters by status with chips, each saying how many it holds", async () => {
  render(<CustomersPage />);
  await screen.findByText("43 visits");
  expect(screen.getByRole("button", { name: /^All\s*23$/ })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByRole("button", { name: /^Inactive\s*2$/ }));
  await waitFor(() => expect(apiJson.mock.calls.at(-1)?.[0]).toContain("status=inactive"));
  fireEvent.click(screen.getByRole("button", { name: /^Refill due\s*3$/ }));
  await waitFor(() => expect(apiJson.mock.calls.at(-1)?.[0]).toContain("status=refill"));
  // Pressing the applied chip again goes back to everyone.
  fireEvent.click(screen.getByRole("button", { name: /^Refill due\s*3$/ }));
  await waitFor(() => expect(apiJson.mock.calls.at(-1)?.[0]).not.toContain("status="));
});

it("narrows the list from the Filter menu on Apply, and clears it again", async () => {
  render(<CustomersPage />);
  await screen.findByText("43 visits");
  fireEvent.click(screen.getByRole("button", { name: "Filter" }));
  const menu = screen.getByRole("dialog", { name: "Customer filters" });
  fireEvent.click(within(menu).getByRole("button", { name: /^Owes/ }));
  fireEvent.click(screen.getByRole("option", { name: "Over 90 days old" }));
  fireEvent.click(within(menu).getByRole("button", { name: /^Last visit/ }));
  fireEvent.click(screen.getByRole("option", { name: "Never" }));
  expect(apiJson.mock.calls.some(([u]) => String(u).includes("owes=over90"))).toBe(false);
  fireEvent.click(within(menu).getByRole("button", { name: "Apply" }));
  await waitFor(() => expect(apiJson.mock.calls.at(-1)?.[0]).toContain("owes=over90&lastVisit=never"));
  expect(screen.queryByRole("dialog", { name: "Customer filters" })).toBeNull();
  expect(screen.getByText("Owes: Over 90 days old")).toBeInTheDocument();
  expect(screen.getByText("Last visit: Never")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Clear filter" }));
  await waitFor(() => expect(apiJson.mock.calls.at(-1)?.[0]).not.toContain("owes=over90"));
});

it("sorts the whole list on the server, not just the rows on screen", async () => {
  render(<CustomersPage />);
  await screen.findByText("43 visits");
  fireEvent.click(screen.getByRole("columnheader", { name: /^Owes/ }));
  await waitFor(() => expect(apiJson.mock.calls.at(-1)?.[0]).toContain("sort=owes&dir=asc"));
  fireEvent.click(screen.getByRole("columnheader", { name: /^Owes/ }));
  await waitFor(() => expect(apiJson.mock.calls.at(-1)?.[0]).toContain("sort=owes&dir=desc"));
  fireEvent.click(screen.getByRole("columnheader", { name: /^Customer/ }));
  await waitFor(() => expect(apiJson.mock.calls.at(-1)?.[0]).toContain("sort=name&dir=asc"));
});

it("leaves refills out while the API doesn't know them", async () => {
  apiJson.mockResolvedValue({ items: [customer()], total: 1, page: 1, pageSize: 25, views: { all: 1, owes: 0, active: 1, inactive: 0 } });
  render(<CustomersPage />);
  await screen.findByText("43 visits");
  expect(screen.queryByRole("button", { name: /^Refill due/ })).toBeNull();
  expect(screen.queryByText(/running out by/)).toBeNull();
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
  expect(screen.getByText(/6 of them owe LKR 38,400.00 on credit/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /^Owes money/ }));
  await waitFor(() => expect(apiJson.mock.calls.at(-1)?.[0]).toContain("status=owes"));
});

it("flags a prescription that runs out within two weeks only", () => {
  const today = new Date(2026, 11, 8);
  expect(prescriptionLine(customer(), today)).toEqual({ main: "2 active", runsOut: "Runs out 15 Dec" });
  expect(prescriptionLine(customer({ nextPrescriptionEnd: "2027-03-01T00:00:00.000Z" }), today).runsOut).toBeNull();
  expect(prescriptionLine(customer({ activePrescriptions: 0, nextPrescriptionEnd: null }), today).main).toBe("None active");
});

it("opens a follow-up list the rewards report links to", async () => {
  search = new URLSearchParams("loyalty=lapsing");
  render(<CustomersPage />);
  await screen.findByText("Gayani Silva");
  expect(apiJson.mock.calls.some(([url]) => String(url).includes("loyalty=lapsing"))).toBe(true);
});

it("sends an old ?open= link to the customer's own page (C1 #397)", async () => {
  search = new URLSearchParams("open=c9");
  render(<CustomersPage />);
  expect(replace).toHaveBeenCalledWith("/customers/c9");
  await screen.findByText("Gayani Silva");
});

describe("opening a customer over the list", () => {
  const PROFILE = {
    customer: customer({ notes: "Allergic to penicillin." }),
    sales: [
      { id: "s1", invoiceNo: "INV-2612-000101", status: "posted", soldAt: "2026-12-08T04:00:00Z", grandTotal: "462.00", branch: { name: "Kandy" }, prescription: null, _count: { items: 1 } },
    ],
    prescriptions: [],
    account: { owes: "14200.00", creditAllowed: true, creditLimit: "25000.00", creditSales: [], creditSaleCount: 0, lastPayment: null },
    stats: { postedSaleCount: 43, lifetimeValue: "112400.00", lastPurchaseAt: "2026-12-08T04:00:00Z" },
  };
  const LIST = { items: [customer({ owes: "14200.00" }), customer({ id: "c2", fullName: "Amaya Dias" })], total: 2, page: 1, pageSize: 25 };

  beforeEach(() => {
    permissionKeys = ["customers.manage", "customers.collect_payment"];
    apiJson.mockImplementation((url: string) =>
      Promise.resolve(
        url.endsWith("/profile")
          ? { ...PROFILE, customer: { ...PROFILE.customer, fullName: url.includes("c2") ? "Amaya Dias" : "Gayani Silva" } }
          : LIST,
      ),
    );
  });

  it("shows what staff ask first, with a way to the full page", async () => {
    render(<CustomersPage />);
    fireEvent.click(await screen.findByText("Gayani Silva"));
    const panel = await screen.findByRole("dialog", { name: "Gayani Silva" });
    expect(await within(panel).findByText(/Allergic to penicillin/)).toBeInTheDocument();
    expect(within(panel).getByText("LKR 14,200.00")).toBeInTheDocument();
    expect(within(panel).getByText("of LKR 25,000.00 limit")).toBeInTheDocument();
    expect(within(panel).getByRole("link", { name: "INV-2612-000101" })).toHaveAttribute("href", "/sales?sale=s1");
    expect(within(panel).getByRole("link", { name: "Open full page" })).toHaveAttribute("href", "/customers/c1");
    expect(within(panel).getByRole("button", { name: "Take a payment" })).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("splits what they owe by age on the Account tab, and says how much is old", async () => {
    const account = {
      ...PROFILE.account,
      creditLimit: null,
      unpaidByAge: {
        d0_30: { amount: "0.00", sales: 0 },
        d31_60: { amount: "4200.00", sales: 3 },
        d61_90: { amount: "0.00", sales: 0 },
        d90_plus: { amount: "10000.00", sales: 1 },
      },
    };
    apiJson.mockImplementation((url: string) => Promise.resolve(url.endsWith("/profile") ? { ...PROFILE, account } : LIST));
    render(<CustomersPage />);
    fireEvent.click(await screen.findByText("Gayani Silva"));
    const panel = await screen.findByRole("dialog", { name: "Gayani Silva" });
    expect(await within(panel).findByText("LKR 10,000.00 over 90 days old")).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole("tab", { name: "Account" }));
    expect(within(panel).getByText("Over 90 days").closest("div")).toHaveTextContent("LKR 10,000.001 sale");
    expect(within(panel).getByText("31 to 60 days").closest("div")).toHaveTextContent("LKR 4,200.003 sales");
    expect(within(panel).getByText("No payment yet")).toBeInTheDocument();
  });

  it("closes with Esc, but Esc in the payment dialog closes only that", async () => {
    render(<CustomersPage />);
    fireEvent.click(await screen.findByText("Gayani Silva"));
    const panel = await screen.findByRole("dialog", { name: "Gayani Silva" });
    fireEvent.click(await within(panel).findByRole("button", { name: "Take a payment" }));
    fireEvent.keyDown(screen.getByRole("dialog", { name: "Take a payment" }), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Take a payment" })).toBeNull());
    expect(screen.getByRole("dialog", { name: "Gayani Silva" })).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("stays open on Esc while a payment is saving, and shows it if the payment fails", async () => {
    let fail!: (error: Error) => void;
    apiJson.mockImplementation((url: string, init?: RequestInit) =>
      init?.method === "POST"
        ? new Promise((_resolve, reject) => {
            fail = reject;
          })
        : Promise.resolve(url.endsWith("/profile") ? PROFILE : LIST),
    );
    render(<CustomersPage />);
    fireEvent.click(await screen.findByText("Gayani Silva"));
    const panel = await screen.findByRole("dialog", { name: "Gayani Silva" });
    fireEvent.click(await within(panel).findByRole("button", { name: "Take a payment" }));
    const dialog = screen.getByRole("dialog", { name: "Take a payment" });
    fireEvent.click(within(dialog).getByRole("button", { name: "All of it" }));
    fireEvent.click(within(dialog).getByRole("button", { name: /^Record LKR 14,200.00/ }));
    await waitFor(() => expect(fail).toBeDefined());
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.getByRole("dialog", { name: "Gayani Silva" })).toBeInTheDocument();
    fail(new Error("The network dropped"));
    expect(await screen.findByText("The network dropped")).toBeInTheDocument();
  });

  it("reads the points again after a payment, which can earn some", async () => {
    permissionKeys = ["customers.manage", "customers.collect_payment", "loyalty.view"];
    const account = {
      ...PROFILE.account,
      creditSaleCount: 1,
      creditSales: [
        { id: "s1", invoiceNo: "INV-1", status: "posted", soldAt: "2026-12-01T04:00:00Z", grandTotal: "14200.00", branch: { name: "Kandy" }, creditAmount: "14200.00", unpaidAmount: "14200.00" },
      ],
    };
    let points = 100;
    apiJson.mockImplementation((url: string, init?: RequestInit) => {
      if (url === "/customers/c1/payments" && init?.method === "POST") {
        points = 242;
        return Promise.resolve({ payment: { paymentNo: "CPAY-00001", amount: "14200.00" }, owes: "0.00", settledSaleIds: ["s1"], replayed: false });
      }
      if (url === "/customers/c1/loyalty") {
        return Promise.resolve({
          programEnabled: true,
          member: { status: "active", tier: null, pointsBalance: points, pointsValue: `${points}.00`, qualifyingSpend: "0.00", qualifyingVisits: 0, nextTier: null },
        });
      }
      if (url.startsWith("/loyalty/members?")) return Promise.resolve({ items: [] });
      if (url.startsWith("/loyalty")) return Promise.reject(new Error("not served here"));
      return Promise.resolve(url.endsWith("/profile") ? { ...PROFILE, account } : LIST);
    });
    render(<CustomersPage />);
    fireEvent.click(await screen.findByText("Gayani Silva"));
    const panel = await screen.findByRole("dialog", { name: "Gayani Silva" });
    expect(await within(panel).findByText("100 pts")).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole("button", { name: "Take a payment" }));
    const dialog = screen.getByRole("dialog", { name: "Take a payment" });
    fireEvent.click(within(dialog).getByRole("button", { name: "All of it" }));
    fireEvent.click(within(dialog).getByRole("button", { name: /^Record LKR 14,200.00/ }));
    expect(await within(panel).findByText("242 pts")).toBeInTheDocument();
  });
});

it("searches after a pause in typing, and offers to add someone it can't find", async () => {
  render(<CustomersPage />);
  await screen.findByText("43 visits");
  apiJson.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 25, views: { all: 0, owes: 0, active: 0, inactive: 0 } });
  fireEvent.change(screen.getByRole("searchbox", { name: "Search customers" }), { target: { value: "0779998888" } });
  expect(await screen.findByText("No customer matches 0779998888")).toBeInTheDocument();
  expect(apiJson.mock.calls.at(-1)?.[0]).toContain("q=0779998888");
  // The header still counts everyone, not the search.
  expect(screen.getByText("23 customers")).toBeInTheDocument();
  expect(screen.getAllByRole("button", { name: "Add customer" })).toHaveLength(2);
});

it("exports every customer the list matches, not just the page on screen", async () => {
  const createObjectURL = jest.fn((_blob: Blob) => "blob:x");
  Object.assign(URL, { createObjectURL, revokeObjectURL: jest.fn() });
  const click = jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  apiJson.mockImplementation((url: string) => {
    const params = new URLSearchParams(url.split("?")[1]);
    const page = Number(params.get("page"));
    const size = Number(params.get("pageSize"));
    const count = Math.min(size, 130 - (page - 1) * size);
    return Promise.resolve({
      items: Array.from({ length: count }, (_, i) => customer({ id: `c${(page - 1) * size + i}`, fullName: `Customer ${(page - 1) * size + i}` })),
      total: 130,
      page,
      pageSize: size,
    });
  });
  try {
    render(<CustomersPage />);
    await screen.findByText("Customer 0");
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    await waitFor(() => expect(createObjectURL).toHaveBeenCalled());
    expect(apiJson.mock.calls.map(([u]) => String(u)).filter((u) => u.includes("pageSize=100"))).toEqual([
      "/customers/directory?page=1&pageSize=100",
      "/customers/directory?page=2&pageSize=100",
    ]);
    // jsdom's Blob has no text(), so go by its size: 130 rows, not 25.
    expect((createObjectURL.mock.calls[0]![0] as Blob).size).toBeGreaterThan(130 * 60);
  } finally {
    click.mockRestore();
  }
});

describe("rewards on the directory (C1 #397)", () => {
  /** Picks a value in the Filter menu's Rewards dropdown, and applies it. */
  function pickRewards(name: RegExp) {
    fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    fireEvent.click(screen.getByRole("button", { name: /^Rewards/ }));
    fireEvent.click(screen.getByRole("option", { name }));
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
  }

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
      if (url === "/loyalty/members/counts") {
        return Promise.resolve({ members: 13, byTier: [{ tierId: "tier-gold", members: 4 }] });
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
    pickRewards(/^All members/);
    await waitFor(() => expect(apiJson.mock.calls.some(([u]) => String(u).includes("loyalty=members"))).toBe(true));
    pickRewards(/^Gold/);
    await waitFor(() => expect(apiJson.mock.calls.some(([u]) => String(u).includes("loyalty=tier-gold"))).toBe(true));
  });

  it("groups the filter by tier and follow-up, with how many are in each", async () => {
    render(<CustomersPage />);
    await screen.findByText("1,250 pts");
    fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    fireEvent.click(screen.getByRole("button", { name: /^Rewards/ }));
    expect(screen.getByText("By tier")).toBeInTheDocument();
    expect(screen.getByText("To follow up")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /^All members\s*13$/ })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /^Gold\s*4$/ })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /^Member\s*0$/ })).toBeInTheDocument();
  });

  it("filters to the follow-up lists: close to next tier, lapsing and points expiring", async () => {
    render(<CustomersPage />);
    await screen.findByText("1,250 pts");
    pickRewards(/^Close to next tier/);
    await waitFor(() => expect(apiJson.mock.calls.some(([u]) => String(u).includes("loyalty=close"))).toBe(true));
    pickRewards(/^No visit in 90 days/);
    await waitFor(() => expect(apiJson.mock.calls.some(([u]) => String(u).includes("loyalty=lapsing"))).toBe(true));
    pickRewards(/^Points expiring in 30 days/);
    await waitFor(() => expect(apiJson.mock.calls.some(([u]) => String(u).includes("loyalty=expiring"))).toBe(true));
  });

  it("shows 12-month spend and the export to the owner and managers only", async () => {
    render(<CustomersPage />);
    await screen.findByText("1,250 pts");
    expect(screen.getByText("LKR 96,850.00 in 12 months")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Export" })).toBeInTheDocument();
  });

  it("hides 12-month spend and the export from a cashier", async () => {
    roles = ["cashier"];
    render(<CustomersPage />);
    await screen.findByText("1,250 pts");
    expect(screen.queryByText(/in 12 months/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Export" })).toBeNull();
  });

  it("reads the list again when a customer is opened, so both show the same tier and points", async () => {
    const served = apiJson.getMockImplementation()!;
    let sold = false;
    const gold = { id: "tier-gold", name: "Gold", rank: 2 };
    const platinum = { id: "tier-plat", name: "Platinum", rank: 3 };
    apiJson.mockImplementation((url: string) => {
      if (url.startsWith("/loyalty/members?")) {
        return Promise.resolve({
          items: [
            {
              customerId: "c1",
              status: "active",
              tier: sold ? platinum : gold,
              pointsBalance: sold ? 3067 : 1404,
              priority: true,
              qualifyingSpend: "96850.00",
            },
          ],
        });
      }
      if (url.endsWith("/profile") || url.endsWith("/loyalty")) return new Promise(() => {});
      return served(url);
    });
    render(<CustomersPage />);
    expect(await screen.findByText("1,404 pts")).toBeInTheDocument();
    // The counter sells to them while the list is open.
    sold = true;
    fireEvent.click(screen.getByText("Gayani Silva"));
    expect(await screen.findByText("3,067 pts")).toBeInTheDocument();
    expect(screen.getByText("Platinum")).toBeInTheDocument();
    expect(screen.queryByText("1,404 pts")).toBeNull();
  });

  it("leaves rewards off for staff without access to it", async () => {
    permissionKeys = ["customers.manage"];
    render(<CustomersPage />);
    await screen.findByText("Gayani Silva");
    expect(apiJson.mock.calls.every(([u]) => !String(u).startsWith("/loyalty"))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    expect(screen.queryByRole("button", { name: /^Rewards/ })).toBeNull();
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
