/**
 * Phone phase 2: which server session this phone is signed in as, so the profile page can mark
 * it "This phone" and never offer to sign it out. The access token leaves the session out on
 * purpose (the API keeps it lean), but the refresh token the phone already holds carries it.
 * Only the payload is read, here on the phone: nothing is sent, checked or kept apart from the
 * token itself. Every refresh rotates the session, so read it again each time.
 */

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Base64url to text, for the ASCII JSON in a token's middle part; `null` if it isn't base64. */
function decodeBase64Url(part: string): string | null {
  const text = part.replace(/-/g, "+").replace(/_/g, "/");
  let bits = 0;
  let value = 0;
  let out = "";
  for (const char of text) {
    if (char === "=") break;
    const index = ALPHABET.indexOf(char);
    if (index < 0) return null;
    value = (value << 6) | index;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out += String.fromCharCode((value >> bits) & 0xff);
    }
  }
  return out;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The `sessionId` in a refresh token, or `null` for anything that isn't one. */
export function sessionIdOfRefreshToken(token: string): string | null {
  const parts = token.split(".");
  if (parts.length !== 3 || !parts[1]) return null;
  const json = decodeBase64Url(parts[1]);
  if (!json) return null;
  try {
    const payload = JSON.parse(json) as { type?: unknown; sessionId?: unknown };
    if (payload.type !== "refresh" || typeof payload.sessionId !== "string") return null;
    return UUID.test(payload.sessionId) ? payload.sessionId : null;
  } catch {
    return null;
  }
}
