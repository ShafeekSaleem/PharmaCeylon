import { resolveTheme, darkTheme, lightTheme } from "../theme";
import {
  ALERT_KINDS,
  branchPushChange,
  branchPushOn,
  clockLabel,
  kindChange,
  kindOn,
  lockAfterText,
  lockChoiceLabel,
  quietHoursChoice,
  THEME_OPTIONS,
} from "./settings";

describe("profile page (Dec 14)", () => {
  it("follows the phone until a theme is picked", () => {
    expect(resolveTheme("system", "dark")).toBe(darkTheme);
    expect(resolveTheme("system", "light")).toBe(lightTheme);
    expect(resolveTheme("system", null)).toBe(lightTheme);
    expect(resolveTheme("light", "dark")).toBe(lightTheme);
    expect(resolveTheme("dark", "light")).toBe(darkTheme);
    expect(THEME_OPTIONS.map((option) => option.label)).toEqual(["System", "Light", "Dark"]);
  });

  it("gives the dark theme every token the light one has", () => {
    for (const group of ["colors", "palette", "tones"] as const) {
      expect(Object.keys(darkTheme[group]).sort()).toEqual(Object.keys(lightTheme[group]).sort());
    }
  });

  it("reads a kind of alert as on unless a switch of it is off", () => {
    const stock = ALERT_KINDS.find((kind) => kind.id === "stock")!.switches;
    expect(kindOn(undefined, stock)).toBe(true);
    expect(kindOn({}, stock)).toBe(true);
    expect(kindOn({ inventoryEnabled: true, expiryEnabled: false }, stock)).toBe(false);
    expect(kindChange(stock, false)).toEqual({ inventoryEnabled: false, expiryEnabled: false });
  });

  it("covers each web switch once", () => {
    const all = ALERT_KINDS.flatMap((kind) => kind.switches);
    expect(new Set(all).size).toBe(all.length);
    expect(all.sort()).toEqual(
      [
        "expiryEnabled",
        "inventoryEnabled",
        "purchasingEnabled",
        "salesEnabled",
        "stocktakesEnabled",
        "transfersEnabled",
      ].sort(),
    );
  });

  it("says how long the app waits before it locks", () => {
    expect(lockAfterText(60_000)).toBe("1 minute");
    expect(lockAfterText(300_000)).toBe("5 minutes");
    expect(lockChoiceLabel(15)).toBe("15 min");
  });
});

describe("quiet hours and branch choice (phone app review, Phase 1)", () => {
  it("shows which quiet hours are saved, and other times as set on the web", () => {
    expect(quietHoursChoice(undefined)).toBe("off");
    expect(quietHoursChoice({ pushQuietFrom: "22:00", pushQuietTo: "07:00" })).toBe("22-7");
    expect(quietHoursChoice({ pushQuietFrom: "22:30", pushQuietTo: "06:00" })).toBe("custom");
    expect(quietHoursChoice({ pushQuietFrom: "22:00", pushQuietTo: null })).toBe("off");
    expect(clockLabel("22:00")).toBe("10 PM");
    expect(clockLabel("00:30")).toBe("12:30 AM");
    expect(clockLabel("12:00")).toBe("12 PM");
  });

  it("turns one branch off and saves every branch on again as null", () => {
    const all = ["b1", "b2", "b3"];
    expect(branchPushOn(undefined, "b2")).toBe(true);
    const off = branchPushChange(undefined, all, "b2", false);
    expect(off).toEqual({ pushBranchIds: ["b1", "b3"] });
    expect(branchPushOn(off, "b2")).toBe(false);
    expect(branchPushChange(off, all, "b2", true)).toEqual({ pushBranchIds: null });
  });
});
