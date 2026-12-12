/**
 * The signed-in session's in-memory half (M2 #398, decision on token storage): the access token
 * and the picked branch live here and are gone when the app process ends. The refresh token is
 * the only thing kept on the phone, in secure storage (`secure-store.ts`).
 */
type Session = { accessToken: string | null; branchId: string | null };

let session: Session = { accessToken: null, branchId: null };

export function getAccessToken(): string | null {
  return session.accessToken;
}

export function setAccessToken(token: string | null): void {
  session = { ...session, accessToken: token };
}

export function getBranchId(): string | null {
  return session.branchId;
}

/** `null` means "All branches". */
export function setBranchId(branchId: string | null): void {
  session = { ...session, branchId };
}

export function clearSession(): void {
  session = { accessToken: null, branchId: null };
}
