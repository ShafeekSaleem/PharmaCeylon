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

/** The "Pharmacist checked by" value, as name and a second line. */
export function checkedByLabel(checkedBy: PrescriptionPeople["checkedBy"]) {
  return checkedBy
    ? { name: checkedBy.fullName, detail: `SLMC ${checkedBy.slmcNumber}` }
    : { name: "Not checked", detail: "Recorded on the web before registrations were checked there" };
}

/** One sale dispensed against a prescription (W5 #67). */
export type PrescriptionDispensing = {
  saleId: string;
  invoiceNo: string;
  status: string;
  dispensedAt: string;
  /** Null for a sale from before dispensers were recorded. */
  dispensedBy: { id: string; fullName: string; slmcNumber: string | null } | null;
};

/** The "Dispensed" cell: how many times, and the latest — by whom, under which registration. */
export function dispensedLabel(count: number, latest: PrescriptionDispensing | undefined) {
  if (count === 0 || !latest) return { main: "Not yet", detail: null };
  const by = latest.dispensedBy
    ? `${latest.dispensedBy.fullName}${latest.dispensedBy.slmcNumber ? ` · SLMC ${latest.dispensedBy.slmcNumber}` : " · no registration recorded"}`
    : "Dispenser not recorded";
  // Voided sales are left out by the server; a refund is said, since the goods came back.
  const refund = latest.status === "refunded" ? " · refunded" : latest.status === "partially_refunded" ? " · partly refunded" : "";
  return { main: `${count} time${count === 1 ? "" : "s"}`, detail: `Last ${latest.invoiceNo}${refund} · ${by}` };
}
