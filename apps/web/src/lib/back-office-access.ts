import type { PosRollout } from "./branch-rollout";

export function isPersonalAccountPath(pathname: string): boolean {
  // The settings home itself is open: it only lists the pages the person may open.
  if (pathname === "/settings") return true;
  return ["/settings/my-profile", "/settings/password-login", "/settings/appearance"].some(
    (path) => pathname === path || pathname.startsWith(`${path}/`),
  );
}

export function mayOpenWebPath(
  pathname: string,
  backOfficeAccess: boolean,
  rollout: PosRollout | null,
): boolean {
  if (isPersonalAccountPath(pathname)) return true;
  if (!rollout) return false;
  // Branches keep existing web workflows until desktop go-live.
  if (rollout.state === "not_live") return true;
  // Live or in a fallback, a counter-only role works in PharmaCeylon POS. The web till that a
  // fallback used to reopen for them is gone (P7 #53).
  return backOfficeAccess;
}
