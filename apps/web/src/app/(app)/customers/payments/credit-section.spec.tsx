import type { ComponentProps } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { CustomerPaymentView } from "@pharmaceylon/shared";
import { CreditSection, creditLine } from "./credit-section";
import { unpaidSales } from "./payments-display";
import { TakePaymentDialog } from "./take-payment-dialog";

const apiJson = jest.fn();
jest.mock("@/lib/auth-client", () => ({ apiJson: (...args: unknown[]) => apiJson(...args) }));

const ACCOUNT = {
  owes: "3000.00",
  creditAllowed: true,
  creditLimit: "25000.00",
  creditSaleCount: 2,
  creditSales: [
    { id: "s2", invoiceNo: "INV-2", status: "posted", soldAt: "2026-12-01T04:00:00Z", grandTotal: "2500.00", branch: { name: "Kandy" }, creditAmount: "2500.00", paidAmount: "500.00", unpaidAmount: "2000.00" },
    { id: "s1", invoiceNo: "INV-1", status: "posted", soldAt: "2026-11-01T04:00:00Z", grandTotal: "1000.00", branch: { name: "Kandy" }, creditAmount: "1000.00", paidAmount: "0.00", unpaidAmount: "1000.00" },
  ],
};

const PAYMENT: CustomerPaymentView = {
  id: "p1",
  paymentNo: "CPAY-00001",
  amount: "500.00",
  method: "card",
  reference: "SLIP-9",
  notes: null,
  createdAt: "2026-12-05T04:00:00Z",
  branchName: "Kandy",
  takenBy: "Nimal Perera",
  voidedAt: null,
  voidReason: null,
  allocations: [{ saleId: "s2", invoiceNo: "INV-2", soldAt: "2026-12-01T04:00:00Z", amount: "500.00" }],
};

type Props = Partial<ComponentProps<typeof CreditSection>>;

function renderSection(props: Props = {}) {
  render(
    <CreditSection
      customerId="c1"
      account={ACCOUNT}
      canReverse={false}
      onUnpaid={jest.fn()}
      onReversed={jest.fn()}
      {...props}
    />,
  );
}

beforeEach(() => {
  apiJson.mockReset();
  apiJson.mockImplementation((url: string) => {
    if (url === "/customers/c1/payments") return Promise.resolve([PAYMENT]);
    return Promise.reject(new Error(`unexpected ${url}`));
  });
});

it("shows the credit allowed and used, the payments, and the way to the unpaid sales", async () => {
  const onUnpaid = jest.fn();
  renderSection({ onUnpaid });
  expect(await screen.findByText("CPAY-00001")).toBeInTheDocument();
  expect(screen.getByText("Limit LKR 25,000.00")).toBeInTheDocument();
  expect(screen.getByText("LKR 22,000.00 left")).toBeInTheDocument();
  expect(screen.getByRole("progressbar", { name: "Credit used" })).toHaveAttribute("aria-valuenow", "12");
  expect(screen.getByText("SLIP-9")).toBeInTheDocument();
  expect(screen.getByText("Kandy, taken by Nimal Perera")).toBeInTheDocument();
  expect(screen.getByText("Up to LKR 25,000.00 · Last paid LKR 500.00 on 5 Dec 2026")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "See the 2 unpaid sales" }));
  expect(onUnpaid).toHaveBeenCalled();
});

it("warns when they are close to the limit, or over it", async () => {
  renderSection({ account: { ...ACCOUNT, owes: "24204.00" } });
  expect(await screen.findByText("Close to the limit: LKR 796.00 left")).toBeInTheDocument();
  renderSection({ account: { ...ACCOUNT, owes: "26000.00" } });
  expect(await screen.findByText("LKR 1,000.00 over the limit")).toBeInTheDocument();
});

function openTakePayment(props: Partial<ComponentProps<typeof TakePaymentDialog>> = {}) {
  render(
    <TakePaymentDialog open customerId="c1" customerName="Gayani Silva" owes={ACCOUNT.owes} sales={unpaidSales(ACCOUNT)} onClose={jest.fn()} onDone={jest.fn()} {...props} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Choose sales" }));
}

it("takes one amount for the chosen sales and fills the oldest first", async () => {
  const onDone = jest.fn();
  openTakePayment({ onDone });
  const boxes = screen.getAllByRole("checkbox");
  expect(boxes.map((b) => b.getAttribute("aria-label"))).toEqual(["Pay INV-1", "Pay INV-2"]);
  fireEvent.click(boxes[1]);
  fireEvent.click(boxes[0]);
  const amount = screen.getByLabelText("Amount (LKR)");
  fireEvent.change(amount, { target: { value: "3000.01" } });
  expect(screen.getByText("That's more than the 3000.00 left on the chosen sales.")).toBeInTheDocument();

  fireEvent.change(amount, { target: { value: "1500" } });
  apiJson.mockResolvedValue({});
  fireEvent.click(screen.getByRole("button", { name: "Record LKR 1,500.00" }));
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  const sent = apiJson.mock.calls[0][1];
  const body = typeof sent.body === "string" ? JSON.parse(sent.body) : sent.body;
  expect(body).toMatchObject({
    amount: "1500.00",
    allocations: [
      { saleId: "s1", amount: "1000.00" },
      { saleId: "s2", amount: "500.00" },
    ],
  });
});

it("keeps All of it in step with the chosen sales until an amount is typed", () => {
  openTakePayment();
  const all = screen.getByRole("button", { name: "All of it" });
  const amount = screen.getByLabelText("Amount (LKR)");
  expect(all).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox", { name: "Pay INV-1" }));
  fireEvent.click(all);
  expect(amount).toHaveValue("1000.00");
  fireEvent.click(screen.getByRole("checkbox", { name: "Pay INV-2" }));
  expect(amount).toHaveValue("3000.00");
  fireEvent.change(amount, { target: { value: "50" } });
  fireEvent.click(screen.getByRole("checkbox", { name: "Pay INV-2" }));
  expect(amount).toHaveValue("50");
});

it("closes only the sales list on Esc or a click outside it", () => {
  const onClose = jest.fn();
  openTakePayment({ elevated: true, onClose });
  fireEvent.click(screen.getByRole("checkbox", { name: "Pay INV-1" }));
  fireEvent.keyDown(screen.getByRole("checkbox", { name: "Pay INV-1" }), { key: "Escape" });
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  expect(onClose).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "Sales to pay 1 sale · LKR 1,000.00" }));
  expect(screen.getByRole("checkbox", { name: "Pay INV-1" })).toBeChecked();
  fireEvent.mouseDown(document.body);
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
});

it("lets a manager reverse a payment with a reason", async () => {
  const onReversed = jest.fn();
  renderSection({ canReverse: true, onReversed });
  await screen.findByText("CPAY-00001");
  apiJson.mockImplementation((url: string) => {
    if (url === "/customers/c1/payments/p1/void") return Promise.resolve({ payment: PAYMENT, owes: "3500.00" });
    if (url === "/customers/c1/payments") return Promise.resolve([{ ...PAYMENT, voidedAt: "2026-12-12T04:00:00Z", voidReason: "Wrong customer" }]);
    return Promise.reject(new Error(`unexpected ${url}`));
  });
  fireEvent.click(screen.getByRole("button", { name: /actions for CPAY-00001|CPAY-00001/i }));
  fireEvent.click(await screen.findByText("Reverse payment"));
  fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "Wrong customer" } });
  fireEvent.click(screen.getByRole("button", { name: "Reverse payment" }));
  await waitFor(() => expect(screen.getByText("Reversed: Wrong customer")).toBeInTheDocument());
  expect(onReversed).toHaveBeenCalledWith("CPAY-00001");
});

it("describes the customer's credit in a few words", () => {
  expect(creditLine({ creditAllowed: false, creditLimit: null })).toBe("Not allowed");
  expect(creditLine({ creditAllowed: true, creditLimit: null })).toBe("Allowed, no limit");
  expect(creditLine({})).toBe("—");
});
