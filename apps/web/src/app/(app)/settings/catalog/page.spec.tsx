import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import CatalogSettingsPage from "./page";
import { apiJson } from "@/lib/auth-client";
import { fetchTenantSettings, saveTaxSettings } from "../lib/tenant-settings";

jest.mock("@/lib/permissions", () => ({ usePermissions: () => ({ permissionKeys: ["tenant.management"] }) }));
jest.mock("@/components/role-access", () => ({ RolePageGuard: ({ children }: { children: React.ReactNode }) => children }));
jest.mock("@/lib/auth-client", () => ({ apiJson: jest.fn() }));
jest.mock("@/app/(app)/reports/lib/use-profitability-target", () => ({ invalidateProfitabilityTargetCache: jest.fn() }));
jest.mock("../lib/tenant-settings", () => ({ fetchTenantSettings: jest.fn(), saveTaxSettings: jest.fn() }));
jest.mock("@/components/ui", () => {
  const actual = jest.requireActual("@/components/ui");
  return { ...actual, PageHeader: ({ title }: { title: string }) => <h1>{title}</h1> };
});

const settings = { vatRatePercent: 18, vatCalculationMethod: "exclusive", showTaxBreakdownOnDocuments: true };

beforeEach(() => {
  (fetchTenantSettings as jest.Mock).mockResolvedValue(settings);
  (saveTaxSettings as jest.Mock).mockImplementation(async (dto) => ({ ...settings, ...dto }));
  (apiJson as jest.Mock).mockReset();
  (apiJson as jest.Mock).mockResolvedValue({ targetGrossMarginPercent: 25 });
});

it("shows tax, margin and grouping, with the fixed facts as facts", async () => {
  render(<CatalogSettingsPage />);
  expect(await screen.findByLabelText("VAT rate")).toHaveValue(18);
  expect(screen.getByLabelText("Target gross margin")).toHaveValue(25);
  expect(screen.getByText("Added on top of each line's total")).toBeInTheDocument();
  expect(screen.getAllByRole("link", { name: "Manage" })).toHaveLength(2);
});

it("saves only what changed", async () => {
  render(<CatalogSettingsPage />);
  fireEvent.change(await screen.findByLabelText("Target gross margin"), { target: { value: "30" } });
  expect(screen.getByText("1 unsaved change: target margin")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() =>
    expect(apiJson).toHaveBeenCalledWith(
      "/tenant/profitability-target",
      expect.objectContaining({ method: "PATCH", body: JSON.stringify({ targetGrossMarginPercent: 30 }) }),
    ),
  );
  expect(saveTaxSettings).not.toHaveBeenCalled();
  expect(await screen.findByText("Catalogue settings saved.")).toBeInTheDocument();
});

it("refuses a VAT rate over 100", async () => {
  render(<CatalogSettingsPage />);
  fireEvent.change(await screen.findByLabelText("VAT rate"), { target: { value: "180" } });
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  expect(await screen.findByText(/Enter a VAT rate between 0 and 100/)).toBeInTheDocument();
  expect(saveTaxSettings).not.toHaveBeenCalled();
});
