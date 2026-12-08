import type { Branch, UpdateBranchInput } from "../types";

/** The contact and licence fields a branch's owner or manager edits in place. Name, code, time
 *  zone and active/inactive stay in the owner's edit dialog. */
export const DETAIL_FIELDS = [
  { key: "addressLine1", label: "address" },
  { key: "addressLine2", label: "address, second line" },
  { key: "city", label: "city" },
  { key: "district", label: "district" },
  { key: "postalCode", label: "postal code" },
  { key: "phone", label: "phone" },
  { key: "email", label: "email" },
  { key: "pharmacyLicenceNo", label: "licence number" },
  { key: "pharmacyLicenceExpiry", label: "licence expiry" },
  { key: "responsiblePharmacist", label: "pharmacist in charge" },
  { key: "pharmacistSlmcNo", label: "SLMC number" },
] as const;

export type DetailKey = (typeof DETAIL_FIELDS)[number]["key"];
export type DetailDraft = Record<DetailKey, string>;

export function toDraft(branch: Branch): DetailDraft {
  const draft = {} as DetailDraft;
  for (const { key } of DETAIL_FIELDS) {
    const value = branch[key] ?? "";
    draft[key] = key === "pharmacyLicenceExpiry" ? value.slice(0, 10) : value;
  }
  return draft;
}

export function detailChanges(saved: DetailDraft, draft: DetailDraft): string[] {
  return DETAIL_FIELDS.filter((f) => saved[f.key].trim() !== draft[f.key].trim()).map((f) => f.label);
}

/** Only the changed fields, blank meaning cleared. A manager's PATCH must not carry identity
 *  keys at all, and this never does. */
export function toUpdate(saved: DetailDraft, draft: DetailDraft): UpdateBranchInput {
  const input: UpdateBranchInput = {};
  for (const { key } of DETAIL_FIELDS) {
    if (saved[key].trim() !== draft[key].trim()) input[key] = draft[key].trim() || null;
  }
  return input;
}

/** "Valid until 31 Mar 2027", "Expired on …" or nothing, for the licence row's hint. */
export function licenceState(expiry: string, today: Date = new Date()): "valid" | "expired" | "none" {
  if (!expiry) return "none";
  const day = today.toISOString().slice(0, 10);
  return expiry < day ? "expired" : "valid";
}
