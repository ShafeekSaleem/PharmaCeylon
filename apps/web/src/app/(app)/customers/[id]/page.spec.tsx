import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { CustomerLoyaltyResponse, LoyaltyMemberSummary } from "@pharmaceylon/shared";
import CustomerProfilePage from "./page";
import type { CustomerProfile } from "../types";

const push = jest.fn();
const setLastSegmentLabel = jest.fn();
jest.mock("next/navigation", () => ({
  useParams: () => ({ id: "c1" }),
  useRouter: () => ({ push }),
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
    if (url === "/loyalty/settings") return Promise.resolve({ enabled: true, tiers: [] });
    return Promise.reject(new Error(`unexpected ${url}`));
  });
}

beforeEach(() => {
  apiJson.mockReset();
  push.mockReset();
  permissionKeys = ["customers.manage", "loyalty.view", "loyalty.enrol", "loyalty.adjust", "loyalty.configure"];
  roles = ["manager"];
});

it("shows a manager the member's tier, perks and what the tier rests on (C1 #397)", async () => {
  serve({ programEnabled: true, consentText: "x", hasMobile: true, member: member() });
  render(<CustomerProfilePage />);
  expect(await screen.findByText("Gold")).toBeInTheDocument();
  expect(screen.getByText("Free delivery")).toBeInTheDocument();
  expect(screen.getByText("Earns 1.5x points")).toBeInTheDocument();
  expect(screen.getByText("Spend, last 12 months")).toBeInTheDocument();
  expect(screen.getByText(/To Platinum: LKR 87,600.00 more spend/)).toBeInTheDocument();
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
  expect(await screen.findByText("Gold")).toBeInTheDocument();
  expect(screen.getByText("1,250 pts")).toBeInTheDocument();
  expect(screen.queryByText("Spend, last 12 months")).toBeNull();
  expect(screen.queryByRole("button", { name: "Adjust points" })).toBeNull();
});

it("lists the points ledger, the tier history and the consent record", async () => {
  serve({ programEnabled: true, consentText: "x", hasMobile: true, member: member() });
  render(<CustomerProfilePage />);
  await screen.findByText("Gold");
  fireEvent.click(screen.getByRole("tab", { name: /Points/ }));
  expect(await screen.findByText("+87")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "INV-2612-000101" })).toHaveAttribute("href", "/sales/s1");
  fireEvent.click(screen.getByRole("tab", { name: /Tier history/ }));
  expect(await screen.findByText(/Silver → Gold/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("tab", { name: /Details/ }));
  expect(screen.getByText("I agree to join the PharmaCeylon rewards programme.")).toBeInTheDocument();
  expect(screen.getByText(/at Kandy, taken by Nimal Perera/)).toBeInTheDocument();
});

it("offers to enrol a customer who isn't a member", async () => {
  serve({ programEnabled: true, consentText: "I agree.", hasMobile: true, member: null });
  render(<CustomerProfilePage />);
  expect(await screen.findByText("Not a loyalty member.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Enrol in loyalty/ })).toBeInTheDocument();
  expect(screen.queryByRole("tab", { name: /Points/ })).toBeNull();
});

it("doesn't ask for loyalty without access to it", async () => {
  permissionKeys = ["customers.manage"];
  serve({ programEnabled: true, consentText: "x", hasMobile: true, member: member() });
  render(<CustomerProfilePage />);
  expect(await screen.findByText("Lifetime value")).toBeInTheDocument();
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

it("opens on the overview: the latest purchases and points about to expire", async () => {
  const sales = [1, 2, 3, 4, 5, 6, 7].map(sale);
  serve({ programEnabled: true, consentText: "x", hasMobile: true, member: member() }, { ...PROFILE, sales });
  render(<CustomerProfilePage />);
  expect(await screen.findByText(/300 pts expire from/)).toBeInTheDocument();
  expect(screen.getByRole("tab", { name: /Overview/ })).toHaveAttribute("aria-selected", "true");
  expect(screen.getByText(/The last 5 of 43 purchases/)).toBeInTheDocument();
  expect(screen.getByText("INV-2612-000105")).toBeInTheDocument();
  expect(screen.queryByText("INV-2612-000106")).toBeNull();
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
  await screen.findByText("Gold");
  fireEvent.click(screen.getByRole("tab", { name: /Account/ }));
  expect(await screen.findByText("Owed on credit")).toBeInTheDocument();
  expect(screen.getAllByText("LKR 9,850.00").length).toBeGreaterThan(0);
  expect(screen.getByText("INV-2612-000109")).toBeInTheDocument();
  expect(screen.getByText(/earns points once it is paid/)).toBeInTheDocument();
});

it("says nothing is owed when no sale was put on credit", async () => {
  serve(
    { programEnabled: true, consentText: "x", hasMobile: true, member: member(), creditEarnsWhenPaid: false },
    { ...PROFILE, account: { owes: "0.00", creditSaleCount: 0, creditSales: [] } },
  );
  render(<CustomerProfilePage />);
  await screen.findByText("Gold");
  fireEvent.click(screen.getByRole("tab", { name: /Account/ }));
  expect(await screen.findByText("Nothing owed now")).toBeInTheDocument();
  expect(screen.getByText("No sales on credit.")).toBeInTheDocument();
  expect(screen.getByText(/earn points when they are made/)).toBeInTheDocument();
});

