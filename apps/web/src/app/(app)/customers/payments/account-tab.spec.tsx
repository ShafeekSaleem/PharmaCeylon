import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { CustomerPaymentView } from "@pharmaceylon/shared";
import { AccountTab, creditLine } from "./account-tab";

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

function renderTab(perms: { collect?: boolean; reverse?: boolean; credit?: boolean } = {}, onChanged = jest.fn()) {
  render(
    <AccountTab
      customerId="c1"
      customerName="Gayani Silva"
      account={ACCOUNT}
      member={null}
      creditEarnsWhenPaid={null}
      canCollect={perms.collect ?? false}
      canReverse={perms.reverse ?? false}
      canManageCredit={perms.credit ?? false}
      onChanged={onChanged}
    />,
  );
  return onChanged;
}

beforeEach(() => {
  apiJson.mockReset();
  apiJson.mockImplementation((url: string) => {
    if (url === "/customers/c1/payments") return Promise.resolve([PAYMENT]);
    return Promise.reject(new Error(`unexpected ${url}`));
  });
});

it("shows what's owed, the credit allowed, each sale's paid and unpaid parts, and the payments", async () => {
  renderTab();
  expect(await screen.findByText("CPAY-00001")).toBeInTheDocument();
  expect(screen.getByText("Up to LKR 25,000.00")).toBeInTheDocument();
  expect(screen.getByText("LKR 2,000.00")).toBeInTheDocument();
  expect(screen.getByText("SLIP-9")).toBeInTheDocument();
  expect(screen.getByText("Kandy, taken by Nimal Perera")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Take a payment" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Credit settings" })).toBeNull();
});

it("records a payment against the oldest sales with one request id", async () => {
  const onChanged = renderTab({ collect: true });
  await screen.findByText("CPAY-00001");
  apiJson.mockImplementation((url: string, init?: RequestInit) => {
    if (url === "/customers/c1/payments" && init?.method === "POST") {
      return Promise.resolve({ payment: { ...PAYMENT, id: "p2", paymentNo: "CPAY-00002", amount: "1200.00" }, owes: "1800.00", settledSaleIds: ["s1"], replayed: false });
    }
    if (url === "/customers/c1/payments") return Promise.resolve([PAYMENT]);
    return Promise.reject(new Error(`unexpected ${url}`));
  });

  fireEvent.click(screen.getByRole("button", { name: "Take a payment" }));
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "1200" } });
  expect(screen.getByText("LKR 1,800.00")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Record LKR 1,200.00" }));

  expect(await screen.findByText(/Recorded LKR 1,200.00 as CPAY-00002. They now owe LKR 1,800.00./)).toBeInTheDocument();
  const post = apiJson.mock.calls.find(([, init]) => init?.method === "POST")!;
  const body = JSON.parse(post[1].body as string);
  expect(body).toMatchObject({ amount: "1200.00", method: "cash" });
  expect(body.allocations).toBeUndefined();
  expect(body.requestId).toMatch(/^[0-9a-f-]{36}$/);
  expect(onChanged).toHaveBeenCalled();
});

it("lets staff choose the sales, oldest first in the list", async () => {
  renderTab({ collect: true });
  await screen.findByText("CPAY-00001");
  fireEvent.click(screen.getByRole("button", { name: "Take a payment" }));
  fireEvent.click(screen.getByRole("button", { name: "Choose sales" }));
  const inputs = screen.getAllByRole("textbox", { name: /Amount for/ });
  expect(inputs.map((i) => i.getAttribute("aria-label"))).toEqual(["Amount for INV-1", "Amount for INV-2"]);
  fireEvent.change(inputs[1], { target: { value: "2000.01" } });
  expect(screen.getByText("INV-2 has 2000.00 left to pay.")).toBeInTheDocument();
});

it("lets a manager reverse a payment with a reason", async () => {
  const onChanged = renderTab({ reverse: true });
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
  expect(await screen.findByText("Reversed CPAY-00001.")).toBeInTheDocument();
  await waitFor(() => expect(screen.getByText("Reversed: Wrong customer")).toBeInTheDocument());
  expect(onChanged).toHaveBeenCalled();
});

it("describes the customer's credit in a few words", () => {
  expect(creditLine({ creditAllowed: false, creditLimit: null })).toBe("Not allowed");
  expect(creditLine({ creditAllowed: true, creditLimit: null })).toBe("Allowed, no limit");
  expect(creditLine({})).toBe("—");
});
