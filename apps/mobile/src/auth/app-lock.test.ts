import { createBackgroundLock, LOCK_AFTER_BACKGROUND_MS } from "./app-lock";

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
