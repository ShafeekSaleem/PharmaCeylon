import type { TerminalCounterView } from "@pharmaceylon/shared";
import {
  compareVersions,
  lastHeardText,
  newestVersion,
  openShiftText,
  quietWarning,
} from "./counter-status";

const ZONE = "Asia/Colombo";
const now = new Date(Date.UTC(2026, 11, 2, 6, 0)); // 11:30 in Colombo
const ago = (minutes: number) => now.getTime() - minutes * 60_000;

const counter = (
  over: Partial<TerminalCounterView> = {},
  terminal: object = {},
): TerminalCounterView => ({
  registerId: "r1",
  tillId: "t1",
  label: "Front",
  isActive: true,
  hasHistory: true,
  hasOpenShift: false,
  openShift: null,
  terminal: {
    terminalId: "pc",
    label: "FRONT-PC",
    enrollmentId: "e1",
    enrolledAt: 0,
    lastSeenAt: null,
    appVersion: null,
    hasOpenSession: false,
    offlineGrantExpiresAt: null,
    revokedKey: null,
    ...terminal,
  },
  ...over,
});

describe("last heard from (W6 #68 Phase B)", () => {
  it("reads as recent, minutes, then the branch's clock", () => {
    expect(lastHeardText(ago(1), ZONE, now)).toBe("Just now");
    expect(lastHeardText(ago(12), ZONE, now)).toBe("12 min ago");
    expect(lastHeardText(ago(90), ZONE, now)).toBe("10:00");
  });

  it("never reads a slightly fast clock as the future", () => {
    expect(lastHeardText(now.getTime() + 5_000, ZONE, now)).toBe("Just now");
  });
});

describe("quiet counters", () => {
  const signedIn = (lastSeenAt: number, hasOpenShift = true) =>
    counter({ hasOpenShift }, { lastSeenAt, hasOpenSession: true });

  it("warns only when a shift is open, someone is signed in, and it's been silent ten minutes", () => {
    expect(quietWarning(signedIn(ago(9)), now)).toBeNull();
    expect(quietWarning(signedIn(ago(60), false), now)).toBeNull();
    expect(quietWarning(signedIn(ago(190)), now)).toBe(
      "Not heard from for 3 h 10 min, though a shift is open and someone is still signed in there. It may be offline or switched off.",
    );
  });

  it("expects silence when nobody is signed in, shift or not", () => {
    // A shift left open over lunch with everyone signed out: nothing carries a check-in.
    expect(
      quietWarning(
        counter(
          { hasOpenShift: true },
          { lastSeenAt: ago(190), hasOpenSession: false },
        ),
        now,
      ),
    ).toBeNull();
  });

  it("says nothing about a computer that has never checked in (an older app never will)", () => {
    expect(quietWarning(counter({ hasOpenShift: true }), now)).toBeNull();
  });
});

describe("app versions", () => {
  it("compares part by part, not as text", () => {
    expect(compareVersions("1.10.0", "1.9.3")).toBeGreaterThan(0);
    expect(compareVersions("1.4", "1.4.0")).toBe(0);
    expect(compareVersions("1.4.0-beta.2", "1.4.0")).toBe(0);
    expect(compareVersions("0.9.9", "1.0.0")).toBeLessThan(0);
  });

  it("takes the newest among counters in use only", () => {
    expect(
      newestVersion([
        counter({}, { appVersion: "1.4.2" }),
        counter({}, { appVersion: "1.10.0" }),
        counter({ isActive: false }, { appVersion: "2.0.0" }),
        counter({ terminal: null }),
      ]),
    ).toBe("1.10.0");
    expect(newestVersion([counter()])).toBeNull();
  });
});

describe("open shift line", () => {
  it("names the shift, the person and the start on the branch's clock", () => {
    const open = counter({
      hasOpenShift: true,
      openShift: {
        shiftId: "s",
        shiftNumber: "S-0412",
        openedAt: ago(150),
        staffUserId: "u",
        staffName: "Nimal Perera",
      },
    });
    expect(openShiftText(open, ZONE, now)).toBe(
      "S-0412 · Nimal Perera, since 09:00",
    );
  });

  it("leaves out a name it doesn't have, and falls back to yes/no from an older API", () => {
    const nameless = counter({
      hasOpenShift: true,
      openShift: {
        shiftId: "s",
        shiftNumber: "S-1",
        openedAt: ago(5),
        staffUserId: "u",
        staffName: null,
      },
    });
    expect(openShiftText(nameless, ZONE, now)).toBe("S-1, since 11:25");
    expect(openShiftText(counter({ hasOpenShift: true }), ZONE, now)).toBe(
      "A shift is open",
    );
    expect(openShiftText(counter(), ZONE, now)).toBeNull();
  });
});
