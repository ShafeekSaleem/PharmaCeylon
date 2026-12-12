import { randomUUID } from "node:crypto";
import { ApiError, type ApiSession } from "../api/api-client";
import type { SignedCommandService } from "../terminal/signed-commands";
import { ActionFailure, type TerminalService } from "../terminal/terminal-service";
import { CounterCustomerPaymentsService, paymentRefusal, toCounterAccount, toMinor } from "./customer-payments";

const branchId = randomUUID();
const customerId = randomUUID();
const saleA = randomUUID();
const saleB = randomUUID();
const cashPaymentId = randomUUID();
const cardPaymentId = randomUUID();

const account = {
  customerId,
  fullName: "Kamal Perera",
  owes: "4500.00",
  creditAllowed: true,
  creditLimit: "10000.00",
  unpaidSales: [
    { saleId: saleA, invoiceNo: "C1R-000101", soldAt: "2026-12-01T04:00:00.000Z", unpaidAmount: "2000.00" },
    { saleId: saleB, invoiceNo: "C1R-000140", soldAt: "2026-12-05T04:00:00.000Z", unpaidAmount: "2500.00" },
  ],
  payments: [
    {
      id: cashPaymentId,
      paymentNo: "CPAY-000002",
      amount: "1000.00",
      method: "cash" as const,
      reference: null,
      createdAt: "2026-12-10T05:00:00.000Z",
      takenBy: "Sachini R",
      branchName: "Kollupitiya",
      voidedAt: null,
      allocations: [{ saleId: saleA, invoiceNo: "C1R-000101", amount: "1000.00" }],
    },
    {
      id: cardPaymentId,
      paymentNo: "CPAY-000001",
      amount: "500.00",
      method: "card" as const,
      reference: "AUTH-1",
      createdAt: "2026-12-09T05:00:00.000Z",
      takenBy: null,
      branchName: "Kollupitiya",
      voidedAt: "2026-12-09T06:00:00.000Z",
      allocations: [],
    },
  ],
};

function setup(reply: (method: string, path: string, body: unknown) => unknown = () => account) {
  const calls: { method: string; path: string; body?: unknown; branchId?: string }[] = [];
  const executed: { operation: string; body: unknown }[] = [];
  const api = {
    request: async (method: string, path: string, opts: { body?: unknown; branchId?: string } = {}) => {
      calls.push({ method, path, body: opts.body, branchId: opts.branchId });
      return reply(method, path, opts.body);
    },
  };
  const terminal = {
    current: () => ({
      identity: { branchId },
      staff: { workSessionId: randomUUID(), staffUserId: randomUUID(), staffName: "Sachini R", openedAt: "" },
    }),
  };
  let receipt: unknown = null;
  const commands = {
    execute: async (operation: string, body: unknown) => {
      executed.push({ operation, body });
      return receipt;
    },
  };
  const service = new CounterCustomerPaymentsService({
    api: api as unknown as ApiSession,
    terminal: terminal as unknown as TerminalService,
    commands: commands as unknown as SignedCommandService,
  });
  return { service, calls, executed, setReceipt: (r: unknown) => (receipt = r) };
}

describe("customer payments at the counter", () => {
  it("reads money as minor units", () => {
    expect(toMinor("4500.00")).toBe(450_000);
    expect(toMinor("0.10")).toBe(10);
    expect(toMinor(null)).toBe(0);
  });

  it("shows what the customer owes, oldest sales first, and which payments were reversed", () => {
    const view = toCounterAccount(account);
    expect(view.owesMinor).toBe(450_000);
    expect(view.creditLimitMinor).toBe(1_000_000);
    expect(view.unpaidSales.map((s) => [s.invoiceNo, s.unpaidMinor])).toEqual([
      ["C1R-000101", 200_000],
      ["C1R-000140", 250_000],
    ]);
    expect(view.payments.map((p) => [p.paymentNo, p.reversed, p.invoiceNos])).toEqual([
      ["CPAY-000002", false, ["C1R-000101"]],
      ["CPAY-000001", true, []],
    ]);
  });

  it("asks the server for the account at this counter's branch", async () => {
    const { service, calls } = setup();
    await service.account(customerId);
    expect(calls).toEqual([{ method: "GET", path: `/customers/${customerId}/account`, body: undefined, branchId }]);
  });

  it("takes cash by signed command, oldest sales first, and says which sales it finished", async () => {
    const { service, executed, setReceipt } = setup();
    const newId = randomUUID();
    setReceipt({
      recordedAt: Date.parse("2026-12-12T09:00:00.000Z"),
      result: {
        type: "customer_payment.recorded",
        customerPaymentId: newId,
        paymentNo: "CPAY-000003",
        customerId,
        amountMinor: 300_000,
        owesMinor: 150_000,
        settledSaleIds: [saleA],
        allocations: [
          { saleId: saleA, invoiceNo: "C1R-000101", amountMinor: 200_000 },
          { saleId: saleB, invoiceNo: "C1R-000140", amountMinor: 100_000 },
        ],
        effect: "applied",
      },
    });
    const taken = await service.take({
      customerId,
      method: "cash",
      amountMinor: 300_000,
      reference: "  ",
      requestId: randomUUID(),
    });
    expect(executed).toEqual([
      {
        operation: "POST /api/v1/customers/:id/payments",
        body: { customerId, amountMinor: 300_000, allocations: [], reference: null, notes: null },
      },
    ]);
    expect(taken).toMatchObject({
      customerPaymentId: newId,
      customerName: "Kamal Perera",
      method: "cash",
      owesMinor: 150_000,
      takenBy: "Sachini R",
      settledInvoiceNos: ["C1R-000101"],
      alreadyApplied: false,
      takenAt: "2026-12-12T09:00:00.000Z",
    });
  });

  it("records card and wallet with the counter's login, once per request id", async () => {
    const requestId = randomUUID();
    const { service, calls, executed } = setup((method, path) =>
      method === "GET"
        ? account
        : {
            payment: { ...account.payments[0], id: randomUUID(), method: "card", amount: "500.00", reference: "AUTH-9" },
            owes: "4000.00",
            settledSaleIds: [],
            replayed: true,
          },
    );
    const taken = await service.take({ customerId, method: "card", amountMinor: 50_000, reference: "AUTH-9", requestId });
    expect(executed).toEqual([]);
    expect(calls[1]).toEqual({
      method: "POST",
      path: `/customers/${customerId}/payments`,
      branchId,
      body: { requestId, amount: "500.00", method: "card", reference: "AUTH-9" },
    });
    expect(taken).toMatchObject({ method: "card", owesMinor: 400_000, alreadyApplied: true });
  });

  it("hands cash back by signed command and reverses card on the plain route", async () => {
    const { service, calls, executed, setReceipt } = setup((method) =>
      method === "GET" ? account : { payment: { ...account.payments[1] }, owes: "5000.00" },
    );
    setReceipt({
      recordedAt: Date.now(),
      result: {
        type: "customer_payment.reversed",
        customerPaymentId: cashPaymentId,
        paymentNo: "CPAY-000002",
        customerId,
        amountMinor: 100_000,
        owesMinor: 550_000,
        effect: "applied",
      },
    });
    const cash = await service.reverse({ customerId, customerPaymentId: cashPaymentId, reason: " Wrong customer " });
    expect(executed[0]).toEqual({
      operation: "POST /api/v1/customers/:id/payments/:paymentId/void",
      body: { customerId, customerPaymentId: cashPaymentId, reason: "Wrong customer" },
    });
    expect(cash).toEqual({ paymentNo: "CPAY-000002", method: "cash", amountMinor: 100_000, owesMinor: 550_000, alreadyApplied: false });

    const card = await service.reverse({ customerId, customerPaymentId: cardPaymentId, reason: "Card declined later" });
    expect(calls.at(-1)).toMatchObject({
      method: "POST",
      path: `/customers/${customerId}/payments/${cardPaymentId}/void`,
      body: { reason: "Card declined later" },
    });
    expect(card).toMatchObject({ method: "card", owesMinor: 500_000 });
  });

  it("won't reverse a payment that isn't among the customer's last ten", async () => {
    const { service } = setup();
    await expect(
      service.reverse({ customerId, customerPaymentId: randomUUID(), reason: "Mistake" }),
    ).rejects.toMatchObject({ code: "PAYMENT_NOT_FOUND" });
  });

  it("says the server's refusals for the person at the till", () => {
    const tooMuch = paymentRefusal(new ApiError(400, "CUSTOMER_PAYMENT_TOO_MUCH", "x", {}));
    expect(tooMuch).toBeInstanceOf(ActionFailure);
    expect((tooMuch as ActionFailure).message).toMatch(/more than the customer owes/);
    expect((paymentRefusal(new ApiError(409, "SHIFT_REQUIRED", "x", {})) as ActionFailure).message).toMatch(
      /Open a shift/,
    );
    const other = new ApiError(500, "OOPS", "Server error", {});
    expect(paymentRefusal(other)).toBe(other);
  });
});
