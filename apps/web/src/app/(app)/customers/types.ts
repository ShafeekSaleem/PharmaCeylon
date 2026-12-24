import type { PrescriptionPeople } from "../prescriptions/prescription-people";
export const PAGE_SIZE = 25;

export type CustomerStatusFilter = "all" | "owes" | "active" | "inactive";

export type Customer = {
  id: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  isActive: boolean;
  createdAt: string;
};

export type CustomerListItem = Customer & {
  _count: { sales: number; prescriptions: number };
  /** Activity for the list (UI1 Phase 5); absent from an older API. */
  lastVisitAt?: string | null;
  /** Posted sales only, "0.00" when none. */
  spend?: string;
  activePrescriptions?: number;
  /** Soonest end date among active prescriptions (`YYYY-MM-DD…`); null when none ends. */
  nextPrescriptionEnd?: string | null;
  /** Owed on account (#365), "0.00" when nothing; absent from an older API. */
  owes?: string;
};

export type CustomerListResponse = {
  items: CustomerListItem[];
  total: number;
  page: number;
  pageSize: number;
  /** How many customers owe money, and how much together (#365); absent from an older API. */
  owesCount?: number;
  owesTotal?: string;
  /** What each status tab holds under the same search and rewards filter; absent from an older API. */
  views?: Record<CustomerStatusFilter, number>;
};

export type CustomerSale = {
  id: string;
  invoiceNo: string;
  status: string;
  soldAt: string;
  grandTotal: string;
  branch: { name: string };
  prescription: { id: string; rxNumber: string } | null;
  _count: { items: number };
};

/** `GET /customers/:id/purchases`: everything they bought, a page at a time. */
export type CustomerPurchasePage = { items: CustomerSale[]; total: number; page: number; pageSize: number };

export type CustomerPrescription = PrescriptionPeople & {
  id: string;
  rxNumber: string;
  patientName: string;
  doctorName: string;
  issuedOn: string;
  validUntil: string | null;
  branch: { name: string };
};

/** C1 #397: a sale put on credit, for the customer page's Account tab. */
export type CustomerCreditSale = {
  id: string;
  /** "opening": what they owed when the pharmacy started (OB1 C3), listed like a sale. */
  kind?: "sale" | "opening";
  invoiceNo: string;
  status: string;
  soldAt: string;
  grandTotal: string;
  branch: { name: string };
  /** The credit on this sale, net of refunds placed back on credit. */
  creditAmount: string;
  /** What customer payments that still stand have paid against it; absent from an older API. */
  paidAmount?: string;
  unpaidAmount?: string;
};

export type CustomerProfile = {
  customer: Customer;
  sales: CustomerSale[];
  prescriptions: CustomerPrescription[];
  /** How many there are in all; `sales` holds only the latest. Absent from an older API. */
  counts?: { purchases: number; prescriptions: number };
  account?: {
    owes: string;
    /** Whether new sales may go on credit, and the most they may owe; absent from an older API. */
    creditAllowed?: boolean;
    creditLimit?: string | null;
    creditSales: CustomerCreditSale[];
    creditSaleCount: number;
  };
  stats: {
    postedSaleCount: number;
    lifetimeValue: string;
    lastPurchaseAt: string | null;
  };
};

export type CustomerFormValues = {
  fullName: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
};
