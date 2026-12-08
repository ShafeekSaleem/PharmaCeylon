import type { OfflineCounterCardView } from "@pharmaceylon/shared";
import { backupCounterState } from "./backup-counter";

const now = new Date(2026, 11, 8, 10, 0).getTime();
function card(counter: Partial<NonNullable<OfflineCounterCardView["counter"]>> | null): OfflineCounterCardView {
  return {
    counter:
      counter === null
        ? null
        : ({
            registerId: "r1",
            counterLabel: "Counter 1",
            terminalId: "t1",
            computerLabel: "Front desk PC",
            enrollmentId: "e1",
            disabled: false,
            grant: null,
            snapshotGeneratedAt: null,
            maxSnapshotAgeAtOutageMs: 900_000,
            staff: [],
            health: null,
            ...counter,
          } as NonNullable<OfflineCounterCardView["counter"]>),
  };
}
const grant = (expiresAt: number) => ({ version: 1, issuedAt: now - 1000, expiresAt, externalCardAllowed: false });

it("says the backup counter is ready until its permission ends", () => {
  const state = backupCounterState(card({ grant: grant(new Date(2026, 11, 8, 22, 0).getTime()) }), true, now);
  expect(state).toEqual({ counter: "Counter 1 · Front desk PC", answer: "Yes, until 22:00 today", tone: "ok" });
});

it("explains each reason it could not sell offline now", () => {
  expect(backupCounterState(card(null), true, now).detail).toMatch(/No backup counter is chosen/);
  expect(backupCounterState(card({ disabled: true }), true, now).detail).toMatch(/revoked or retired/);
  expect(backupCounterState(card({ grant: grant(now + 1000) }), false, now).detail).toBe(
    "Offline selling is off for this branch.",
  );
  expect(backupCounterState(card({}), true, now).answer).toBe("Not yet");
  expect(backupCounterState(card({ grant: grant(new Date(2026, 11, 7, 22, 0).getTime()) }), true, now).detail).toBe(
    "Its offline permission ended 7 Dec 2026 22:00. It renews when the counter is next online.",
  );
});
