/**
 * Customer payments against credit (#397 follow-up): what the web, the counter and the API share.
 * Amounts are decimal strings with two places, like the rest of the money in PharmaCeylon.
 */

export const CUSTOMER_PAYMENT_METHODS = ["cash", "card", "mobile_wallet"] as const;
export type CustomerPaymentMethod = (typeof CUSTOMER_PAYMENT_METHODS)[number];

export const CUSTOMER_PAYMENT_METHOD_LABELS: Record<CustomerPaymentMethod, string> = {
  cash: "Cash",
  card: "Card",
  mobile_wallet: "Mobile wallet",
};

export type CustomerPaymentAllocationView = {
  saleId: string;
  invoiceNo: string;
  soldAt: string;
  amount: string;
};

export type CustomerPaymentView = {
  id: string;
  paymentNo: string;
  amount: string;
  method: CustomerPaymentMethod;
  reference: string | null;
  notes: string | null;
  createdAt: string;
  branchName: string;
  takenBy: string;
  voidedAt: string | null;
  voidReason: string | null;
  allocations: CustomerPaymentAllocationView[];
};

export type RecordCustomerPaymentInput = {
  requestId: string;
  amount: string;
  method: CustomerPaymentMethod;
  reference?: string;
  notes?: string;
  /** Leave out to pay the oldest unpaid sales first. */
  allocations?: { saleId: string; amount: string }[];
};

export type RecordCustomerPaymentResult = {
  payment: CustomerPaymentView;
  owes: string;
  settledSaleIds: string[];
  replayed: boolean;
};

export type CustomerCreditInput = { creditAllowed: boolean; creditLimit: string | null };

/** How long credit has gone unpaid, by the day of the sale. */
export const RECEIVABLE_AGE_BUCKETS = [
  { key: "d0_30", label: "0 to 30 days", from: 0, to: 30 },
  { key: "d31_60", label: "31 to 60 days", from: 31, to: 60 },
  { key: "d61_90", label: "61 to 90 days", from: 61, to: 90 },
  { key: "d90_plus", label: "Over 90 days", from: 91, to: null },
] as const;
export type ReceivableAgeBucket = (typeof RECEIVABLE_AGE_BUCKETS)[number]["key"];
export type ReceivableAgeAmounts = Record<ReceivableAgeBucket, string>;

export type ReceivablesAgeingCustomer = {
  customerId: string;
  fullName: string;
  phone: string | null;
  owes: string;
  creditLimit: string | null;
  /** The oldest unpaid credit sale. */
  oldestSoldAt: string;
  unpaidSales: number;
  ages: ReceivableAgeAmounts;
};

export type ReceivablesAgeingReport = {
  asOf: string;
  total: string;
  customerCount: number;
  ages: ReceivableAgeAmounts;
  customers: ReceivablesAgeingCustomer[];
};
