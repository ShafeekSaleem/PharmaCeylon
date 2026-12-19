/**
 * `GET /auth/me/sessions`: where a person is signed in. The web's Password & sign-in page and the
 * phone's profile page (phone phase 2) list the same rows and name them the same way.
 */
export type UserSession = {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string;
  /** W3 #65: a PIN sign-in at a counter, listed while that counter is still signed in.
   *  M2 #398: "phone" for a sign-in from the PharmaCeylon phone app. */
  kind?: "browser" | "counter" | "phone";
  counter?: { label: string; branchName: string; signedInAt: string } | null;
};

export function deviceLabel(userAgent: string | null): string {
  if (!userAgent) return "Unknown device";
  const browser = userAgent.includes("Edg/")
    ? "Edge"
    : userAgent.includes("Chrome/")
      ? "Chrome"
      : userAgent.includes("Firefox/")
        ? "Firefox"
        : userAgent.includes("Safari/")
          ? "Safari"
          : "Browser";
  const os = userAgent.includes("Windows")
    ? "Windows"
    : userAgent.includes("Android")
      ? "Android"
      : userAgent.includes("iPhone") || userAgent.includes("iPad")
        ? "iOS"
        : userAgent.includes("Mac OS")
          ? "macOS"
          : userAgent.includes("Linux")
            ? "Linux"
            : "an unknown system";
  return `${browser} on ${os}`;
}

/** "Chrome on Windows", "Counter 1 at Kandy — Branch 2" or "Phone". */
export function sessionLabel(session: UserSession): string {
  if (session.kind === "counter" && session.counter) {
    return `${session.counter.label} at ${session.counter.branchName}`;
  }
  if (session.kind === "phone") return "Phone";
  return deviceLabel(session.userAgent);
}
