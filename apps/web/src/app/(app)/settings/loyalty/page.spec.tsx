import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import LoyaltySettingsPage from "./page";
import { SETTINGS } from "./loyalty-fixture";

const apiJson = jest.fn();
jest.mock("@/lib/auth-client", () => ({ apiJson: (...args: unknown[]) => apiJson(...args) }));
const fetchReport = jest.fn();
jest.mock("../../reports/lib/fetchers", () => ({ fetchLoyaltyReport: (days: number) => fetchReport(days) }));
let permissionKeys: string[] = [];
jest.mock("@/lib/permissions", () => ({ usePermissions: () => ({ permissionKeys, loading: false }) }));

beforeEach(() => {
  apiJson.mockReset();
  fetchReport.mockReset();
  fetchReport.mockResolvedValue({ byTier: [{ tier: { id: "t2", name: "Gold", rank: 2 }, members: 1234 }] });
  permissionKeys = ["loyalty.view", "loyalty.configure"];
  apiJson.mockImplementation((url: string, init?: RequestInit) => {
    if (init?.method === "PUT") {
      const body = JSON.parse(String(init.body));
      return Promise.resolve({ ...SETTINGS, enabled: body.enabled });
    }
    return Promise.resolve(SETTINGS);
  });
});

it("is off by default and warns that points can't be spent without an SMS provider (C1 #397)", async () => {
  render(<LoyaltySettingsPage />);
  expect(await screen.findByText("Members can't use their points yet.")).toBeInTheDocument();
  expect(screen.getByText("Rewards is off.")).toBeInTheDocument();
  expect(screen.getByRole("switch", { name: "Rewards programme" })).not.toBeChecked();
  expect(screen.getByDisplayValue("Gold")).toBeInTheDocument();
});

it("shows how many members are in each tier, and grouped amounts until one is edited", async () => {
  render(<LoyaltySettingsPage />);
  const gold = (await screen.findByDisplayValue("Gold")).closest("tr")!;
  expect(await within(gold).findByText("1,234")).toBeInTheDocument();
  const silver = screen.getByDisplayValue("Silver").closest("tr")!;
  expect(within(silver).getByText("0")).toBeInTheDocument();
  const spend = screen.getByRole("textbox", { name: "Gold spend" });
  expect(spend).toHaveValue("75,000");
  fireEvent.focus(spend);
  expect(spend).toHaveValue("75000");
  fireEvent.change(spend, { target: { value: "80,000" } });
  expect(screen.getByText("1 unsaved change: Gold spend LKR 75,000 to LKR 80,000")).toBeInTheDocument();
});

it("keeps the whole number selected when a box is tabbed into, so typing replaces it", async () => {
  render(<LoyaltySettingsPage />);
  const spend = (await screen.findByRole("textbox", { name: "Gold spend" })) as HTMLInputElement;
  fireEvent.focus(spend);
  expect([spend.value, spend.selectionStart, spend.selectionEnd]).toEqual(["75000", 0, 5]);
});

it("keeps a decimal comma as typed and says it isn't a number, rather than reading 2,5 as 25", async () => {
  render(<LoyaltySettingsPage />);
  const rate = await screen.findByRole("textbox", { name: "Gold points rate" });
  fireEvent.focus(rate);
  fireEvent.change(rate, { target: { value: "2,5" } });
  fireEvent.blur(rate);
  expect(rate).toHaveValue("2,5");
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  expect(await screen.findByText("Gold's points rate must be a number.")).toBeInTheDocument();
  expect(apiJson.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(false);
});

it("still works when the member counts don't load", async () => {
  fetchReport.mockRejectedValue(new Error("Forbidden"));
  render(<LoyaltySettingsPage />);
  const gold = (await screen.findByDisplayValue("Gold")).closest("tr")!;
  expect(within(gold).getByText("—")).toBeInTheDocument();
});

it("switches the programme on and saves it", async () => {
  render(<LoyaltySettingsPage />);
  fireEvent.click(await screen.findByRole("switch", { name: "Rewards programme" }));
  expect(screen.getByText("1 unsaved change: rewards programme on")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(screen.getByText("Rewards settings saved.")).toBeInTheDocument());
  const put = apiJson.mock.calls.find(([, init]) => init?.method === "PUT");
  expect(JSON.parse(String(put?.[1]?.body))).toMatchObject({ enabled: true, smsCodeTtlSeconds: 300 });
});

it("stops a save that breaks a tier rule and says why", async () => {
  render(<LoyaltySettingsPage />);
  const silver = await screen.findByRole("textbox", { name: "Silver spend" });
  fireEvent.change(silver, { target: { value: "90000" } });
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  expect(await screen.findByText("Gold needs more spend than Silver.")).toBeInTheDocument();
  expect(apiJson.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(false);
});

it("shows staff who can't configure it the settings without a Save", async () => {
  permissionKeys = ["loyalty.view"];
  render(<LoyaltySettingsPage />);
  expect(await screen.findByText("Only owners and managers can change rewards.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
});
