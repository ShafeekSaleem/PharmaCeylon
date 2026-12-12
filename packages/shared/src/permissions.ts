/**
 * What `GET /tenant/my-permissions` returns and how a client reads it, shared by the web back
 * office and the mobile app (M2 #398 Phase 0). Moved here from `apps/web/src/lib/permissions.ts`.
 *
 * These answers drive what a client shows (nav items, tabs, enabled buttons). They are UX only:
 * the API's `RolesGuard` is the authority, and every request is checked again there.
 */

/** The body of `GET /tenant/my-permissions` (owners get every key back from the API). */
export type MyPermissionsResponse = {
  permissionKeys: string[];
  /** The tenant's self-approval rule for this person at the active branch. */
  canSelfApprove?: boolean;
  /** Whether this person may use the web back office (or the owner and manager app). */
  backOfficeAccess?: boolean;
};

/** A client's resolved view of the caller's permissions at the active branch. */
export type PermissionGrant = {
  keys: string[];
  canSelfApprove: boolean;
  backOfficeAccess: boolean;
  /** False when the answer couldn't be loaded, so nothing should be treated as granted. */
  accessResolved: boolean;
};

/** The grant a client falls back to when the permissions request fails: nothing. */
export const NO_PERMISSION_GRANT: PermissionGrant = Object.freeze({
  keys: [],
  canSelfApprove: false,
  backOfficeAccess: false,
  accessResolved: false,
}) as PermissionGrant;

/** Reads the API's answer, treating anything missing as not granted. */
export function permissionGrantFromResponse(data: MyPermissionsResponse): PermissionGrant {
  return {
    keys: Array.isArray(data.permissionKeys) ? data.permissionKeys : [],
    canSelfApprove: data.canSelfApprove === true,
    backOfficeAccess: data.backOfficeAccess === true,
    accessResolved: true,
  };
}

/** True when no permission is required, or the caller holds any one of the required keys. */
export function hasPermission(granted: readonly string[], required?: readonly string[]): boolean {
  if (!required || required.length === 0) return true;
  return required.some((key) => granted.includes(key));
}
