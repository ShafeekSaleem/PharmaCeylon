import { apiJson } from "@/lib/auth-client";
import type { PharmacistRegistration } from "./registration-model";

/** Every registration in the tenant, current ones first (`users.view`). */
export function fetchRegistrations(): Promise<PharmacistRegistration[]> {
  return apiJson<PharmacistRegistration[]>("/admin/pharmacist-registrations");
}

/**
 * Record or renew a staff member's registration (owner only). A renewal replaces their current
 * registration; the same values again change nothing.
 */
export function recordRegistration(input: {
  userId: string;
  slmcNumber: string;
  expiresOn: string;
}): Promise<PharmacistRegistration> {
  return apiJson<PharmacistRegistration>("/admin/pharmacist-registrations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

/** Revoke a registration with a reason (owner only). Revoking again changes nothing. */
export function revokeRegistration(id: string, reason: string): Promise<PharmacistRegistration> {
  return apiJson<PharmacistRegistration>(`/admin/pharmacist-registrations/${id}/revoke`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reason }),
  });
}
