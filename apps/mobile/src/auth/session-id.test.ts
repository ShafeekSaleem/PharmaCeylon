import { sessionIdOfRefreshToken } from "./session-id";

const ID = "0b9f3c1e-2a4d-4c5e-9f00-123456789abc";
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** Base64url without padding, for ASCII text (the test's own encoder). */
function base64url(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => text.charCodeAt(i + k));
    const n = (a! << 16) | ((b || 0) << 8) | (c || 0);
    const count = Math.min(3, text.length - i) + 1;
    for (let k = 0; k < count; k++) out += ALPHABET[(n >> (18 - 6 * k)) & 63];
  }
  return out;
}

function token(payload: unknown): string {
  const part = base64url(JSON.stringify(payload));
  return `eyJhbGciOiJIUzI1NiJ9.${part}.signature`;
}

describe("sessionIdOfRefreshToken (phone phase 2)", () => {
  it("reads the session id from the phone's own refresh token", () => {
    expect(
      sessionIdOfRefreshToken(
        token({ sub: "u", tenantId: "t", sessionId: ID, familyId: "f", type: "refresh" }),
      ),
    ).toBe(ID);
  });

  it("reads payloads of every length, padded or not", () => {
    for (const extra of ["", "a", "ab", "abc"]) {
      expect(sessionIdOfRefreshToken(token({ sessionId: ID, type: "refresh", extra }))).toBe(ID);
    }
  });

  it("gives nothing for an access token, a broken token or a strange id", () => {
    expect(sessionIdOfRefreshToken(token({ sub: "u", type: "access" }))).toBeNull();
    expect(sessionIdOfRefreshToken(token({ sessionId: "nope", type: "refresh" }))).toBeNull();
    expect(sessionIdOfRefreshToken("not-a-token")).toBeNull();
    expect(sessionIdOfRefreshToken("a.%%%.c")).toBeNull();
    expect(sessionIdOfRefreshToken(`a.${base64url("{oops")}.c`)).toBeNull();
  });
});
