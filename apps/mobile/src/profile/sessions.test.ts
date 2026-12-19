import type { UserSession } from "@pharmaceylon/shared";
import { lastUsedText, otherSessionIds, sessionRows, signOutProblem } from "./sessions";

const NOW = Date.parse("2026-12-19T09:00:00Z");
const ME = "11111111-1111-4111-8111-111111111111";
const WEB = "22222222-2222-4222-8222-222222222222";
const TILL = "33333333-3333-4333-8333-333333333333";

function session(id: string, over: Partial<UserSession> = {}): UserSession {
  return {
    id,
    userAgent: null,
    ipAddress: null,
    createdAt: "2026-12-18T09:00:00Z",
    lastUsedAt: "2026-12-19T08:59:30Z",
    expiresAt: "2026-12-26T09:00:00Z",
    kind: "browser",
    counter: null,
    ...over,
  };
}

const list = [
  session(WEB, {
    userAgent: "Mozilla/5.0 (Windows NT 10.0) Chrome/120",
    ipAddress: "203.0.113.5",
    lastUsedAt: "2026-12-19T08:30:00Z",
  }),
  session(ME, { kind: "phone" }),
  session(TILL, {
    kind: "counter",
    counter: { label: "Counter 1", branchName: "Kandy", signedInAt: "2026-12-19T03:00:00Z" },
    lastUsedAt: null,
  }),
];

describe("session rows on the profile page (phone phase 2)", () => {
  it("puts this phone first as This phone, with no Sign out", () => {
    const rows = sessionRows(list, ME, NOW);
    expect(rows.map((row) => row.title)).toEqual(["This phone", "Chrome on Windows", "Counter 1 at Kandy"]);
    expect(rows[0]).toMatchObject({ current: true, canSignOut: false, icon: "smartphone" });
    expect(rows[0]!.detail).toBe("Active now · PharmaCeylon app");
    expect(rows[1]).toMatchObject({ canSignOut: true, icon: "monitor", detail: "Used 30 min ago · 203.0.113.5" });
    expect(rows[2]).toMatchObject({ canSignOut: true, icon: "shopping-cart" });
    expect(rows[2]!.detail).toBe("Used 24 h ago · PharmaCeylon POS");
  });

  it("never offers to sign out anything when it can't tell which is this phone", () => {
    for (const current of [null, "44444444-4444-4444-8444-444444444444"]) {
      const rows = sessionRows(list, current, NOW);
      expect(rows.some((row) => row.current || row.canSignOut)).toBe(false);
      expect(otherSessionIds(rows)).toEqual([]);
    }
  });

  it("signs out all the others, never this phone", () => {
    expect(otherSessionIds(sessionRows(list, ME, NOW))).toEqual([WEB, TILL]);
  });

  it("says when it was last used", () => {
    expect(lastUsedText(session(ME, { lastUsedAt: "2026-12-19T08:58:30Z" }), NOW)).toBe("Active now");
    expect(lastUsedText(session(ME, { lastUsedAt: "2026-12-19T06:00:00Z" }), NOW)).toBe("Used 3 h ago");
    expect(lastUsedText(session(ME, { lastUsedAt: null, createdAt: "bad" }), NOW)).toBe("Last use unknown");
  });

  it("names how many sign-outs failed", () => {
    expect(signOutProblem(0)).toBeNull();
    expect(signOutProblem(1)).toMatch(/^One session/);
    expect(signOutProblem(2)).toMatch(/^2 sessions/);
  });
});
