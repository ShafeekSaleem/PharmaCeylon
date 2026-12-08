import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import OperationsSettingsPage from "./page";
import { fetchTenantSettings, saveInventorySettings, savePurchasingSettings } from "../lib/tenant-settings";

jest.mock("@/lib/permissions", () => ({ usePermissions: () => ({ permissionKeys: ["tenant.management"] }) }));
jest.mock("../lib/tenant-settings", () => ({
  fetchTenantSettings: jest.fn(),
  saveInventorySettings: jest.fn(),
  savePurchasingSettings: jest.fn(),
}));
jest.mock("@/components/ui", () => {
  const actual = jest.requireActual("@/components/ui");
  return { ...actual, PageHeader: ({ title }: { title: string }) => <h1>{title}</h1> };
});

const settings = {
  expiryWarningDays: 90,
  lowStockThresholdUnits: 20,
  goodsReceiptOverTolerancePercent: 5,
  purchasePriceVarianceTolerancePercent: 2,
};

beforeEach(() => {
  (fetchTenantSettings as jest.Mock).mockResolvedValue(settings);
  (saveInventorySettings as jest.Mock).mockImplementation(async (dto) => ({ ...settings, ...dto }));
  (savePurchasingSettings as jest.Mock).mockImplementation(async (dto) => ({ ...settings, ...dto }));
});

it("shows the safety rules and today's facts, with the four numbers editable", async () => {
  render(<OperationsSettingsPage />);
  expect(await screen.findByText(/expired batches and stock below zero can never be sold/)).toBeInTheDocument();
  expect(screen.getByText("Nearest expiry first")).toBeInTheDocument();
  expect(screen.getByLabelText("Expiry warning")).toHaveValue(90);
  expect(screen.getByLabelText("Accept a higher price up to")).toHaveValue(2);
});

it("saves only the group that changed", async () => {
  render(<OperationsSettingsPage />);
  fireEvent.change(await screen.findByLabelText("Accept extra units up to"), { target: { value: "10" } });
  expect(screen.getByText("1 unsaved change: extra units")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() =>
    expect(savePurchasingSettings).toHaveBeenCalledWith({
      goodsReceiptOverTolerancePercent: 10,
      purchasePriceVarianceTolerancePercent: 2,
    }),
  );
  expect(saveInventorySettings).not.toHaveBeenCalled();
  expect(await screen.findByText("Stock rules saved.")).toBeInTheDocument();
});
