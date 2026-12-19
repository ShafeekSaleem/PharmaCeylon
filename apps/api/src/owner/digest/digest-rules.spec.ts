import { closeTimeOf, digestNoticeText, ownerDigestDue, shiftDateKey } from "./digest-rules";

// Asia/Colombo is UTC+05:30.
const colombo = (iso: string) => new Date(`${iso}+05:30`);

describe("ownerDigestDue", () => {
  it("sends the morning summary for yesterday from 07:30 until noon", () => {
    expect(ownerDigestDue("morning", "Asia/Colombo", null, colombo("2026-12-19T07:29:00"))).toBeNull();
    expect(ownerDigestDue("morning", "Asia/Colombo", null, colombo("2026-12-19T07:30:00"))).toBe(
      "2026-12-18",
    );
    expect(ownerDigestDue("morning", "Asia/Colombo", null, colombo("2026-12-19T11:59:00"))).toBe(
      "2026-12-18",
    );
    expect(ownerDigestDue("morning", "Asia/Colombo", null, colombo("2026-12-19T12:00:00"))).toBeNull();
  });

  it("sends the day-close summary for today from the picked time until midnight", () => {
    expect(ownerDigestDue("close", "Asia/Colombo", "21:00", colombo("2026-12-19T20:59:00"))).toBeNull();
    expect(ownerDigestDue("close", "Asia/Colombo", "21:00", colombo("2026-12-19T21:00:00"))).toBe(
      "2026-12-19",
    );
    expect(ownerDigestDue("close", "Asia/Colombo", "21:00", colombo("2026-12-19T23:59:00"))).toBe(
      "2026-12-19",
    );
    expect(ownerDigestDue("close", "Asia/Colombo", "21:00", colombo("2026-12-20T00:10:00"))).toBeNull();
  });

  it("falls back to 22:00 for a time that is not one of the choices", () => {
    expect(closeTimeOf("19:15")).toBe("22:00");
    expect(closeTimeOf("23:00")).toBe("23:00");
    expect(ownerDigestDue("close", "Asia/Colombo", "bad", colombo("2026-12-19T21:30:00"))).toBeNull();
  });

  it("works across a month end", () => {
    expect(shiftDateKey("2026-03-01", -1)).toBe("2026-02-28");
    expect(shiftDateKey("2026-12-19", -7)).toBe("2026-12-12");
  });

  it("names no figures in the notice", () => {
    for (const kind of ["morning", "close"] as const) {
      const text = digestNoticeText(kind);
      expect(`${text.title} ${text.message}`).not.toMatch(/\d/);
    }
  });
});
