import { resolveTheme, darkTheme, lightTheme } from "../theme";
import {
  ALERT_KINDS,
  kindChange,
  kindOn,
  lockAfterText,
  lockChoiceLabel,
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
