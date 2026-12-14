import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import ExtrasPage from "./page";

const mockLoyaltySettings = jest.fn();
const mockLoyaltySave = jest.fn();
const mockPolicy = jest.fn();
const mockApiJson = jest.fn();
const mockPrefs = jest.fn();
const mockSavePrefs = jest.fn();

jest.mock("@/lib/use-auth", () => ({
  useAuth: () => ({ branchId: "branch-a" }),
}));
jest.mock("@/lib/use-role-access", () => ({
  useRoleAccess: () => ({ userRoles: ["owner"] }),
}));
jest.mock("@/lib/auth-client", () => ({
  apiJson: (...args: unknown[]) => mockApiJson(...args),
}));
jest.mock("../../customers/loyalty/loyalty-api", () => ({
  loyaltyApi: {
    settings: () => mockLoyaltySettings(),
    saveSettings: (input: unknown) => mockLoyaltySave(input),
  },
}));
jest.mock("../../settings/lib/counter-policy", () => ({
  fetchCounterPolicy: (branchId: string) => mockPolicy(branchId),
}));
jest.mock("@/lib/notifications-client", () => ({
  fetchNotificationPreferences: () => mockPrefs(),
  saveNotificationPreferences: (input: unknown) => mockSavePrefs(input),
}));

const loyalty = {
  enabled: false,
  pointsPerSpendUnit: 1,
  spendUnit: "100.00",
  pointValue: "1.00",
  expiryMonths: 12,
  minRedeemPoints: 100,
  maxRedeemPercent: 50,
  earnRetail: true,
  earnOtc: true,
  earnPrescriptionOnly: false,
  earnControlled: false,
  creditEarnsWhenPaid: true,
  smsCodeLength: 6,
  smsCodeTtlSeconds: 300,
  smsCodeMaxAttempts: 5,
  smsProvider: null,
  updatedAt: null,
  tiers: [
    {
      id: "t1",
      rank: 0,
      name: "Member",
      qualifyingSpend: "0.00",
      minVisits: 0,
      earnMultiplier: "1.00",
      memberDiscountPercent: "0.00",
      freeDelivery: false,
      priority: false,
    },
  ],
  consentText: "I agree",
};

const policyView = {
  branchId: "branch-a",
  branchName: "Nugegoda",
  version: 3,
  canEdit: true,
  registers: [],
  policy: {
    schemaVersion: 2,
    onlinePaymentMethods: ["card"],
    offlineEnabled: false,
    offlineExternalCardEnabled: false,
    externalCardMerchants: [],
    registerNumbering: [],
  },
};

const prefs = {
  inventoryEnabled: true,
  expiryEnabled: true,
  purchasingEnabled: true,
  transfersEnabled: true,
  stocktakesEnabled: true,
  salesEnabled: true,
  complianceEnabled: true,
  systemEnabled: true,
  desktopBannerEnabled: true,
  emailCategories: [],
  emailCategoriesDefault: true,
  emailDigestEnabled: false,
  emailDigestTime: "20:00",
  emailDigestFrequency: "daily",
};

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  mockLoyaltySettings.mockResolvedValue(loyalty);
  mockPolicy.mockResolvedValue(policyView);
  mockPrefs.mockResolvedValue(prefs);
});

it("shows what each extra starts with", async () => {
  render(<ExtrasPage />);
  const card = await screen.findByRole("region", { name: "Loyalty points" });
  expect(
    await within(card).findByText("1 point for every LKR 100 spent"),
  ).toBeInTheDocument();
  expect(
    within(card).getByText("Not earned on prescription or controlled items"),
  ).toBeInTheDocument();
  expect(within(card).getByText("Off")).toBeInTheDocument();
  const email = screen.getByRole("region", { name: "Notifications and email" });
  expect(await within(email).findByText("In-app only")).toBeInTheDocument();
  expect(
    within(email).getByRole("link", { name: "Change first" }),
  ).toHaveAttribute("href", "/settings/notifications");
});

it("turns loyalty on with its starting values", async () => {
  mockLoyaltySave.mockResolvedValue({ ...loyalty, enabled: true });
  render(<ExtrasPage />);
  const card = await screen.findByRole("region", { name: "Loyalty points" });
  fireEvent.click(
    await within(card).findByRole("button", { name: "Turn on loyalty" }),
  );
  await waitFor(() => expect(mockLoyaltySave).toHaveBeenCalled());
  expect(mockLoyaltySave.mock.calls[0][0]).toEqual(
    expect.objectContaining({
      enabled: true,
      pointsPerSpendUnit: 1,
      expiryMonths: 12,
    }),
  );
  expect(await within(card).findByText("Turned on")).toBeInTheDocument();
});

it("adds customer credit to the branch's ways to pay", async () => {
  mockApiJson.mockResolvedValue({
    ...policyView,
    version: 4,
    policy: { ...policyView.policy, onlinePaymentMethods: ["card", "credit"] },
  });
  render(<ExtrasPage />);
  const card = await screen.findByRole("region", { name: "Customer credit" });
  fireEvent.click(
    await within(card).findByRole("button", { name: "Turn on credit" }),
  );
  await waitFor(() => expect(mockApiJson).toHaveBeenCalled());
  const [url, init] = mockApiJson.mock.calls[0];
  expect(url).toBe("/tenant/branches/branch-a/counter-policy");
  expect(JSON.parse(init.body)).toEqual({
    expectedVersion: 3,
    policy: expect.objectContaining({
      onlinePaymentMethods: ["card", "credit"],
    }),
  });
  expect(await within(card).findByText("Turned on")).toBeInTheDocument();
});

it("skips an extra for now and can undo it", async () => {
  render(<ExtrasPage />);
  const card = await screen.findByRole("region", {
    name: "Notifications and email",
  });
  fireEvent.click(await within(card).findByRole("button", { name: "Not now" }));
  expect(within(card).getByText("Skipped for now")).toBeInTheDocument();
  expect(mockSavePrefs).not.toHaveBeenCalled();
  fireEvent.click(within(card).getByRole("button", { name: "Undo" }));
  expect(
    within(card).getByRole("button", { name: "Turn on email" }),
  ).toBeInTheDocument();
});
