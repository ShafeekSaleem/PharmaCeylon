import { bulkSummary, dayGroup } from "./notification-list";
import { snoozeTimeProblem } from "@/components/notifications/snooze-menu";

it("groups by the computer's own day", () => {
  const now = new Date(2026, 11, 11, 16, 0);
  expect(dayGroup(new Date(2026, 11, 11, 0, 5).toISOString(), now)).toBe(
    "Today",
  );
  expect(dayGroup(new Date(2026, 11, 10, 23, 59).toISOString(), now)).toBe(
    "Yesterday",
  );
  expect(dayGroup(new Date(2026, 11, 9, 12, 0).toISOString(), now)).toBe(
    "Earlier",
  );
});

it("says what a bulk action did and why the rest were skipped", () => {
  expect(bulkSummary("Snoozed", { done: ["a"], failed: [] })).toBe(
    "Snoozed 1 notification.",
  );
  expect(
    bulkSummary("Snoozed", {
      done: ["a", "b"],
      failed: [
        { id: "c", reason: "cannot_snooze" },
        { id: "d", reason: "cannot_snooze" },
      ],
    }),
  ).toBe("Snoozed 2 notifications. 2 couldn’t be: cannot_snooze.");
});

it("only takes a snooze time between now and 3 days away", () => {
  const now = new Date(2026, 11, 11, 16, 0).getTime();
  const at = (hours: number) => {
    const d = new Date(now + hours * 3_600_000);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  expect(snoozeTimeProblem("", now)).toMatch("Choose");
  expect(snoozeTimeProblem(at(-1), now)).toMatch("later than now");
  expect(snoozeTimeProblem(at(73), now)).toMatch("up to 3 days");
  expect(snoozeTimeProblem(at(5), now)).toBeNull();
});
