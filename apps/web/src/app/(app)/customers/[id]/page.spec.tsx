import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { CustomerLoyaltyResponse, LoyaltyMemberSummary } from "@pharmaceylon/shared";
import CustomerProfilePage from "./page";
import type { CustomerProfile } from "../types";

const setLastSegmentLabel = jest.fn();
jest.mock("next/navigation", () => ({
  useParams: () => ({ id: "c1" }),
}));
jest.mock("@/lib/page-chrome-context", () => ({ usePageChrome: () => ({ setLastSegmentLabel }) }));
const apiJson = jest.fn();
jest.mock("@/lib/auth-client", () => ({ apiJson: (...args: unknown[]) => apiJson(...args) }));
let permissionKeys: string[] = [];
let roles: string[] = [];
jest.mock("@/lib/permissions", () => ({ usePermissions: () => ({ permissionKeys, loading: false }) }));
jest.mock("@/lib/use-role-access", () => ({
  useRoleAccess: () => ({
    user: null,
    userRoles: roles,
    canAccess: (allowed?: string[]) => !allowed || allowed.some((r) => roles.includes(r)),
  }),
}));
jest.mock("@/lib/use-auth", () => ({ useAuth: () => ({ user: null, branchId: "branch-1" }) }));
jest.mock("../components/customer-form-modal", () => ({ CustomerFormModal: () => null }));

const PROFILE: CustomerProfile = {
  customer: {
    id: "c1",
    fullName: "Gayani Silva",
    phone: "0771234513",
    email: null,
    address: null,
    notes: null,
    isActive: true,
    createdAt: "2026-01-05T00:00:00Z",
  },
  sales: [],
  prescriptions: [],
  stats: { postedSaleCount: 43, lifetimeValue: "112400.00", lastPurchaseAt: "2026-12-08T04:00:00Z" },
};

const tier = (rank: number, id: string, name: string, qualifyingSpend: string, minVisits: number) => ({
  id,
  rank,
  name,
  qualifyingSpend,
  minVisits,
  earnMultiplier: "1.00",
  memberDiscountPercent: "0.00",
  freeDelivery: false,
  priority: false,
});
const TIERS = [
  tier(0, "tier-member", "Member", "0.00", 0),
  tier(1, "tier-silver", "Silver", "25000.00", 0),
  tier(2, "tier-gold", "Gold", "75000.00", 4),
  tier(3, "tier-plat", "Platinum", "200000.00", 6),
];
const GOLD = { id: "tier-gold", name: "Gold", rank: 2 };

function member(overrides: Partial<LoyaltyMemberSummary> = {}): LoyaltyMemberSummary {
  return {
    memberId: "m1",
    customerId: "c1",
    status: "active",
    enrolledAt: "2026-02-01T00:00:00Z",
    consentAt: "2026-02-01T00:00:00Z",
    leftAt: null,
    tier: GOLD,
    reachedTier: GOLD,
    tierSince: "2026-09-01T00:00:00Z",
    tierHeldUntil: null,
    override: null,
    perks: { earnMultiplier: "1.50", memberDiscountPercent: "0.00", freeDelivery: true, priority: true },
    pointsBalance: 1250,
    pointsValue: "1250.00",
    expiringSoon: { points: 300, firstOn: "2026-12-30T00:00:00Z" },
    qualifyingSpend: "112400.00",
    qualifyingVisits: 9,
    averageBasket: "2614.00",
    nextTier: { tier: { id: "tier-plat", name: "Platinum", rank: 3 }, spendLeft: "87600.00", visitsLeft: 0 },
    consent: {
      text: "I agree to join the PharmaCeylon rewards programme.",
      takenBy: { id: "u1", fullName: "Nimal Perera" },
      branch: { id: "branch-1", name: "Kandy" },
    },
    ...overrides,
  };
}

function serve(loyalty: CustomerLoyaltyResponse, profile: CustomerProfile = PROFILE) {
  apiJson.mockImplementation((url: string) => {
    if (url === "/customers/c1/profile") return Promise.resolve(profile);
    if (url === "/customers/c1/loyalty") return Promise.resolve(loyalty);
    if (url === "/customers/c1/payments") return Promise.resolve([]);
    if (url.startsWith("/customers/c1/purchases")) {
      return Promise.resolve({ items: profile.sales, total: profile.counts?.purchases ?? profile.sales.length, page: 1, pageSize: 10 });
    }
    if (url.startsWith("/customers/c1/loyalty/ledger")) {
      return Promise.resolve({
        items: [
          {
            id: "l1",
            kind: "earn",
            points: 87,
            remainingPoints: 87,
            occurredAt: "2026-12-08T04:00:00Z",
            expiresAt: "2027-12-08T04:00:00Z",
            sale: { id: "s1", invoiceNo: "INV-2612-000101" },
            branch: { id: "branch-1", name: "Kandy" },
            actor: null,
            reason: null,
          },
        ],
        total: 1,
        page: 1,
        pageSize: 25,
      });
    }
    if (url === "/customers/c1/loyalty/tier-history") {
      return Promise.resolve({
        items: [
          { id: "t1", occurredAt: "2026-09-01T00:00:00Z", from: { id: "tier-silver", name: "Silver", rank: 1 }, to: GOLD, reason: "upgrade", note: null, sale: null, actor: null },
        ],
      });
    }
    if (url === "/loyalty/settings") return Promise.resolve({ enabled: true, tiers: TIERS });
    return Promise.reject(new Error(`unexpected ${url}`));
  });
}

beforeEach(() => {
  apiJson.mockReset();
  permissionKeys = ["customers.manage", "loyalty.view", "loyalty.enrol", "loyalty.adjust", "loyalty.configure"];
  roles = ["manager"];
});

it("shows a manager the member's tier, perks and what the tier rests on (C1 #397)", async () => {
  serve({ programEnabled: true, consentText: "x", hasMobile: true, member: member() });
  render(<CustomerProfilePage />);
  const card = await screen.findByRole("region", { name: "Rewards" });
  expect(within(card).getByText("Gold")).toBeInTheDocument();
  const perks = within(screen.getByRole("region", { name: "What they get" })).getAllByRole("listitem");
  // The ones their tier doesn't give are said too.
  expect(perks.map((perk) => perk.textContent)).toEqual([
    "DiscountNone",
    "DeliveryFree",
    "PointsEarns 1.5x",
    "At the counterPriority",
  ]);
  expect(screen.getByText("Spend, last 12 months")).toBeInTheDocument();
  expect(within(card).getByText("LKR 87,600.00 more spend to Platinum")).toBeInTheDocument();
  expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "56");
  expect(screen.getByRole("button", { name: "Adjust points" })).toBeInTheDocument();
  // Only the owner sets a tier by hand.
  expect(screen.queryByRole("button", { name: "Change tier" })).toBeNull();
  expect(setLastSegmentLabel).toHaveBeenCalledWith("Gayani Silva");
});

it("gives a cashier the tier and balance but not the spend behind it", async () => {
  permissionKeys = ["loyalty.view", "loyalty.enrol", "loyalty.redeem"];
  roles = ["cashier"];
  serve({ programEnabled: true, consentText: "x", hasMobile: true, member: member() });
  render(<CustomerProfilePage />);
  const card = await screen.findByRole("region", { name: "Rewards" });
  expect(within(card).getByText("Gold")).toBeInTheDocument();
  expect(screen.getByText("1,250 pts")).toBeInTheDocument();
  expect(screen.queryByText("Spend, last 12 months")).toBeNull();
  expect(screen.queryByRole("progressbar")).toBeNull();
  expect(screen.queryByRole("button", { name: "Adjust points" })).toBeNull();
});

it("puts the tiers, the tier history and the points in one tab, and the consent in the contact card", async () => {
  serve({ programEnabled: true, consentText: "x", hasMobile: true, member: member() });
  render(<CustomerProfilePage />);
  fireEvent.click(await screen.findByRole("tab", { name: /^Rewards/ }));
  expect(await screen.findByText("+87")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "INV-2612-000101" })).toHaveAttribute("href", "/sales?sale=s1");
  const steps = await screen.findByRole("list", { name: "Tiers" });
  expect(within(steps).getByText(/^Since /)).toBeInTheDocument();
  expect(within(steps).getByText("At LKR 200,000 and 6 visits")).toBeInTheDocument();
  const move = (await screen.findByText("Moved up")).closest("tr") as HTMLElement;
  expect(within(move).getByText("Silver")).toBeInTheDocument();
  expect(within(move).getByText("Gold")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "See the wording" }));
  expect(screen.getByText("I agree to join the PharmaCeylon rewards programme.")).toBeInTheDocument();
  expect(screen.getByText(/at Kandy, taken by Nimal Perera/)).toBeInTheDocument();
});

it("offers to sign up a customer who isn't a member", async () => {
  serve({ programEnabled: true, consentText: "I agree.", hasMobile: true, member: null });
  render(<CustomerProfilePage />);
  expect(await screen.findByText(/^Not a member yet/)).toBeInTheDocument();
  expect(screen.queryByRole("tab", { name: /^Rewards/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Join rewards" }));
  const dialog = screen.getByRole("dialog");
  expect(within(dialog).getByText("I agree.")).toBeInTheDocument();
  expect(within(dialog).getByRole("button", { name: "Join rewards" })).toBeDisabled();
});

it("takes a member out of rewards when they ask, saying what they lose", async () => {
  serve({ programEnabled: true, consentText: "x", hasMobile: true, member: member() });
  const served = apiJson.getMockImplementation()!;
  apiJson.mockImplementation((url: string, init?: RequestInit) =>
    url === "/customers/c1/loyalty/leave"
      ? Promise.resolve(member({ status: "left", leftAt: "2026-12-24T09:00:00Z", tier: null, perks: null, pointsBalance: 0 }))
      : served(url, init),
  );
  render(<CustomerProfilePage />);
  await screen.findByRole("region", { name: "Rewards" });
  fireEvent.click(screen.getByRole("button", { name: "Actions for Gayani Silva" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Leave rewards" }));
  const dialog = screen.getByRole("dialog");
  expect(within(dialog).getByText(/worth LKR 1,250.00/)).toBeInTheDocument();
  const confirm = within(dialog).getByRole("button", { name: "Leave rewards" });
  expect(confirm).toBeDisabled();
  fireEvent.click(within(dialog).getByRole("checkbox", { name: "The customer asked to leave" }));
  fireEvent.click(confirm);
  expect(await screen.findByText("Gayani Silva left rewards.")).toBeInTheDocument();
  expect(screen.getByText(/^Left rewards on /)).toBeInTheDocument();
  // Their history stays, so the tab does too.
  expect(screen.getByRole("tab", { name: /^Rewards/ })).toBeInTheDocument();
  const call = apiJson.mock.calls.find(([u]) => u === "/customers/c1/loyalty/leave")!;
  expect(call[1].body).toBe("{}");
});

it("doesn't ask for rewards without access to it", async () => {
  permissionKeys = ["customers.manage"];
  serve({ programEnabled: true, consentText: "x", hasMobile: true, member: member() });
  render(<CustomerProfilePage />);
  expect(await screen.findByText("Bought in all")).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Rewards" })).toBeNull();
  await waitFor(() => expect(apiJson.mock.calls.every(([u]) => !String(u).includes("loyalty"))).toBe(true));
});

function sale(n: number) {
  return {
    id: `s${n}`,
    invoiceNo: `INV-2612-00010${n}`,
    status: "posted",
    soldAt: `2026-12-0${n}T04:00:00Z`,
    grandTotal: "1000.00",
    branch: { name: "Kandy" },
    prescription: null,
    _count: { items: 1 },
  };
}

it("lists purchases on their own tab only, and points about to expire on the first", async () => {
  const sales = [1, 2, 3, 4, 5, 6, 7].map(sale);
  serve({ programEnabled: true, consentText: "x", hasMobile: true, member: member() }, { ...PROFILE, sales, counts: { purchases: 44, prescriptions: 0 } });
  render(<CustomerProfilePage />);
  expect(await screen.findByText(/300 expire from/)).toBeInTheDocument();
  expect(screen.getByRole("tab", { name: /Overview/ })).toHaveAttribute("aria-selected", "true");
  expect(screen.queryByText("INV-2612-000105")).toBeNull();
  // The tab counts them all, though the profile carries only the latest.
  fireEvent.click(screen.getByRole("tab", { name: /^Purchases\s*44$/ }));
  expect(await screen.findByText("INV-2612-000106")).toBeInTheDocument();
  expect(apiJson).toHaveBeenCalledWith("/customers/c1/purchases?page=1&pageSize=10");
  // Nothing was ever bought on credit, so there is nothing to filter by.
  expect(screen.queryByRole("group", { name: "Which purchases" })).toBeNull();
});

it("marks a sale still owed on credit as that, not as paid, and filters to what is unpaid", async () => {
  const credit = { status: "posted", grandTotal: "1000.00", branch: { name: "Kandy" }, creditAmount: "1000.00" };
  const account = {
    owes: "1400.00",
    creditSaleCount: 3,
    creditSales: [
      { id: "s3", invoiceNo: "INV-2612-000103", soldAt: "2026-12-03T04:00:00Z", paidAmount: "0.00", unpaidAmount: "1000.00", ...credit },
      { id: "s2", invoiceNo: "INV-2612-000102", soldAt: "2026-12-02T04:00:00Z", paidAmount: "600.00", unpaidAmount: "400.00", ...credit },
      { id: "s1", invoiceNo: "INV-2612-000101", soldAt: "2026-12-01T04:00:00Z", paidAmount: "1000.00", unpaidAmount: "0.00", ...credit },
    ],
  };
  serve({ programEnabled: true, consentText: "x", hasMobile: true, member: null }, { ...PROFILE, sales: [sale(1), sale(2), sale(3)], account });
  render(<CustomerProfilePage />);
  fireEvent.click(await screen.findByRole("tab", { name: /^Purchases/ }));
  const owed = (await screen.findByText("INV-2612-000102")).closest("tr") as HTMLElement;
  expect(within(owed).getByText("On credit")).toBeInTheDocument();
  const paid = screen.getByText("INV-2612-000101").closest("tr") as HTMLElement;
  expect(within(paid).getByText("Paid")).toBeInTheDocument();

  // The overview's link goes straight to what is unpaid, oldest first, with what is left on each.
  fireEvent.click(screen.getByRole("tab", { name: /^Overview/ }));
  fireEvent.click(screen.getByRole("button", { name: "See the 2 unpaid sales" }));
  expect(screen.getByRole("button", { name: /^Unpaid/ })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getAllByRole("link", { name: /^INV-/ }).map((a) => a.textContent)).toEqual(["INV-2612-000102", "INV-2612-000103"]);
  expect(screen.getByText("LKR 400.00")).toBeInTheDocument();
  // A credit sale paid off since is still there to look up.
  fireEvent.click(screen.getByRole("button", { name: /^Bought on credit/ }));
  expect(screen.getByText("INV-2612-000101")).toBeInTheDocument();
});

it("doesn't say nothing is left to pay when the unpaid sales are older than those listed", async () => {
  const none = { amount: "0.00", sales: 0 };
  const account = {
    owes: "500.00",
    creditSaleCount: 201,
    creditSales: [
      { id: "s3", invoiceNo: "INV-2612-000103", status: "posted", soldAt: "2026-12-03T04:00:00Z", grandTotal: "1000.00", branch: { name: "Kandy" }, creditAmount: "1000.00", paidAmount: "1000.00", unpaidAmount: "0.00" },
    ],
    unpaidByAge: { d0_30: none, d31_60: none, d61_90: none, d90_plus: { amount: "500.00", sales: 1 } },
  };
  serve({ programEnabled: false, consentText: "x", hasMobile: true, member: null }, { ...PROFILE, account });
  render(<CustomerProfilePage />);
  fireEvent.click(await screen.findByRole("button", { name: "See the unpaid sale" }));
  expect(screen.getByText(/0 of 1 are listed here/)).toBeInTheDocument();
  expect(screen.getByText("The unpaid sales are older than those listed")).toBeInTheDocument();
  expect(screen.queryByText("Nothing left to pay")).toBeNull();
});

it("shows notes and prescriptions that are still good, with the one running out", async () => {
  const people = { recordedBy: { id: "u1", fullName: "Nimal Perera" }, checkedBy: { id: "u2", fullName: "Anjali Fernando", slmcNumber: "4471" } };
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10) + "T00:00:00.000Z";
  const rx = (n: number, validUntil: string) => ({ id: `rx${n}`, rxNumber: `RX-${n}`, patientName: "Gayani Silva", doctorName: "N. Perera", issuedOn: day(-30), validUntil, branch: { name: "Kandy" }, ...people });
  serve(
    { programEnabled: true, consentText: "x", hasMobile: true, member: null },
    {
      ...PROFILE,
      customer: { ...PROFILE.customer, notes: "Allergic to penicillin." },
      prescriptions: [rx(1, day(5)), rx(2, day(90)), rx(3, day(-5))],
    },
  );
  render(<CustomerProfilePage />);
  expect(await screen.findByText(/Allergic to penicillin/)).toBeInTheDocument();
  expect(screen.getByText(/^Runs out /)).toBeInTheDocument();
  expect(screen.getByText(/^Valid to /)).toBeInTheDocument();
  expect(screen.queryByText("RX-3")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "See all 3" }));
  expect(screen.getByText("Expired")).toBeInTheDocument();
});

it("shows what the customer owes on account and how credit sales earn points", async () => {
  const account = {
    owes: "9850.00",
    creditSaleCount: 1,
    creditSales: [
      { id: "s9", invoiceNo: "INV-2612-000109", status: "posted", soldAt: "2026-11-18T04:00:00Z", grandTotal: "12850.00", branch: { name: "Kandy" }, creditAmount: "9850.00" },
    ],
  };
  serve(
    { programEnabled: true, consentText: "x", hasMobile: true, member: member(), creditEarnsWhenPaid: true },
    { ...PROFILE, account },
  );
  render(<CustomerProfilePage />);
  await screen.findByRole("region", { name: "Rewards" });
  expect(screen.getByText("LKR 9,850.00")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "See the unpaid sale" }));
  expect(screen.getByText("INV-2612-000109")).toBeInTheDocument();
  expect(screen.getByText(/earns points once it is paid/)).toBeInTheDocument();
});

it("says nothing is owed when no sale was put on credit", async () => {
  serve(
    { programEnabled: true, consentText: "x", hasMobile: true, member: member(), creditEarnsWhenPaid: false },
    { ...PROFILE, account: { owes: "0.00", creditSaleCount: 0, creditSales: [] } },
  );
  render(<CustomerProfilePage />);
  await screen.findByRole("region", { name: "Rewards" });
  const credit = screen.getByRole("region", { name: "Credit" });
  expect(within(credit).getByText("Owes nothing now")).toBeInTheDocument();
  expect(screen.queryByText("Payments")).toBeNull();
  expect(screen.queryByRole("button", { name: "Take a payment" })).toBeNull();
});

it("takes a payment from the header, and says what they owe now", async () => {
  permissionKeys = ["customers.collect_payment", "customers.manage_credit"];
  serve(
    { programEnabled: true, consentText: "x", hasMobile: true, member: null },
    {
      ...PROFILE,
      account: {
        owes: "3000.00",
        creditAllowed: true,
        creditLimit: "25000.00",
        creditSaleCount: 1,
        creditSales: [
          { id: "s1", invoiceNo: "INV-1", status: "posted", soldAt: "2026-11-01T04:00:00Z", grandTotal: "3000.00", branch: { name: "Kandy" }, creditAmount: "3000.00", paidAmount: "0.00", unpaidAmount: "3000.00" },
        ],
      },
    },
  );
  const served = apiJson.getMockImplementation()!;
  apiJson.mockImplementation((url: string, init?: RequestInit) =>
    url === "/customers/c1/payments" && init?.method === "POST"
      ? Promise.resolve({ payment: { paymentNo: "CPAY-00002", amount: "1200.00" }, owes: "1800.00", settledSaleIds: [], replayed: false })
      : served(url, init),
  );
  render(<CustomerProfilePage />);
  expect(await screen.findByText("LKR 22,000.00 left of the limit")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Take a payment" }));
  const dialog = screen.getByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "All of it" }));
  expect(within(dialog).getByLabelText("Amount (LKR)")).toHaveValue("3000.00");
  fireEvent.change(within(dialog).getByLabelText("Amount (LKR)"), { target: { value: "1200" } });
  expect(within(dialog).getByText("LKR 1,800.00")).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole("button", { name: "Card" }));
  fireEvent.click(within(dialog).getByRole("button", { name: "Record LKR 1,200.00" }));
  expect(await screen.findByText(/Recorded LKR 1,200.00 as CPAY-00002. They now owe LKR 1,800.00./)).toBeInTheDocument();
  const post = apiJson.mock.calls.find(([, init]) => init?.method === "POST")!;
  const body = JSON.parse(post[1].body as string);
  expect(body).toMatchObject({ amount: "1200.00", method: "card" });
  expect(body.allocations).toBeUndefined();
  expect(body.requestId).toMatch(/^[0-9a-f-]{36}$/);
});

it("reads the points again after a payment is reversed, which can take some back", async () => {
  permissionKeys = ["customers.void_payment", "loyalty.view"];
  const payment = {
    id: "p1",
    paymentNo: "CPAY-00001",
    amount: "500.00",
    method: "card",
    reference: null,
    notes: null,
    createdAt: "2026-12-05T04:00:00Z",
    branchName: "Kandy",
    takenBy: "Nimal Perera",
    voidedAt: null,
    voidReason: null,
    allocations: [],
  };
  serve(
    { programEnabled: true, consentText: "x", hasMobile: true, member: member() },
    { ...PROFILE, account: { owes: "0.00", creditSaleCount: 0, creditSales: [] } },
  );
  const served = apiJson.getMockImplementation()!;
  let reversed = false;
  apiJson.mockImplementation((url: string, init?: RequestInit) => {
    if (url === "/customers/c1/payments/p1/void") {
      reversed = true;
      return Promise.resolve({ payment, owes: "500.00" });
    }
    if (url === "/customers/c1/payments") return Promise.resolve([payment]);
    if (url === "/customers/c1/loyalty" && reversed) {
      return Promise.resolve({ programEnabled: true, consentText: "x", hasMobile: true, member: member({ pointsBalance: 1245 }) });
    }
    return served(url, init);
  });
  render(<CustomerProfilePage />);
  expect((await screen.findAllByText("1,250 pts")).length).toBeGreaterThan(0);
  await screen.findByText("CPAY-00001");
  fireEvent.click(screen.getByRole("button", { name: /CPAY-00001/ }));
  fireEvent.click(await screen.findByText("Reverse payment"));
  fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "Wrong customer" } });
  fireEvent.click(screen.getByRole("button", { name: "Reverse payment" }));
  expect((await screen.findAllByText("1,245 pts")).length).toBeGreaterThan(0);
});

it("says so when the prescriptions tab holds only the latest", async () => {
  const people = { recordedBy: { id: "u1", fullName: "Nimal Perera" }, checkedBy: { id: "u2", fullName: "Anjali Fernando", slmcNumber: "4471" } };
  const rx = { id: "rx1", rxNumber: "RX-1", patientName: "Gayani Silva", doctorName: "N. Perera", issuedOn: "2026-01-01T00:00:00.000Z", validUntil: "2026-02-01T00:00:00.000Z", branch: { name: "Kandy" }, ...people };
  serve(
    { programEnabled: true, consentText: "x", hasMobile: true, member: null },
    { ...PROFILE, prescriptions: [rx], counts: { purchases: 0, prescriptions: 130 } },
  );
  render(<CustomerProfilePage />);
  fireEvent.click(await screen.findByRole("tab", { name: /^Prescriptions/ }));
  expect(screen.getByText("The latest 1 of 130 are listed.")).toBeInTheDocument();
});

it("says how much is over 90 days old under what they owe, and opens the credit settings", async () => {
  permissionKeys = ["customers.manage_credit"];
  const none = { amount: "0.00", sales: 0 };
  serve(
    { programEnabled: false, consentText: "x", hasMobile: true, member: null },
    {
      ...PROFILE,
      account: {
        owes: "25217.00",
        creditAllowed: true,
        creditLimit: null,
        creditSaleCount: 23,
        creditSales: [],
        unpaidByAge: { d0_30: none, d31_60: { amount: "8781.00", sales: 7 }, d61_90: none, d90_plus: { amount: "16436.00", sales: 16 } },
        lastPayment: null,
      },
    },
  );
  render(<CustomerProfilePage />);
  expect(await screen.findByText("LKR 16,436.00 over 90 days old")).toBeInTheDocument();
  const credit = screen.getByRole("region", { name: "Credit" });
  expect(within(credit).getByText("Allowed, no limit · No payment yet")).toBeInTheDocument();
  expect(within(credit).getByRole("button", { name: "See the 23 unpaid sales" })).toBeInTheDocument();
  fireEvent.click(within(credit).getByRole("button", { name: "Change credit settings" }));
  expect(screen.getByRole("dialog")).toBeInTheDocument();
});

it("leaves the Rewards card out while the programme is off and they never joined", async () => {
  serve({ programEnabled: false, consentText: "x", hasMobile: true, member: null });
  render(<CustomerProfilePage />);
  await screen.findByRole("region", { name: "Contact" });
  await waitFor(() => expect(apiJson).toHaveBeenCalledWith("/customers/c1/loyalty"));
  expect(screen.queryByRole("region", { name: "Rewards" })).toBeNull();
});
