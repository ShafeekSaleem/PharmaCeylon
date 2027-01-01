import type {
  CustomerCreditInput,
  CustomerPaymentView,
  ReceivablesAgeingReport,
  RecordCustomerPaymentInput,
  RecordCustomerPaymentResult,
} from "@pharmaceylon/shared";
import { apiJson } from "@/lib/auth-client";

/** Customer payments against credit: the customer page's and the aged report's calls. */
const base = (customerId: string) => `/customers/${customerId}`;

export const paymentsApi = {
  list: (customerId: string) => apiJson<CustomerPaymentView[]>(`${base(customerId)}/payments`),
  record: (customerId: string, body: RecordCustomerPaymentInput) =>
    apiJson<RecordCustomerPaymentResult>(`${base(customerId)}/payments`, { method: "POST", body: JSON.stringify(body) }),
  reverse: (customerId: string, paymentId: string, reason: string) =>
    apiJson<{ payment: CustomerPaymentView; owes: string }>(`${base(customerId)}/payments/${paymentId}/void`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  setCredit: (customerId: string, body: CustomerCreditInput) =>
    apiJson<{ creditAllowed: boolean; creditLimit: string | null }>(`${base(customerId)}/credit`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  ageing: () => apiJson<ReceivablesAgeingReport>("/customers/receivables/ageing"),
};
