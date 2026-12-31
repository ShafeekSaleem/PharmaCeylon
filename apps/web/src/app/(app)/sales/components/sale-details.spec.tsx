import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SaleSheet } from "./sale-details";
import { summarizeSalePayment } from "./sale-payment";
import type { SaleDetail } from "../types";

jest.mock("@/lib/auth-client", () => ({ apiJson: jest.fn() }));
// The refund panel and the activity have their own specs.
jest.mock("./sale-refund-panel", () => {
  const { createElement } = jest.requireActual<typeof import("react")>("react");
  return {
    SaleRefundPanel: ({ onChanged }: { onChanged?: () => void }) =>
      createElement("button", { type: "button", onClick: onChanged }, "Refund changed"),
  };
});
jest.mock("./sale-activity", () => ({ SaleActivity: () => null }));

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

type Payment = SaleDetail["payments"][number];
const payment = (id: string, method: Payment["method"], amount: string, reference: string | null = null): Payment => ({
  id,
  method,
  amount,
  reference,
  createdAt: "2026-10-20T04:00:00.000Z",
});

function renderSheet(detail: SaleDetail, onChanged = jest.fn()) {
  const props = { open: true, row: null, error: null, onClose: jest.fn(), onReceiptCopy: jest.fn(), onChanged };
  const view = render(<SaleSheet {...props} sale={detail} />);
  return { ...view, onChanged, reread: (next: SaleDetail) => view.rerender(<SaleSheet {...props} sale={next} />) };
}

const paymentPart = () => screen.getByRole("region", { name: "Payment" });
/** Every line of the Payment part as "name amount", top to bottom. */
function paymentLines(): string[] {
  const part = paymentPart();
  const moved = within(part)
    .queryAllByRole("listitem")
    .map((item) => `${item.querySelector("span")!.textContent} ${item.lastElementChild!.textContent}`);
  const totals = [...part.querySelectorAll(".totals > div")].map(
    (row) => `${row.firstElementChild!.textContent} ${row.lastElementChild!.textContent}`,
  );
  return [...moved, ...totals];
}

it("shows the items, the total and how it was paid in one tab, with no page to go to", () => {
  renderSheet(sale());
  const sheet = screen.getByRole("dialog", { name: "INV-2610-000042" });
  expect(within(sheet).getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
    "Items & payment",
    "Returns1",
    "Activity",
  ]);
  expect(within(sheet).queryByRole("link", { name: /full page/i })).not.toBeInTheDocument();

  expect(within(sheet).getByText("Part refunded")).toBeInTheDocument();
  expect(within(sheet).getByText("Counter 1 · sold by Nimal Perera · Shift S-0042")).toBeInTheDocument();
  expect(within(sheet).getByText("Amoxicillin 500mg")).toBeInTheDocument();
  expect(within(sheet).getByText("Batch B-77 · expires 06/2027")).toBeInTheDocument();
  expect(within(sheet).getByText("Total").nextSibling).toHaveTextContent("LKR 950.00");
  expect(within(sheet).getByText("Ruwan Jayasuriya")).toBeInTheDocument();
  expect(within(sheet).getByRole("link", { name: "Kamala Silva" })).toHaveAttribute("href", "/customers/customer-1");
  expect(within(sheet).getByRole("link", { name: "Rx RX-17" })).toHaveAttribute("href", "/prescriptions?q=RX-17");

  // 1,000.00 in, 50.00 change, 237.50 back: 712.50 stays.
  expect(paymentLines()).toEqual([
    "Cash LKR 1,000.00",
    "Change given − LKR 50.00",
    "Refund to cash − LKR 237.50",
    "Paid after refunds LKR 712.50",
  ]);
  expect(within(paymentPart()).getByText(/ · RET-2026-00003$/)).toBeInTheDocument();
  // The payment comes after the total, and before who the customer was.
  const order = Node.DOCUMENT_POSITION_FOLLOWING;
  expect(screen.getByText("Total").compareDocumentPosition(paymentPart()) & order).toBeTruthy();
  expect(paymentPart().compareDocumentPosition(screen.getByText("Customer")) & order).toBeTruthy();

  fireEvent.click(within(sheet).getByRole("tab", { name: /Returns/ }));
  expect(within(sheet).getByText("RET-2026-00003")).toBeInTheDocument();
  expect(within(sheet).getByText(/scan this receipt on the desktop app/)).toBeInTheDocument();
});

const plain = { status: "posted" as const, refunds: [], changeDue: "0.00", amountPaid: "950.00" };

it("lists each part of a split payment with its reference", () => {
  renderSheet(
    sale({
      ...plain,
      payments: [
        payment("p1", "card", "600.00", "AUTH4411"),
        payment("p2", "mobile_wallet", "200.00", "WAL-9"),
        payment("p3", "loyalty_points", "150.00"),
      ],
    }),
  );
  expect(paymentLines()).toEqual([
    "Card LKR 600.00",
    "Mobile wallet LKR 200.00",
    "Rewards points LKR 150.00",
    "Paid LKR 950.00",
  ]);
  expect(within(paymentPart()).getByText(/ · AUTH4411$/)).toBeInTheDocument();
});

it("says what is still owed on a credit sale, and never calls credit paid", () => {
  const onCredit = { ...plain, payments: [payment("p1", "cash", "200.00"), payment("p2", "credit", "750.00")] };
  const { reread } = renderSheet(sale({ ...onCredit, credit: { paidBack: "300.00", owed: "450.00" } }));
  expect(paymentLines()).toEqual([
    "Cash LKR 200.00",
    "Credit LKR 750.00",
    "Paid LKR 200.00",
    "On credit LKR 750.00",
    "Paid back since − LKR 300.00",
    "Still owed LKR 450.00",
  ]);

  // Someone who may not see customers gets the credit, not what has been paid back on it.
  reread(sale({ ...onCredit, credit: null }));
  expect(paymentLines().slice(2)).toEqual(["Paid LKR 200.00", "On credit LKR 750.00"]);
});

it("takes a refund to credit off the credit, not off the money", () => {
  const detail = sale({
    ...plain,
    amountPaid: "0.00",
    payments: [payment("p1", "credit", "950.00"), payment("p2", "credit", "-237.50", "POS refund RET-2026-00003")],
    refunds: sale().refunds,
    credit: { paidBack: "0.00", owed: "712.50" },
  });
  expect(summarizeSalePayment(detail)).toMatchObject({ paid: 0, credit: 71250 });
  renderSheet(detail);
  expect(paymentLines()).toEqual([
    "Credit LKR 950.00",
    "Refund to credit − LKR 237.50",
    "On credit LKR 712.50",
    "Still owed LKR 712.50",
  ]);
});

it("doesn't call a voided sale or a card that failed paid", () => {
  const { reread } = renderSheet(
    sale({ ...plain, status: "voided", payments: [payment("p1", "cash", "950.00")] }),
  );
  expect(paymentLines()).toEqual(["Cash LKR 950.00"]);
  expect(within(paymentPart()).getByRole("note")).toHaveTextContent(/voided/);

  reread(sale({ ...plain, displayStatus: "payment_issue", payments: [payment("p1", "card", "950.00")] }));
  expect(within(paymentPart()).getByRole("note")).toHaveTextContent(/card payment for this sale did not go through/);
  expect(paymentLines()).toEqual(["Card LKR 950.00", "Recorded at the counter LKR 950.00"]);
});

it("says so when a sale has no payment line, and still shows a refund whose line is missing", () => {
  const { reread } = renderSheet(sale({ ...plain, amountPaid: "0.00", payments: [] }));
  expect(within(paymentPart()).getByText(/No payment line is recorded/)).toBeInTheDocument();
  expect(paymentLines()).toEqual([]);

  reread(sale({ ...plain, payments: [payment("p1", "cash", "950.00")], refunds: sale().refunds }));
  expect(paymentLines()).toEqual([
    "Cash LKR 950.00",
    "Refunded − LKR 237.50",
    "Paid after refunds LKR 712.50",
  ]);
});

it("uses the list's one status when the API sends it", () => {
  renderSheet(sale({ displayStatus: "refund_waiting" }));
  expect(screen.getByText("Refund waiting")).toBeInTheDocument();
});

it("shows costs only when the API sends them", () => {
  const { reread } = renderSheet(sale());
  expect(screen.queryByText("Cost of goods")).not.toBeInTheDocument();
  expect(screen.queryByText(/cost LKR/)).not.toBeInTheDocument();

  reread(sale({ costTotal: "482.00", items: [{ ...sale().items[0]!, unitCost: "120.50" }] }));
  expect(screen.getByText("LKR 482.00")).toBeInTheDocument();
  expect(screen.getByText(/cost LKR 120\.50 each/)).toBeInTheDocument();
});

it("shows the counter receipt and when it reached the server", () => {
  renderSheet(
    sale({
      invoiceNo: "INV-2610-000186",
      status: "posted",
      offlineReceipt: {
        receiptNumber: "C1R-000186",
        recordedAt: "2026-10-20T03:48:00.000Z",
        syncedAt: "2026-10-20T04:30:00.000Z",
      },
    }),
  );
  expect(screen.getByText("Counter receipt C1R-000186")).toBeInTheDocument();
  expect(screen.getByText("Reached the server").nextSibling).toHaveTextContent(/10:00/);
});

it("explains an offline sale whose stock waits on a case, and links the case", () => {
  const { reread } = renderSheet(
    sale({ status: "posted", offlineSyncState: "held", reconciliationCaseId: null, offlineReceipt: null }),
  );
  expect(screen.getByText(/Its stock waits on an open stock case/)).toBeInTheDocument();
  expect(screen.getByText("Not yet sent")).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "open the case" })).not.toBeInTheDocument();

  reread(sale({ status: "posted", offlineSyncState: "held", reconciliationCaseId: "case-2148" }));
  expect(screen.getByRole("link", { name: "open the case" })).toHaveAttribute(
    "href",
    "/inventory/stock-cases?caseId=case-2148",
  );
});

it("stays on the Returns tab when a refund action re-reads the sale", async () => {
  const { onChanged, reread } = renderSheet(sale());
  fireEvent.click(screen.getByRole("tab", { name: /Returns/ }));
  fireEvent.click(screen.getByRole("button", { name: "Refund changed" }));
  await waitFor(() => expect(onChanged).toHaveBeenCalled());
  reread(sale({ displayStatus: "refund_waiting" }));
  expect(screen.getByRole("tab", { name: /Returns/ })).toHaveAttribute("aria-selected", "true");
});
