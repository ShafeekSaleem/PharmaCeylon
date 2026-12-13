import type { DeviceState, ReadinessReport } from "../../shared/ipc-contract";

/**
 * OB1 D1, "Test this counter": the checks a new counter runs between choosing the counter and
 * staff signing in. Only a counter enrolled on this computer after this release is asked, so
 * counters already selling never see it: enrolling marks it pending, finishing clears it.
 */
const PENDING = (enrollmentId: string) =>
  `pos.counterTest.pending.${enrollmentId}`;

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function markCounterTestPending(enrollmentId: string): void {
  storage()?.setItem(PENDING(enrollmentId), new Date().toISOString());
}

export function counterTestPending(enrollmentId: string | undefined): boolean {
  return Boolean(enrollmentId && storage()?.getItem(PENDING(enrollmentId)));
}

export function finishCounterTest(enrollmentId: string): void {
  storage()?.removeItem(PENDING(enrollmentId));
}

export type CheckState = "ok" | "now" | "todo" | "skipped" | "problem";

export type CheckKey = "printer" | "drawer" | "scanner" | "offline";

/** What each check has come to on this screen. The printer's comes from the server too. */
export type CheckAnswers = {
  /** The test receipt came out and was confirmed (here, or before). */
  printed: boolean;
  /** Printed but not yet answered "did it come out?". */
  awaitingPrint: boolean;
  drawer: "opened" | "none" | "not_opened" | null;
  scanned: string | null;
  noScanner: boolean;
};

export const NO_ANSWERS: CheckAnswers = {
  printed: false,
  awaitingPrint: false,
  drawer: null,
  scanned: null,
  noScanner: false,
};

/** This counter's part in offline selling, in words, from what the server last said. */
export function offlineFact(
  state: DeviceState,
  readiness: ReadinessReport | null,
): { state: CheckState; detail: string } {
  const enrollment = state.enrollment;
  const nominated = enrollment?.offlineBackup;
  const backup = readiness?.offlineBackup ?? null;
  if (!nominated?.authorizedAt)
    return {
      state: "skipped",
      detail:
        "Not this branch's offline counter. The owner chooses one on the web, under Settings › Offline selling.",
    };
  if (!backup || !backup.usable)
    return {
      state: "problem",
      detail:
        backup?.failure ??
        "Chosen as the offline counter. Stay online a few minutes so it can save the stock and staff it needs.",
    };
  return {
    state: "ok",
    detail: `This branch's offline counter. ${backup.authorizedStaff} ${
      backup.authorizedStaff === 1 ? "person" : "people"
    } can sign in here if the internet goes down.`,
  };
}

/** Each check's state, in order, with the first open one as the one to do now. */
export function checkStates(
  answers: CheckAnswers,
  offline: CheckState,
): Record<CheckKey, CheckState> {
  const raw: Record<CheckKey, CheckState> = {
    printer: answers.printed ? "ok" : "todo",
    drawer:
      answers.drawer === "opened"
        ? "ok"
        : answers.drawer === "none"
          ? "skipped"
          : answers.drawer === "not_opened"
            ? "problem"
            : "todo",
    scanner: answers.scanned ? "ok" : answers.noScanner ? "skipped" : "todo",
    offline,
  };
  const first = (Object.keys(raw) as CheckKey[]).find((k) => raw[k] === "todo");
  if (first) raw[first] = "now";
  return raw;
}

/** "3 of 4 checked": done or deliberately skipped. */
export function checkedCount(states: Record<CheckKey, CheckState>): number {
  return Object.values(states).filter((s) => s === "ok" || s === "skipped")
    .length;
}
