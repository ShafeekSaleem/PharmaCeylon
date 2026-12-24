/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import type { CounterCustomerAccount, LocalShift } from "../../shared/ipc-contract";
import { deviceState, ids, renderWithKeys, stubPos } from "../test/harness";
import { CustomerPaymentTab, parseAmountMinor, paysOff } from "./CustomerPaymentTab";

const customer = { customerId: "00000000-0000-4000-8000-00000000c001", fullName: "Kamal Perera", phone: "0771234567" };
const cashPaymentId = "00000000-0000-4000-8000-00000000f001";

const account: CounterCustomerAccount = {
  customerId: customer.customerId,
  fullName: "Kamal Perera",
  owesMinor: 450_000,
  creditAllowed: true,
  creditLimitMinor: 1_000_000,
  unpaidSales: [
    { saleId: "00000000-0000-4000-8000-00000000a101", invoiceNo: "C1R-000101", soldAt: "2026-12-01T04:00:00.000Z", unpaidMinor: 200_000 },
    { saleId: "00000000-0000-4000-8000-00000000a140", invoiceNo: "C1R-000140", soldAt: "2026-12-05T04:00:00.000Z", unpaidMinor: 250_000 },
  ],
  payments: [
    {
      customerPaymentId: cashPaymentId,
      paymentNo: "CPAY-000002",
      amountMinor: 100_000,
      method: "cash",
      reference: null,
      createdAt: "2026-12-10T05:00:00.000Z",
      takenBy: "Ana Perera",
      branchName: "Kollupitiya",
      reversed: false,
      invoiceNos: ["C1R-000101"],
    },
  ],
};

const device = deviceState({
  staffSession: { workSessionId: ids.session, staffUserId: ids.ana, staffName: "Ana Perera", openedAt: "2026-12-12T02:30:00.000Z" },
});
const openShift = { status: "open", staffUserId: ids.ana, staffName: "Ana Perera", expectedCashMinor: 500_000 } as LocalShift;

let pos: Record<string, jest.Mock>;
let keys = 0;
beforeEach(() => {
  // jsdom has no crypto.randomUUID; each opening of the sheet takes a fresh request id.
  Object.defineProperty(globalThis, "crypto", {
    configurable: true,
    value: { randomUUID: () => `00000000-0000-4000-8000-${String(++keys).padStart(12, "0")}` },
  });
  pos = stubPos({
    searchCustomers: async () => ({ ok: true, value: [customer] }),
    customerAccount: async () => ({ ok: true, value: account }),
    takeCustomerPayment: async () => ({
      ok: true,
      value: {
        customerPaymentId: "00000000-0000-4000-8000-00000000f003",
        paymentNo: "CPAY-000003",
        customerName: "Kamal Perera",
        method: "cash",
        amountMinor: 450_000,
        owesMinor: 0,
        reference: null,
        takenAt: "2026-12-12T09:00:00.000Z",
        takenBy: "Ana Perera",
        allocations: [],
        settledInvoiceNos: ["C1R-000101", "C1R-000140"],
        alreadyApplied: false,
        expectedCashMinorAfter: 950_000,
      },
    }),
    reverseCustomerPayment: async () => ({
      ok: true,
      value: { paymentNo: "CPAY-000002", method: "cash", amountMinor: 100_000, owesMinor: 550_000, expectedCashMinorAfter: 400_000 },
    }),
  });
});
afterEach(cleanup);

async function open(shift: LocalShift | null = openShift, online = true) {
  const onDrawerChanged = jest.fn();
  renderWithKeys(<CustomerPaymentTab device={device} shift={shift} online={online} onDrawerChanged={onDrawerChanged} />);
  if (!online) return onDrawerChanged;
  fireEvent.change(screen.getByLabelText("Customer name or mobile"), { target: { value: "Kamal" } });
  fireEvent.submit(screen.getByLabelText("Customer name or mobile").closest("form")!);
  await act(async () => undefined);
  fireEvent.click(screen.getByRole("button", { name: /Kamal Perera/ }));
  await act(async () => undefined);
  return onDrawerChanged;
}

describe("customer payments on Cash & shift", () => {
  it("reads amounts as typed", () => {
    expect(parseAmountMinor("1,250.50")).toBe(125_050);
    expect(parseAmountMinor("0")).toBeNull();
    expect(parseAmountMinor("12.345")).toBeNull();
  });

  it("pays the oldest sale first, then the next with what is left", () => {
    const [first, second] = account.unpaidSales;
    expect([...paysOff([second!, first!], 250_000)]).toEqual([
      [first!.saleId, 200_000],
      [second!.saleId, 50_000],
    ]);
    expect(paysOff(account.unpaidSales, 0).size).toBe(0);
  });

  it("shows the customer's tier beside their name", async () => {
    pos.searchCustomers!.mockImplementation(async () => ({
      ok: true,
      value: [{ ...customer, rewards: { member: true, tier: { id: "t2", name: "Gold", rank: 2 } } }],
    }));
    await open();
    expect(screen.getByRole("heading", { name: /Kamal Perera\s*Gold/ })).toBeTruthy();
  });

  it("needs the server", async () => {
    await open(openShift, false);
    expect(screen.getByText("Customer payments need the server")).toBeTruthy();
  });

  it("shows what the customer owes, oldest sales first, and takes it all in cash", async () => {
    const onDrawerChanged = await open();
    expect(pos.customerAccount).toHaveBeenCalledWith({ customerId: customer.customerId });
    expect(screen.getByRole("heading", { name: "Kamal Perera" })).toBeTruthy();
    expect(screen.getByText("of a Rs 10,000.00 limit")).toBeTruthy();
    const oldest = screen.getByText("C1R-000101").closest("tr")!;
    expect(within(oldest).getByText("—")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Oldest sale, Rs 2,000" }));
    expect(within(oldest).getByText("Paid in full")).toBeTruthy();
    expect(within(screen.getByText("C1R-000140").closest("tr")!).getByText("—")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "All of it, Rs 4,500" }));
    fireEvent.click(screen.getByRole("button", { name: "Take Rs 4,500.00" }));
    const sheet = screen.getByRole("dialog");
    fireEvent.click(within(sheet).getByRole("button", { name: "Take payment" }));
    await act(async () => undefined);
    expect(pos.takeCustomerPayment).toHaveBeenCalledWith(
      expect.objectContaining({ customerId: customer.customerId, method: "cash", amountMinor: 450_000, reference: null }),
    );
    expect(within(sheet).getByText("Payment taken")).toBeTruthy();
    expect(within(sheet).getByText("C1R-000101, C1R-000140")).toBeTruthy();
    expect(within(sheet).getByText("Rs 9,500.00")).toBeTruthy();
    expect(onDrawerChanged).toHaveBeenCalled();
  });

  it("won't take more than is owed, or cash without your own open shift", async () => {
    await open(null);
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "5000" } });
    expect(screen.getByText(/more than the customer owes/)).toBeTruthy();
    expect(screen.getByText(/Open your shift/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Take a payment" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Card" }));
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "500" } });
    expect((screen.getByRole("button", { name: "Take Rs 500.00" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("reverses a cash payment with a reason", async () => {
    const onDrawerChanged = await open();
    fireEvent.click(screen.getByRole("button", { name: /Reverse/ }));
    const sheet = screen.getByRole("dialog");
    expect(sheet.textContent).toContain("Hand Rs 1,000.00 back out of the drawer");
    const go = within(sheet).getByRole("button", { name: "Reverse payment" }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fireEvent.change(within(sheet).getByLabelText("Reason"), { target: { value: "Wrong customer" } });
    fireEvent.click(go);
    await act(async () => undefined);
    expect(pos.reverseCustomerPayment).toHaveBeenCalledWith({
      customerId: customer.customerId,
      customerPaymentId: cashPaymentId,
      reason: "Wrong customer",
    });
    expect(within(sheet).getByText("Payment reversed")).toBeTruthy();
    expect(onDrawerChanged).toHaveBeenCalled();
  });
});
