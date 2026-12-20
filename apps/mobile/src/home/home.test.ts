import { createHomeOpening, homeTargetOf } from "./opening";
import { createHomeScreen, decisionsWaiting, shortcutsFor } from "./widget";

describe("home screen links", () => {
  it("reads the shortcut and widget links, as a URL or a path", () => {
    expect(homeTargetOf("pharmaceylon://open/work")).toBe("work");
    expect(homeTargetOf("/open/stock-search")).toBe("stock-search");
    expect(homeTargetOf("open/work/")).toBe("work");
    expect(homeTargetOf("pharmaceylon://open/work?x=1")).toBe("work");
  });

  it("leaves every other link alone", () => {
    expect(homeTargetOf("/")).toBeNull();
    expect(homeTargetOf("/daily-work")).toBeNull();
    expect(homeTargetOf("pharmaceylon://open/decide")).toBeNull();
    expect(homeTargetOf("https://example.com/open/work")).toBeNull();
    expect(homeTargetOf("/stock/open/work")).toBeNull();
  });

  it("keeps one target until it is taken, and drops it at sign-out", () => {
    const opening = createHomeOpening();
    const heard = jest.fn();
    opening.subscribe(heard);
    opening.open("work");
    opening.open("stock-search");
    expect(opening.peek()).toBe("stock-search");
    expect(opening.take()).toBe("stock-search");
    expect(opening.take()).toBeNull();
    opening.open("work");
    opening.clear();
    expect(opening.peek()).toBeNull();
    expect(heard).toHaveBeenCalledTimes(5);
  });
});

describe("home screen widget", () => {
  it("counts the decisions the person can act on", () => {
    expect(
      decisionsWaiting([
        { approval: true, blocked: false },
        { approval: true, blocked: true },
        { approval: false, blocked: false },
        { approval: true, blocked: false },
      ] as never),
    ).toBe(2);
  });

  it("offers Stock search only with the Stock tab", () => {
    expect(shortcutsFor(["today", "work", "stock", "alerts"])).toEqual(["work", "stock-search"]);
    expect(shortcutsFor(["today", "work", "alerts"])).toEqual(["work"]);
  });

  it("writes only what changed, and clears both at sign-out", () => {
    const native = { setWidget: jest.fn(), setShortcuts: jest.fn() };
    const home = createHomeScreen(native);
    home.widget({ signedIn: true, decisions: 3, scope: "All branches", updatedAt: 1000 });
    home.widget({ signedIn: true, decisions: 3, scope: "All branches", updatedAt: 1000 });
    home.shortcuts(["work", "stock-search"]);
    home.shortcuts(["work", "stock-search"]);
    expect(native.setWidget).toHaveBeenCalledTimes(1);
    expect(native.setWidget).toHaveBeenCalledWith(true, 3, "All branches", 1000);
    expect(native.setShortcuts).toHaveBeenCalledWith(["work", "stock-search"]);
    home.signedOut();
    expect(native.setWidget).toHaveBeenLastCalledWith(false, 0, "", 0);
    expect(native.setShortcuts).toHaveBeenLastCalledWith([]);
  });

  it("does nothing without the native module, and never throws", () => {
    expect(() => createHomeScreen(null).signedOut()).not.toThrow();
    const broken = createHomeScreen({
      setWidget: () => {
        throw new Error("gone");
      },
      setShortcuts: () => {
        throw new Error("gone");
      },
    });
    expect(() => broken.signedOut()).not.toThrow();
  });
});
