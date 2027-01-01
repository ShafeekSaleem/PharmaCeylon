/**
 * Who typed a prescription in, and which pharmacist verified it (P1 #47). Registers and inspectors
 * care about the second: the pharmacist whose SLMC registration the counter checked when it was
 * recorded, either a PIN co-signer or a registered pharmacist recording it alone.
 */
export type PrescriptionPeople = {
  recordedBy: { id: string; fullName: string };
  /** Null only for one recorded on the web before registrations were checked there (#295). */
  checkedBy: { id: string; fullName: string; slmcNumber: string } | null;
};

export const NOT_CHECKED_HINT = "Recorded on the web before registrations were checked there";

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
  return `dispensed by ${by.fullName}${by.slmcNumber ? ` · SLMC ${by.slmcNumber}` : " · no registration recorded"}`;
}

/** " · refunded" after a receipt whose goods came back. Voided sales are left out by the server. */
export function refundNote(status: string): string {
  return status === "refunded" ? " · refunded" : status === "partially_refunded" ? " · partly refunded" : "";
}
