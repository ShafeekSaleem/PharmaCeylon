/**
 * SLMC registrations (#301): who is a qualified pharmacist, as a fact an owner records. The API
 * (`/admin/pharmacist-registrations`) owns the rules; this file only shapes what the page shows.
 */

export type RegistrationStatus = "current" | "expired" | "revoked";

/** One row of `GET /admin/pharmacist-registrations`. */
export type PharmacistRegistration = {
  id: string;
  userId: string;
  fullName: string;
  email: string;
  /** False when the account or its membership is deactivated: the check refuses them anyway. */
  accountActive: boolean;
  slmcNumber: string;
  /** `YYYY-MM-DD`; current through this day in the tenant's timezone. */
  expiresOn: string;
  status: RegistrationStatus;
  recordedByUserId: string;
  recordedAt: string;
  revokedAt: string | null;
  revokedByUserId: string | null;
  revocationReason: string | null;
};

/** How far ahead "expires soon" looks. */
export const EXPIRING_SOON_DAYS = 30;

/** A day key, `YYYY-MM-DD`, for a local date. */
export function dayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** The day key `days` after `from`. */
export function addDays(from: string, days: number): string {
  const [y, m, d] = from.split("-").map(Number);
  return dayKey(new Date(y!, m! - 1, d! + days));
}

/** A current registration that lapses within `EXPIRING_SOON_DAYS` of `today`. */
export function expiresSoon(row: PharmacistRegistration, today: string): boolean {
  return row.status === "current" && row.expiresOn <= addDays(today, EXPIRING_SOON_DAYS);
}

/** Days left on a current registration, counting today; 0 on its last day. */
export function daysLeft(row: PharmacistRegistration, today: string): number {
  const [ay, am, ad] = today.split("-").map(Number);
  const [by, bm, bd] = row.expiresOn.split("-").map(Number);
  const ms = Date.UTC(by!, bm! - 1, bd!) - Date.UTC(ay!, am! - 1, ad!);
  return Math.round(ms / 86_400_000);
}

/** The registration the clinical check would rely on: current, on an active account. */
export function counts(row: PharmacistRegistration): boolean {
  return row.status === "current" && row.accountActive;
}

/** Current first, then expired, then revoked; newest recorded first within each. */
export function sortRegistrations(rows: readonly PharmacistRegistration[]): PharmacistRegistration[] {
  const rank: Record<RegistrationStatus, number> = { current: 0, expired: 1, revoked: 2 };
  return [...rows].sort(
    (a, b) => rank[a.status] - rank[b.status] || b.recordedAt.localeCompare(a.recordedAt),
  );
}

type Staff = { id: string; isActive: boolean; userBranchRoles: { branchId: string }[] };
type Branch = { id: string; name: string };

/**
 * Branches where nobody could pass the clinical check today: no active staff member assigned
 * there holds a current registration. Nobody there can dispense controlled medicines or
 * co-sign a prescription.
 */
export function branchesWithoutPharmacist(
  branches: readonly Branch[],
  staff: readonly Staff[],
  registrations: readonly PharmacistRegistration[],
): Branch[] {
  const registered = new Set(registrations.filter(counts).map((r) => r.userId));
  const covered = new Set(
    staff
      .filter((s) => s.isActive && registered.has(s.id))
      .flatMap((s) => s.userBranchRoles.map((r) => r.branchId)),
  );
  return branches.filter((b) => !covered.has(b.id));
}

/** The API's normalisation, so the form can say what will be stored. */
export function normaliseSlmcNumber(raw: string): string {
  return raw.trim().toUpperCase();
}

/** Letters, digits, `/` or `-`, up to 32 characters (the API's rule). */
export function isSlmcNumber(value: string): boolean {
  return /^[A-Z0-9][A-Z0-9/-]{0,31}$/.test(value);
}
