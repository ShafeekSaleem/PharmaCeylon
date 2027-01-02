import { slmcLabel } from "@/lib/slmc";

/**
 * Who typed a prescription in, and which pharmacist verified it (P1 #47). Registers and inspectors
 * care about the second: the pharmacist whose SLMC registration the counter checked when it was
 * recorded, either a PIN co-signer or a registered pharmacist recording it alone.
 */
export type PrescriptionPeople = {
  recordedBy: { id: string; fullName: string };
  /** Null until a pharmacist checks it: recorded on the web before #295, or corrected since. */
  checkedBy: { id: string; fullName: string; slmcNumber: string } | null;
};

export const NOT_CHECKED_HINT = "A pharmacist checks it at a counter, with their PIN";

/** One sale dispensed against a prescription (W5 #67). */
export type PrescriptionDispensing = {
  saleId: string;
  invoiceNo: string;
  status: string;
  dispensedAt: string;
  /** Null for a sale from before dispensers were recorded. */
  dispensedBy: { id: string; fullName: string; slmcNumber: string | null } | null;
};

/** Who dispensed a sale and under which registration, or what wasn't recorded. */
export function dispenserLabel(by: PrescriptionDispensing["dispensedBy"]): string {
  if (!by) return "dispenser not recorded";
  return `dispensed by ${by.fullName}${by.slmcNumber ? ` · ${slmcLabel(by.slmcNumber)}` : " · no registration recorded"}`;
}

/** " · refunded" after a receipt whose goods came back. Voided sales are left out by the server. */
export function refundNote(status: string): string {
  return status === "refunded" ? " · refunded" : status === "partially_refunded" ? " · partly refunded" : "";
}
