import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import LoyaltySettingsPage from "./page";
import { SETTINGS } from "./loyalty-fixture";

const apiJson = jest.fn();
jest.mock("@/lib/auth-client", () => ({ apiJson: (...args: unknown[]) => apiJson(...args) }));
let permissionKeys: string[] = [];
jest.mock("@/lib/permissions", () => ({ usePermissions: () => ({ permissionKeys, loading: false }) }));

beforeEach(() => {
  apiJson.mockReset();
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
  expect(await screen.findByText(/Not set up yet, so members can't spend points/)).toBeInTheDocument();
  expect(screen.getByRole("switch", { name: "Customer loyalty" })).not.toBeChecked();
  expect(screen.getByDisplayValue("Gold")).toBeInTheDocument();
  expect(screen.getByText("Not set yet")).toBeInTheDocument();
});

it("switches the programme on and saves it", async () => {
  render(<LoyaltySettingsPage />);
  fireEvent.click(await screen.findByRole("switch", { name: "Customer loyalty" }));
  expect(screen.getByText("1 unsaved change: programme on or off")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(screen.getByText("Loyalty settings saved.")).toBeInTheDocument());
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
  expect(await screen.findByText("Only owners and managers can change customer loyalty.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
});
