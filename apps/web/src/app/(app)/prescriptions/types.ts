import type { PrescriptionDispensing, PrescriptionPeople } from "./prescription-people";

export const PAGE_SIZE = 25;

/** The quick filters above the register. */
export type RegisterStatus = "all" | "not_checked" | "not_dispensed" | "runs_out" | "valid" | "expired";

/** What the Filter panel holds; "" is no filter. */
export type RegisterPanelFilters = {
  validity: "" | "valid" | "expired" | "no_end";
  issued: "" | "30" | "90" | "over90";
  /** A doctor's name, as recorded. */
  prescriber: string;
  checked: "" | "yes" | "no";
  dispensed: "" | "yes" | "no";
};

export const NO_PANEL_FILTERS: RegisterPanelFilters = {
  validity: "",
  issued: "",
  prescriber: "",
  checked: "",
  dispensed: "",
};

export type RegisterSort = { key: "rxNumber" | "patient" | "prescriber" | "validUntil"; dir: "asc" | "desc" };

export type PrescriptionRow = PrescriptionPeople & {
  id: string;
  rxNumber: string;
  patientName: string;
  doctorName: string;
  doctorRegNo: string | null;
  /** Calendar dates, as UTC midnight. */
  issuedOn: string;
  validUntil: string | null;
  notes: string | null;
  customer: { id: string; fullName: string; phone: string | null } | null;
  _count: { sales: number };
  /** The latest few sales dispensed against it; `_count.sales` has them all. */
  dispensings?: PrescriptionDispensing[];
};

export type RegisterResponse = {
  items: PrescriptionRow[];
  total: number;
  prescribers?: { name: string; count: number }[];
  /** The whole branch register, whatever the filters. Absent from an older API, as is `views`. */
  summary?: {
    total: number;
    valid: number;
    notChecked: number;
    runsOut: { count: number; soonest: string | null };
  };
  /** What each quick filter holds under the same search and filters. */
  views?: Record<RegisterStatus, number>;
};

export type SoldItem = {
  id: string;
  name: string;
  batchNo: string;
  /** `YYYY-MM-DD`. */
  expiryDate: string;
  qty: number;
  needsPrescription: boolean;
};

export type PrescriptionSale = PrescriptionDispensing & {
  /** Null for someone who can't see sales. */
  grandTotal: string | null;
  items: SoldItem[];
};

/** One prescription with what was sold on it: the panel over the register. */
export type PrescriptionRecord = Omit<PrescriptionRow, "dispensings"> & {
  branch: { id: string; name: string };
  dispensings: PrescriptionSale[];
};

export type PrescriptionActivityEntry = {
  id: string;
  kind: "prescription.recorded" | "prescription.dispensed" | "prescription.note";
  at: string;
  actor: { id: string; fullName: string } | null;
  body?: string;
  details: {
    checkedBy?: { fullName: string; slmcNumber: string } | null;
    saleId?: string;
    invoiceNo?: string;
    saleStatus?: string;
    dispensedBy?: string | null;
  };
};
