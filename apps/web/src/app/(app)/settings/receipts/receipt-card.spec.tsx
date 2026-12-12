import { fireEvent, render, screen, within } from "@testing-library/react";
import { ReceiptCard } from "./receipt-card";
import { fetchTenantSettings } from "../lib/tenant-settings";

jest.mock("@/lib/permissions", () => ({ usePermissions: () => ({ permissionKeys: ["tenant.management"] }) }));
jest.mock("../lib/tenant-settings", () => ({
  fetchTenantSettings: jest.fn(),
  savePosSettings: jest.fn(),
  saveReceiptSettings: jest.fn(),
}));
jest.mock("../tenant-profile/api", () => ({
  fetchTenantProfile: jest.fn().mockResolvedValue({
    displayName: "City Pharmacy",
    logoUrl: null,
    addressLine1: "18 Dalada Veediya",
    city: "Kandy",
    phone: "081 222 3344",
  }),
}));

beforeEach(() => {
  (fetchTenantSettings as jest.Mock).mockResolvedValue({
    posAutoPrintReceipt: false,
    receiptPaperSize: "80mm",
    receiptHeaderText: null,
    receiptFooterText: "Thank you",
    receiptShowLogo: false,
    receiptShowVatBreakdown: true,
    receiptShowStaffName: true,
    receiptShowLoyaltyPoints: false,
  });
});

it("previews the receipt as the form stands, before it is saved", async () => {
  render(<ReceiptCard />);
  const preview = await screen.findByRole("figure", { name: "Receipt preview" });
  expect(await within(preview).findByText("City Pharmacy")).toBeInTheDocument();
  expect(within(preview).getByText("18 Dalada Veediya, Kandy")).toBeInTheDocument();
  expect(within(preview).getByText("Preview · 80 mm")).toBeInTheDocument();
  expect(within(preview).getByText("Cashier: Sachini R.")).toBeInTheDocument();
  expect(within(preview).getByText("incl. VAT 18%")).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText("Bottom line"), { target: { value: "Returns within 7 days" } });
  fireEvent.click(screen.getByRole("switch", { name: "Show cashier name" }));
  fireEvent.change(screen.getByLabelText("Paper"), { target: { value: "58mm" } });

  expect(within(preview).getByText("Returns within 7 days")).toBeInTheDocument();
  expect(within(preview).queryByText("Cashier: Sachini R.")).not.toBeInTheDocument();
  expect(within(preview).getByText("Preview · 58 mm")).toBeInTheDocument();
  expect(screen.getByText("3 unsaved changes: bottom line, cashier name, paper")).toBeInTheDocument();
});

it("previews and saves the loyalty points box (C1 #397)", async () => {
  const { saveReceiptSettings } = jest.requireMock("../lib/tenant-settings") as { saveReceiptSettings: jest.Mock };
  saveReceiptSettings.mockImplementation(async (dto: object) => ({
    ...(await (fetchTenantSettings as jest.Mock)()),
    ...dto,
  }));
  render(<ReceiptCard />);
  const preview = await screen.findByRole("figure", { name: "Receipt preview" });
  expect(within(preview).queryByLabelText("Loyalty points box")).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("switch", { name: "Show loyalty points" }));
  expect(within(preview).getByLabelText("Loyalty points box")).toBeInTheDocument();
  expect(screen.getByText("1 unsaved change: loyalty points")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: /save/i }));
  await screen.findByText("Receipt settings saved.");
  expect(saveReceiptSettings).toHaveBeenCalledWith(expect.objectContaining({ receiptShowLoyaltyPoints: true }));
});
