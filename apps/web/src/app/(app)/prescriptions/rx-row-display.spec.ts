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
  const ended = (day: string) => ({ validUntil: utc(day) });
  expect(daysLate(ended("2026-09-07"), "2026-09-07T04:00:00.000Z")).toBe(0);
  expect(daysLate(ended("2026-09-07"), "2026-09-08T04:00:00.000Z")).toBe(1);
  expect(daysLate(ended("2026-09-07"), "2026-11-26T04:00:00.000Z")).toBe(80);
  // 23:59 and 00:01 in Sri Lanka, whatever this computer's time zone.
  expect(daysLate(ended("2027-01-01"), "2027-01-01T18:29:00.000Z")).toBe(0);
  expect(daysLate(ended("2027-01-01"), "2027-01-01T18:31:00.000Z")).toBe(1);
  expect(daysLate({ validUntil: null }, "2026-11-26T04:00:00.000Z")).toBe(0);
});

it("never calls a sale late by an end date only the pharmacy's rule worked out", () => {
  // It was sold before there was a rule; checkout refuses one past a rule it knows.
  expect(daysLate({ validUntil: utc("2026-09-07"), validUntilSource: "rule" }, "2026-11-26T04:00:00.000Z")).toBe(0);
});

it("turns over at midnight in Sri Lanka, as checkout does", () => {
  const beforeMidnight = new Date("2027-01-01T18:29:00.000Z");
  expect(validityOf(utc("2027-01-01"), beforeMidnight)).toMatchObject({ state: "soon", daysLeft: 0 });
  expect(runsOutLine({ count: 1, soonest: "2027-01-01" }, beforeMidnight)).toBe("1 runs out today");
  const afterMidnight = new Date("2027-01-01T18:31:00.000Z");
  expect(validityOf(utc("2027-01-01"), afterMidnight).state).toBe("expired");
});

it("sums up what runs out soon for the header", () => {
  expect(runsOutLine({ count: 0, soonest: null }, today)).toBeNull();
  expect(runsOutLine({ count: 1, soonest: "2026-12-09" }, today)).toBe("1 runs out tomorrow");
  expect(runsOutLine({ count: 3, soonest: "2026-12-09" }, today)).toBe("3 run out within 14 days");
});
