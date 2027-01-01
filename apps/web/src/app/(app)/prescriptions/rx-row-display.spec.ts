import { daysLate, runsOutLine, validityOf } from "./rx-row-display";

const today = new Date("2026-12-08T10:00:00Z");
const utc = (day: string) => `${day}T00:00:00.000Z`;

it("says how long a prescription stays valid", () => {
  expect(validityOf(null, today)).toMatchObject({ state: "open", date: null });
  expect(validityOf(utc("2027-03-07"), today)).toMatchObject({ state: "valid", date: "7 Mar 2027", detail: "89 days left" });
  expect(validityOf(utc("2026-12-22"), today)).toMatchObject({ state: "soon", detail: "Runs out in 14 days" });
  expect(validityOf(utc("2026-12-23"), today).state).toBe("valid");
  expect(validityOf(utc("2026-12-09"), today).detail).toBe("Runs out tomorrow");
  // Good until the end of its last day.
  expect(validityOf(utc("2026-12-08"), today)).toMatchObject({ state: "soon", detail: "Runs out today", daysLeft: 0 });
  expect(validityOf(utc("2026-12-07"), today)).toMatchObject({ state: "expired", detail: "Ended yesterday" });
});

it("counts a sale as late only from the day after the prescription ended", () => {
  const sold = (y: number, m: number, d: number) => new Date(y, m - 1, d, 9).toISOString();
  expect(daysLate(utc("2026-09-07"), sold(2026, 9, 7))).toBe(0);
  expect(daysLate(utc("2026-09-07"), sold(2026, 9, 8))).toBe(1);
  expect(daysLate(utc("2026-09-07"), sold(2026, 11, 26))).toBe(80);
  // Still 1 Jan for checkout, though already 2 Jan in Sri Lanka (02:00): it allows this sale.
  expect(daysLate(utc("2027-01-01"), "2027-01-01T20:30:00.000Z")).toBe(0);
  expect(daysLate(utc("2027-01-01"), "2027-01-02T00:00:00.000Z")).toBeGreaterThan(0);
  expect(daysLate(null, sold(2026, 11, 26))).toBe(0);
});

it("agrees with checkout in the hours after midnight in Sri Lanka", () => {
  const twoAm = new Date("2027-01-01T20:30:00.000Z"); // 02:00 on 2 Jan there
  expect(validityOf(utc("2027-01-01"), twoAm)).toMatchObject({ state: "soon", daysLeft: 0 });
  expect(runsOutLine({ count: 1, soonest: "2027-01-01" }, twoAm)).toBe("1 runs out today");
  const sixAm = new Date("2027-01-02T00:30:00.000Z");
  expect(validityOf(utc("2027-01-01"), sixAm).state).toBe("expired");
});

it("sums up what runs out soon for the header", () => {
  expect(runsOutLine({ count: 0, soonest: null }, today)).toBeNull();
  expect(runsOutLine({ count: 1, soonest: "2026-12-09" }, today)).toBe("1 runs out tomorrow");
  expect(runsOutLine({ count: 3, soonest: "2026-12-09" }, today)).toBe("3 run out within 14 days");
});
