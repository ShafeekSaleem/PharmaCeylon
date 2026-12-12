import type { SignedOperationBody } from "@pharmaceylon/shared";
import type {
  CounterCustomerAccount,
  CounterCustomerPaymentMethod,
  CustomerPaymentReversed,
  CustomerPaymentTaken,
} from "../../shared/ipc-contract";
import { ApiError, type ApiSession } from "../api/api-client";
import { CUSTOMER_PAYMENT, CUSTOMER_PAYMENT_REVERSE } from "../shifts/shift-posting-from-execute";
import type { SignedCommandService } from "../terminal/signed-commands";
import { ActionFailure, type TerminalService } from "../terminal/terminal-service";

/** "1200.50" → 120050. The server sends money as two-decimal strings. */
export const toMinor = (amount: string | null | undefined): number =>
  amount == null ? 0 : Math.round(Number(amount) * 100);
const fromMinor = (minor: number) => (minor / 100).toFixed(2);

type AccountResponse = {
  customerId: string;
  fullName: string;
  owes: string;
  creditAllowed: boolean;
  creditLimit: string | null;
  unpaidSales: Array<{ saleId: string; invoiceNo: string; soldAt: string; unpaidAmount: string }>;
  payments: Array<PaymentResponse>;
};
type PaymentResponse = {
  id: string;
  paymentNo: string;
  amount: string;
  method: CounterCustomerPaymentMethod;
  reference: string | null;
  createdAt: string;
  takenBy: string | null;
  branchName: string;
  voidedAt: string | null;
  allocations: Array<{ saleId: string; invoiceNo: string; amount: string }>;
};

/** The server's answer, cut down to what the counter shows. */
export function toCounterAccount(raw: AccountResponse): CounterCustomerAccount {
  return {
    customerId: raw.customerId,
    fullName: raw.fullName,
    owesMinor: toMinor(raw.owes),
    creditAllowed: raw.creditAllowed,
    creditLimitMinor: raw.creditLimit === null ? null : toMinor(raw.creditLimit),
    unpaidSales: raw.unpaidSales.map((sale) => ({
      saleId: sale.saleId,
      invoiceNo: sale.invoiceNo,
      soldAt: new Date(sale.soldAt).toISOString(),
      unpaidMinor: toMinor(sale.unpaidAmount),
    })),
    payments: raw.payments.map((p) => ({
      customerPaymentId: p.id,
      paymentNo: p.paymentNo,
      amountMinor: toMinor(p.amount),
      method: p.method,
      reference: p.reference,
      createdAt: new Date(p.createdAt).toISOString(),
      takenBy: p.takenBy,
      branchName: p.branchName,
      reversed: p.voidedAt !== null,
      invoiceNos: p.allocations.map((a) => a.invoiceNo),
    })),
  };
}

/** The server's refusals, said for the person at the till. Others keep the server's own words. */
export function paymentRefusal(error: unknown): unknown {
  if (!(error instanceof ApiError)) return error;
  switch (error.code) {
    case "CUSTOMER_OWES_NOTHING":
      return new ActionFailure(error.code, "This customer doesn't owe anything on credit.");
    case "CUSTOMER_PAYMENT_TOO_MUCH":
      return new ActionFailure(error.code, "That's more than the customer owes. Take what they owe or less.");
    case "SHIFT_REQUIRED":
      return new ActionFailure(error.code, "Cash goes into your shift's drawer. Open a shift on this till first.");
    case "SHIFT_HELD_BY_OTHER":
      return new ActionFailure(error.code, "Someone else's shift is open on this till. They close it before you take cash here.");
    case "INSUFFICIENT_DRAWER_CASH":
      return new ActionFailure(error.code, "The drawer doesn't hold enough cash to hand this payment back.");
    case "CUSTOMER_PAYMENT_SALE_REFUNDED":
    case "CUSTOMER_PAYMENT_VOIDED":
      return new ActionFailure(error.code, error.message);
    default:
      return error;
  }
}

/**
 * Customer payments at the online counter: a customer pays back what they owe on credit. Cash goes
 * into the signed-in person's open shift drawer by signed command, so the drawer and the X and Z
 * reports count it; card and mobile wallet are recorded with the counter's login. Oldest unpaid
 * sales are paid first; choosing sales is on the customer's page on the web. Nothing is stored here.
 */
export class CounterCustomerPaymentsService {
  constructor(
    private readonly deps: { api: ApiSession; terminal: TerminalService; commands: SignedCommandService },
  ) {}

  private counter() {
    const current = this.deps.terminal.current();
    if (!current) throw new ActionFailure("NOT_SIGNED_IN", "Sign in at this counter first.");
    return current;
  }

  async account(customerId: string): Promise<CounterCustomerAccount> {
    const { identity } = this.counter();
    return toCounterAccount(
      await this.deps.api.request<AccountResponse>("GET", `/customers/${customerId}/account`, {
        branchId: identity.branchId,
      }),
    );
  }

  async take(input: {
    customerId: string;
    method: CounterCustomerPaymentMethod;
    amountMinor: number;
    reference: string | null;
    requestId: string;
  }): Promise<Omit<CustomerPaymentTaken, "expectedCashMinorAfter">> {
    const { identity, staff } = this.counter();
    const account = await this.account(input.customerId);
    const reference = input.reference?.trim() || null;
    try {
      if (input.method === "cash") {
        const body: SignedOperationBody[typeof CUSTOMER_PAYMENT] = {
          customerId: input.customerId,
          amountMinor: input.amountMinor,
          allocations: [],
          reference,
          notes: null,
        };
        const receipt = await this.deps.commands.execute(CUSTOMER_PAYMENT, body, null);
        const { result } = receipt;
        const invoiceOf = new Map(result.allocations.map((a) => [a.saleId, a.invoiceNo]));
        return {
          customerPaymentId: result.customerPaymentId,
          paymentNo: result.paymentNo,
          customerName: account.fullName,
          method: "cash",
          amountMinor: result.amountMinor,
          owesMinor: result.owesMinor,
          reference,
          takenAt: new Date(receipt.recordedAt).toISOString(),
          takenBy: staff.staffName,
          allocations: result.allocations.map((a) => ({ invoiceNo: a.invoiceNo, amountMinor: a.amountMinor })),
          settledInvoiceNos: result.settledSaleIds.map((id) => invoiceOf.get(id) ?? id),
          alreadyApplied: result.effect === "already_applied",
        };
      }
      const done = await this.deps.api.request<{
        payment: PaymentResponse;
        owes: string;
        settledSaleIds: string[];
        replayed: boolean;
      }>("POST", `/customers/${input.customerId}/payments`, {
        branchId: identity.branchId,
        body: {
          requestId: input.requestId,
          amount: fromMinor(input.amountMinor),
          method: input.method,
          ...(reference ? { reference } : {}),
        },
      });
      const invoiceOf = new Map(done.payment.allocations.map((a) => [a.saleId, a.invoiceNo]));
      return {
        customerPaymentId: done.payment.id,
        paymentNo: done.payment.paymentNo,
        customerName: account.fullName,
        method: input.method,
        amountMinor: toMinor(done.payment.amount),
        owesMinor: toMinor(done.owes),
        reference,
        takenAt: new Date(done.payment.createdAt).toISOString(),
        takenBy: staff.staffName,
        allocations: done.payment.allocations.map((a) => ({ invoiceNo: a.invoiceNo, amountMinor: toMinor(a.amount) })),
        settledInvoiceNos: done.settledSaleIds.map((id) => invoiceOf.get(id) ?? id),
        alreadyApplied: done.replayed,
      };
    } catch (error) {
      throw paymentRefusal(error);
    }
  }

  async reverse(input: {
    customerId: string;
    customerPaymentId: string;
    reason: string;
  }): Promise<Omit<CustomerPaymentReversed, "expectedCashMinorAfter"> & { alreadyApplied: boolean }> {
    const { identity } = this.counter();
    const account = await this.account(input.customerId);
    const payment = account.payments.find((p) => p.customerPaymentId === input.customerPaymentId);
    if (!payment)
      throw new ActionFailure("PAYMENT_NOT_FOUND", "That payment isn't among this customer's last ten. Reverse it on the web.");
    try {
      if (payment.method === "cash") {
        const receipt = await this.deps.commands.execute(
          CUSTOMER_PAYMENT_REVERSE,
          { customerId: input.customerId, customerPaymentId: input.customerPaymentId, reason: input.reason.trim() },
          null,
        );
        return {
          paymentNo: receipt.result.paymentNo,
          method: "cash",
          amountMinor: receipt.result.amountMinor,
          owesMinor: receipt.result.owesMinor,
          alreadyApplied: receipt.result.effect === "already_applied",
        };
      }
      const done = await this.deps.api.request<{ payment: PaymentResponse; owes: string }>(
        "POST",
        `/customers/${input.customerId}/payments/${input.customerPaymentId}/void`,
        { branchId: identity.branchId, body: { reason: input.reason.trim() } },
      );
      return {
        paymentNo: done.payment.paymentNo,
        method: payment.method,
        amountMinor: toMinor(done.payment.amount),
        owesMinor: toMinor(done.owes),
        alreadyApplied: false,
      };
    } catch (error) {
      throw paymentRefusal(error);
    }
  }
}
