import type { ReceivableAgeBucket } from "@pharmaceylon/shared";
import type { PrescriptionPeople } from "../prescriptions/prescription-people";

export const PAGE_SIZE = 25;

export type CustomerStatusFilter = "all" | "owes" | "refill" | "active" | "inactive";

/** What the Filter menu narrows the list by; "" leaves that row out. */
export type CustomerPanelFilters = {
  owes: "" | "over90" | "none";
  lastVisit: "" | "30" | "90" | "over90" | "never";
  prescriptions: "" | "active" | "none";
  /** C1 #397: "members", one tier's id or a follow-up list. */
  loyalty: string;
};

export const NO_PANEL_FILTERS: CustomerPanelFilters = { owes: "", lastVisit: "", prescriptions: "", loyalty: "" };

/** The columns the server can put the whole list in order by; null is the usual name order. */
export type CustomerSort = { key: "name" | "lastVisit" | "bought" | "owes"; dir: "asc" | "desc" };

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
  /**
   * What each chip holds under the same search and filters; absent from an older API, which may
   * also leave out `refill`.
   */
  views?: Record<Exclude<CustomerStatusFilter, "refill">, number> & { refill?: number };
  /** Everyone with a prescription ending by `by` (`YYYY-MM-DD`), whatever the filters. */
  refillDue?: { count: number; by: string };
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
  validUntilSource?: "recorded" | "rule" | null;
  cancelled?: { at: string; reason: string } | null;
  branch: { id?: string; name: string };
};

/** C1 #397: a sale put on credit, for the customer page's credit and purchases. */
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
    /** What they owe by how long ago each sale was made; absent from an older API. */
    unpaidByAge?: Record<ReceivableAgeBucket, { amount: string; sales: number }>;
    /** The newest payment that still stands; null when there is none, absent from an older API. */
    lastPayment?: { amount: string; paidAt: string } | null;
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
