import { SWIPE_LIMIT, SWIPE_TRIGGER, swipeOffset, swipeResult } from "./swipe";

const both = { left: true, right: true };

describe("swipeOffset", () => {
  it("follows the finger up to the trigger", () => {
    expect(swipeOffset(40, both)).toBe(40);
    expect(swipeOffset(-40, both)).toBe(-40);
  });

  it("only moves towards a side that has an action", () => {
    expect(swipeOffset(60, { left: false, right: true })).toBe(0);
    expect(swipeOffset(-60, { left: true, right: false })).toBe(0);
  });

  it("gets stiffer past the trigger and stops at the limit", () => {
    const past = swipeOffset(SWIPE_TRIGGER + 50, both);
    expect(past).toBeGreaterThan(SWIPE_TRIGGER);
    expect(past).toBeLessThan(SWIPE_TRIGGER + 50);
    expect(swipeOffset(1000, both)).toBe(SWIPE_LIMIT);
    expect(swipeOffset(-1000, both)).toBe(-SWIPE_LIMIT);
  });
});

describe("swipeResult", () => {
  it("runs nothing short of the trigger", () => {
    expect(swipeResult(SWIPE_TRIGGER - 1, both)).toBeNull();
    expect(swipeResult(-(SWIPE_TRIGGER - 1), both)).toBeNull();
  });

  it("runs the side the row was pulled towards", () => {
    expect(swipeResult(SWIPE_TRIGGER, both)).toBe("left");
    expect(swipeResult(-SWIPE_TRIGGER, both)).toBe("right");
  });

  it("never runs a side with no action", () => {
    expect(swipeResult(SWIPE_LIMIT, { left: false, right: true })).toBeNull();
    expect(swipeResult(-SWIPE_LIMIT, { left: true, right: false })).toBeNull();
  });
});
