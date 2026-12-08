import type { TenantProfile, UpdateTenantProfileInput } from "./types";

export const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** The fields a person edits on the page, with the words the Save bar uses for them. */
export const PROFILE_FIELDS = [
  { key: "logoUrl", label: "logo" },
  { key: "displayName", label: "name customers see" },
  { key: "legalName", label: "legal name" },
  { key: "businessRegistrationNo", label: "business registration" },
  { key: "taxIdentificationNo", label: "tax number" },
  { key: "vatRegistrationNo", label: "VAT registration" },
  { key: "addressLine1", label: "address" },
  { key: "addressLine2", label: "address, second line" },
  { key: "city", label: "city" },
  { key: "postalCode", label: "postal code" },
  { key: "phone", label: "phone" },
  { key: "email", label: "email" },
  { key: "fiscalYearStartMonth", label: "financial year" },
] as const satisfies readonly { key: keyof TenantProfile; label: string }[];

export function profileChanges(saved: TenantProfile, draft: TenantProfile): string[] {
  return PROFILE_FIELDS.filter((f) => (saved[f.key] ?? null) !== (draft[f.key] ?? null)).map((f) => f.label);
}

/**
 * What Save sends. Currency and date format are no longer offered on the page (display is fixed
 * to LKR and day-month order), so the stored values are sent back unchanged.
 */
export function toUpdate(p: TenantProfile): UpdateTenantProfileInput {
  return {
    displayName: p.displayName.trim(),
    legalName: p.legalName.trim(),
    currency: p.currency,
    dateFormat: p.dateFormat,
    fiscalYearStartMonth: p.fiscalYearStartMonth,
    businessRegistrationNo: p.businessRegistrationNo,
    logoUrl: p.logoUrl,
    addressLine1: p.addressLine1,
    addressLine2: p.addressLine2,
    city: p.city,
    postalCode: p.postalCode,
    email: p.email,
    phone: p.phone,
    taxIdentificationNo: p.taxIdentificationNo,
    vatRegistrationNo: p.vatRegistrationNo,
  };
}
