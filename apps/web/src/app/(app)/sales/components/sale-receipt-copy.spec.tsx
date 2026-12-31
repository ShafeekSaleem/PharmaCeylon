import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { apiJson } from "@/lib/auth-client";
import { SaleReceiptCopy } from "./sale-receipt-copy";
import type { SaleDetail } from "../types";

jest.mock("@/lib/auth-client", () => ({ apiJson: jest.fn() }));

function sale(overrides: Partial<SaleDetail> = {}): SaleDetail {
  return {
    id: "sale-1",
    invoiceNo: "INV-2610-000042",
    status: "partially_refunded",
    soldAt: "2026-10-20T04:00:00.000Z",
    subtotal: "1000.00",
    discountTotal: "50.00",
    taxTotal: "0.00",
    grandTotal: "950.00",
    amountPaid: "1000.00",
    changeDue: "50.00",
    costTotal: null,
    notes: null,
    branch: { id: "branch-b", name: "Kandy" },
    customer: { id: "customer-1", fullName: "Kamala Silva", phone: "0771234567" },
    prescription: { id: "rx-1", rxNumber: "RX-17", patientName: "Kamala Silva", doctorName: "Fernando" },
    seller: { id: "user-cashier", fullName: "Nimal Perera" },
    dispenser: { id: "user-pharmacist", fullName: "Ruwan Jayasuriya" },
    items: [
      {
        id: "item-1",
        qty: 4,
        unitPrice: "250.00",
        discountAmount: "50.00",
        taxAmount: "0.00",
        lineTotal: "950.00",
        unitCost: null,
        product: { id: "product-1", name: "Amoxicillin 500mg", sku: "AMX-500", unit: "capsule" },
        batch: { id: "batch-1", batchNo: "B-77", expiryDate: "2027-06-30" },
      },
    ],
    payments: [
      { id: "pay-1", method: "cash", amount: "1000.00", reference: null, createdAt: "2026-10-20T04:00:00.000Z" },
      {
        id: "pay-2",
        method: "cash",
        amount: "-237.50",
        reference: "POS refund RET-2026-00003",
        createdAt: "2026-10-21T04:00:00.000Z",
      },
    ],
    refunds: [{ id: "return-1", returnNumber: "RET-2026-00003", amount: "237.50", createdAt: "2026-10-21T04:00:00.000Z" }],
    channel: "desktop_online",
    terminal: { id: "term-1", label: "Front desk" },
    register: { id: "reg-1", tillId: "till-1", label: "Counter 1" },
    shift: {
      id: "shift-1",
      shiftNumber: "S-0042",
      openedAt: "2026-10-20T08:14:00.000Z",
      closedAt: null,
    },
    ...overrides,
  };
}

const SETTINGS = {
  receiptPaperSize: "80mm",
  receiptHeaderText: "PharmaCeylon Kandy",
  receiptFooterText: "Thank you",
  receiptShowLogo: false,
  receiptShowVatBreakdown: true,
  receiptShowStaffName: true,
};

beforeEach(() => {
  document.body.className = "";
  jest.mocked(apiJson).mockImplementation(async (path: string) => {
    if (path === "/tenant/settings") return SETTINGS;
    if (path === "/tenant/profile") return { displayName: "PharmaCeylon", logoUrl: null };
    throw new Error(`Unexpected request ${path}`);
  });
});

it("opens a receipt copy that is marked as a copy and prints only the receipt", async () => {
  const print = jest.fn();
  Object.defineProperty(window, "print", { configurable: true, value: print });
  render(<SaleReceiptCopy sale={sale()} open onClose={jest.fn()} />);

  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText("Copy")).toBeInTheDocument();
  expect(within(dialog).getByText(/Not the original receipt/)).toBeInTheDocument();
  expect(await within(dialog).findByText("PharmaCeylon Kandy")).toBeInTheDocument();
  expect(within(dialog).getByText("Thank you")).toBeInTheDocument();
  // Tendered payments only: the later refund isn't part of the receipt.
  expect(within(dialog).queryByText("LKR -237.50")).not.toBeInTheDocument();

  // The print copy sits directly under <body>, and carries the same mark.
  const printCopy = screen.getByTestId("receipt-print-copy");
  expect(printCopy.parentElement).toBe(document.body);
  expect(within(printCopy).getByText("Copy")).toBeInTheDocument();
  expect(printCopy).toHaveAttribute("data-paper-size", "80mm");

  fireEvent.click(within(dialog).getByRole("button", { name: /Print or save as PDF/ }));
  expect(document.body.classList.length).toBe(1);
  await waitFor(() => expect(print).toHaveBeenCalledTimes(1));

  fireEvent(window, new Event("afterprint"));
  expect(document.body.classList.length).toBe(0);
});
