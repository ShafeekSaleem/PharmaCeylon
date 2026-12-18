import type { AuthStatus } from "./auth-store";
import { createBackgroundLock, LOCK_AFTER_BACKGROUND_MS, lockView, nextOpened } from "./app-lock";

describe("lock after time away (D2)", () => {
  function setup() {
    let time = 1_000;
    const onLock = jest.fn();
    const lock = createBackgroundLock({ onLock, now: () => time });
    return { lock, onLock, advance: (ms: number) => void (time += ms) };
  }

  it("locks when the app was in the background for a minute or more", () => {
    const { lock, onLock, advance } = setup();
    lock.handleAppState("background");
    advance(LOCK_AFTER_BACKGROUND_MS);
    lock.handleAppState("active");
    expect(onLock).toHaveBeenCalledTimes(1);
  });

  it("doesn't lock after a quick look at another app", () => {
    const { lock, onLock, advance } = setup();
    lock.handleAppState("background");
    advance(10_000);
    lock.handleAppState("active");
    expect(onLock).not.toHaveBeenCalled();
  });

  it("counts from the first time the app left, and ignores inactive", () => {
    const { lock, onLock, advance } = setup();
    lock.handleAppState("inactive");
    lock.handleAppState("background");
    advance(40_000);
    lock.handleAppState("background");
    advance(30_000);
    lock.handleAppState("active");
    expect(onLock).toHaveBeenCalledTimes(1);
    lock.handleAppState("active");
    expect(onLock).toHaveBeenCalledTimes(1);
  });
});

describe("lock time choice (phone app review, Phase 1)", () => {
  it("reads the chosen time when the app comes back, so a new choice holds at once", () => {
    let time = 0;
    let limit = 60_000;
    const onLock = jest.fn();
    const lock = createBackgroundLock({ onLock, now: () => time, lockAfterMs: () => limit });
    lock.handleAppState("background");
    time += 2 * 60_000;
    limit = 5 * 60_000;
    lock.handleAppState("active");
    expect(onLock).not.toHaveBeenCalled();
    lock.handleAppState("background");
    time += 5 * 60_000;
    lock.handleAppState("active");
    expect(onLock).toHaveBeenCalledTimes(1);
  });
});

describe("locking keeps work in progress (phone app review, Phase 0)", () => {
  /** Walks the statuses the app goes through and returns what shows at each step. */
  function walk(statuses: AuthStatus[]) {
    let opened = false;
    return statuses.map((status) => {
      opened = nextOpened(status, opened);
      return lockView(status, opened);
    });
  }

  it("covers the open tabs with the lock instead of closing them", () => {
    const [launch, open, relocked, reopened] = walk(["locked", "unlocked", "locked", "unlocked"]);
    expect(launch).toEqual({ signIn: false, unlockRoute: true, tabs: false, overlay: false });
    expect(open).toEqual({ signIn: false, unlockRoute: false, tabs: true, overlay: false });
    // The tabs stay mounted under the lock, so a half-written order or reason is still there.
    expect(relocked).toEqual({ signIn: false, unlockRoute: false, tabs: true, overlay: true });
    expect(reopened).toEqual(open);
  });

  it("forgets the open tabs at sign-out, so the next person starts on the unlock screen", () => {
    const steps = walk(["unlocked", "locked", "signedOut", "needsLockSetup", "locked"]);
    expect(steps[2]).toEqual({ signIn: true, unlockRoute: false, tabs: false, overlay: false });
    expect(steps[3]?.signIn).toBe(true);
    expect(steps[4]).toEqual({ signIn: false, unlockRoute: true, tabs: false, overlay: false });
  });

  it("shows nothing but the splash while loading", () => {
    expect(lockView("loading", false)).toEqual({
      signIn: false,
      unlockRoute: false,
      tabs: false,
      overlay: false,
    });
  });
});
