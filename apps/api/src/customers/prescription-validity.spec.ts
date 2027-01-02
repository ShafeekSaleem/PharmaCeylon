import { addCalendarMonths, prescriptionEndByRule } from "@pharmaceylon/shared";
import {
  earliestIssueEnding,
  endedBefore,
  endsFrom,
  readValidityRule,
  validityOf,
} from "./prescription-validity";

const day = (key: string) => new Date(`${key}T00:00:00Z`);

describe("the pharmacy's end-date rule", () => {
  it.each([
    ["2026-10-05", 3, "2027-01-05"],
    ["2026-11-30", 3, "2027-02-28"],
    ["2027-11-30", 3, "2028-02-29"],
    ["2026-12-31", 2, "2027-02-28"],
  ])("ends one issued %s after %i months on %s", (issued, months, end) => {
    expect(addCalendarMonths(day(issued), months)).toEqual(day(end));
    // The counter shows the same day before it is saved.
    expect(prescriptionEndByRule(issued, months)).toBe(end);
  });

  it("finds the same prescriptions in the database as it works out one by one", () => {
    // Month ends are where the two could disagree, so walk a year of issue dates past every "today".
    for (const months of [1, 3, 6]) {
      for (let t = 0; t < 400; t++) {
        const today = new Date(day("2027-01-01").getTime() + t * 86_400_000);
        const cutoff = earliestIssueEnding(today, months);
        for (let back = -3; back <= 3; back++) {
          const issued = new Date(cutoff.getTime() + back * 86_400_000);
          expect(issued >= cutoff).toBe(addCalendarMonths(issued, months) >= today);
        }
      }
    }
  });

  const rule = { months: 3, today: day("2027-01-05") };

  it("keeps the doctor's own date, and otherwise works one out and says the rule did", () => {
    const issuedOn = day("2026-10-05");
    expect(validityOf({ issuedOn, validUntil: day("2026-11-01"), validUntilByRule: false }, rule)).toEqual({
      validUntil: day("2026-11-01"),
      validUntilSource: "recorded",
      expired: true,
    });
    // Its last day is still good; the day after isn't.
    expect(validityOf({ issuedOn, validUntil: null, validUntilByRule: false }, rule)).toEqual({
      validUntil: day("2027-01-05"),
      validUntilSource: "rule",
      expired: false,
    });
    expect(validityOf({ issuedOn: day("2026-10-04"), validUntil: null, validUntilByRule: false }, rule).expired).toBe(true);
    // Set when it was recorded: a later change of the rule doesn't move it.
    expect(
      validityOf({ issuedOn, validUntil: day("2027-01-05"), validUntilByRule: true }, { ...rule, months: 1 }),
    ).toMatchObject({ validUntil: day("2027-01-05"), validUntilSource: "rule" });
  });

  it("never ends one with no date when the rule is off", () => {
    const off = { ...rule, months: 0 };
    expect(validityOf({ issuedOn: day("2020-01-01"), validUntil: null, validUntilByRule: false }, off)).toEqual({
      validUntil: null,
      validUntilSource: null,
      expired: false,
    });
    expect(endsFrom(off).OR).toContainEqual({ validUntil: null });
    expect(endedBefore(off)).toEqual({ validUntil: { lt: rule.today } });
  });

  it("is three months for a pharmacy that never chose, on the pharmacy's own day", async () => {
    const db = { tenant: { findUnique: jest.fn().mockResolvedValue({ timezone: "Asia/Colombo", settings: null }) } };
    // 20:00 UTC on 31 December is already 1 January in Colombo.
    await expect(readValidityRule(db as never, "t1", new Date("2026-12-31T20:00:00Z"))).resolves.toEqual({
      months: 3,
      today: day("2027-01-01"),
    });
  });
});
