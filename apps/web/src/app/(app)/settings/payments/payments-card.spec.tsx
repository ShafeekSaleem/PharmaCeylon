import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { defaultCounterPolicy } from "@pharmaceylon/shared";
import { apiJson } from "@/lib/auth-client";
import { PaymentsCard } from "./payments-card";
import { savePosSettings } from "../lib/tenant-settings";

let authBranch: string | null = "branch-a";
jest.mock("@/lib/use-auth", () => ({ useAuth: () => ({ branchId: authBranch }) }));
jest.mock("@/lib/auth-client", () => ({ apiJson: jest.fn() }));
jest.mock("@/lib/permissions", () => ({ usePermissions: () => ({ permissionKeys: ["tenant.management"] }) }));
jest.mock("../lib/tenant-settings", () => ({
  fetchTenantSettings: jest.fn(async () => ({ posDefaultPaymentMethod: tenantDefault })),
  savePosSettings: jest.fn(async (dto) => ({ posDefaultPaymentMethod: dto.posDefaultPaymentMethod })),
}));
jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));

let tenantDefault = "cash";
const view = {
  branchId: "branch-a",
  branchName: "Colombo",
  version: 4,
  policy: defaultCounterPolicy(),
  registers: [],
  canEdit: true,
};
const cardSwitch = { name: "Allow approved external card payments offline" };
const puts = () => (apiJson as jest.Mock).mock.calls.filter((c) => c[1]?.method === "PUT");

beforeEach(() => {
  authBranch = "branch-a";
  tenantDefault = "cash";
  (apiJson as jest.Mock).mockReset();
  (apiJson as jest.Mock).mockResolvedValue(view);
  (savePosSettings as jest.Mock).mockClear();
});

it("keeps cash always on and saves ways to pay with normalized card merchants", async () => {
  (apiJson as jest.Mock).mockResolvedValue({ ...view, policy: { ...defaultCounterPolicy(), offlineEnabled: true } });
  render(<PaymentsCard />);
  expect(await screen.findByRole("region", { name: "Ways to pay at Colombo" })).toHaveTextContent("Always on");
  expect(screen.getByText(/Applies to counters after their next sync/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("switch", { name: "Accept customer credit online" }));
  fireEvent.click(screen.getByRole("switch", cardSwitch));
  fireEvent.click(screen.getByRole("button", { name: "Add card merchant" }));
  fireEvent.change(screen.getByLabelText("Provider 1"), { target: { value: " Bank " } });
  fireEvent.change(screen.getByLabelText("Merchant ID 1"), { target: { value: " MID-1 " } });
  expect(screen.getByText("3 unsaved changes: ways to pay, card merchants, offline card")).toBeInTheDocument();
  (apiJson as jest.Mock).mockResolvedValue({ ...view, version: 5 });
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(puts()).toHaveLength(1));
  expect(JSON.parse(puts()[0][1].body)).toEqual({
    expectedVersion: 4,
    policy: {
      ...defaultCounterPolicy(),
      onlinePaymentMethods: ["card", "mobile_wallet"],
      offlineEnabled: true,
      offlineExternalCardEnabled: true,
      externalCardMerchants: [{ provider: "Bank", merchantId: "MID-1" }],
    },
  });
  expect(savePosSettings).not.toHaveBeenCalled();
  expect(await screen.findByText("Payments saved.")).toBeInTheDocument();
});

it("saves how sales start on its own, for the whole pharmacy", async () => {
  render(<PaymentsCard />);
  fireEvent.change(await screen.findByLabelText("Default payment method"), { target: { value: "card" } });
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(savePosSettings).toHaveBeenCalledWith({ posDefaultPaymentMethod: "card" }));
  expect(puts()).toHaveLength(0);
});

it("says when this branch's counters fall back to cash from the default", async () => {
  tenantDefault = "card";
  (apiJson as jest.Mock).mockResolvedValue({
    ...view,
    policy: { ...defaultCounterPolicy(), onlinePaymentMethods: ["mobile_wallet"] },
  });
  render(<PaymentsCard />);
  expect(await screen.findByText(/Colombo doesn't take card, so its counters start on cash instead/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("switch", { name: "Accept card online" }));
  expect(screen.queryByText(/start on cash instead\./)).not.toBeInTheDocument();
});

it("can't turn on offline card while the branch doesn't sell offline", async () => {
  render(<PaymentsCard />);
  expect(await screen.findByRole("switch", cardSwitch)).toBeDisabled();
  expect(screen.getByText(/Offline selling is off for this branch/)).toBeInTheDocument();
});

it("still lets the pharmacy-wide default be changed when no branch is chosen", async () => {
  authBranch = null;
  render(<PaymentsCard />);
  expect(screen.getByText(/Choose a branch to manage its ways to pay/)).toBeInTheDocument();
  const select = await screen.findByLabelText("Default payment method");
  await waitFor(() => expect(select).not.toBeDisabled());
  fireEvent.change(select, { target: { value: "card" } });
  expect(screen.getByText("1 unsaved change: how sales start")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(savePosSettings).toHaveBeenCalledWith({ posDefaultPaymentMethod: "card" }));
  expect(puts()).toHaveLength(0);
  expect(await screen.findByText("Payments saved.")).toBeInTheDocument();
});
