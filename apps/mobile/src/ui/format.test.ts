import { setCurrentLanguage } from "../i18n/words";
import {
  clockText,
  durationText,
  formatMoney,
  greeting,
  headerDate,
  initialsOf,
  plural,
  shortWhen,
  updatedText,
} from "./format";

describe("header text", () => {
  it("makes initials from a full name", () => {
    expect(initialsOf("Nimal Perera")).toBe("NP");
    expect(initialsOf("  shafeek  ")).toBe("S");
    expect(initialsOf("A B C")).toBe("AC");
    expect(initialsOf(undefined)).toBe("?");
  });

  it("writes the date like the mockups", () => {
    expect(headerDate(new Date(2026, 11, 12))).toBe("Saturday 12 December");
  });
});

describe("Phase 2 text (M2 #398)", () => {
  const now = new Date(2026, 11, 12, 14, 30).getTime();

  it("writes money as the web does", () => {
    expect(formatMoney(142300)).toBe("LKR 142,300.00");
    expect(formatMoney(7905.555)).toBe("LKR 7,905.56");
  });

  it("writes how long something lasted", () => {
    expect(durationText(20_000)).toBe("1 min");
    expect(durationText(35 * 60_000)).toBe("35 min");
    expect(durationText(10 * 3_600_000)).toBe("10 h");
    expect(durationText(3 * 86_400_000)).toBe("3 days");
  });

  it("says when a tab was last updated", () => {
    expect(updatedText(now - 20_000, now)).toBe("Updated just now");
    expect(updatedText(now - 2 * 60_000, now)).toBe("Updated 2 min ago");
    expect(updatedText(new Date(2026, 11, 12, 9, 5).getTime(), now)).toBe("Last updated 09:05");
    expect(updatedText(new Date(2026, 11, 11, 18, 0).getTime(), now)).toBe(
      "Last updated 11 Dec, 18:00",
    );
    expect(clockText(new Date(2026, 11, 12, 14, 0).getTime(), now)).toBe("14:00");
  });

  it("shows an alert's time today and its day before that", () => {
    expect(shortWhen(new Date(2026, 11, 12, 8, 15).getTime(), now)).toBe("08:15");
    expect(shortWhen(new Date(2026, 11, 10, 8, 15).getTime(), now)).toBe("10 Dec");
  });

  it("counts things", () => {
    expect(plural(1, "task")).toBe("1 task");
    expect(plural(3, "branch", "branches")).toBe("3 branches");
  });
});

describe("greeting", () => {
  it("greets by the time of day and the first name", () => {
    expect(greeting("Nimal Perera", new Date(2026, 11, 14, 9, 0))).toBe("Good morning, Nimal");
    expect(greeting("Nimal Perera", new Date(2026, 11, 14, 14, 30))).toBe("Good afternoon, Nimal");
    expect(greeting("Nimal", new Date(2026, 11, 14, 19, 0))).toBe("Good evening, Nimal");
    expect(greeting(null, new Date(2026, 11, 14, 9, 0))).toBe("Good morning");
  });
});

describe("in Sinhala and Tamil (phone plan Phase 4 item 1)", () => {
  afterEach(() => setCurrentLanguage("en"));

  it("writes the header, durations and the Updated line in the chosen language", () => {
    const now = new Date(2026, 11, 12, 14, 30).getTime();
    setCurrentLanguage("ta");
    expect(headerDate(new Date(2026, 11, 12))).toBe("சனி, 12 டிசம்பர்");
    expect(durationText(3 * 86_400_000)).toBe("3 நாட்கள்");
    setCurrentLanguage("si");
    expect(greeting("Nimal Perera", new Date(2026, 11, 14, 9, 0))).toBe("සුභ උදෑසනක්, Nimal");
    expect(updatedText(new Date(2026, 11, 11, 18, 0).getTime(), now)).toBe(
      "අවසන් වරට යාවත්කාලීන විය: 11 දෙසැ, 18:00",
    );
    expect(shortWhen(new Date(2026, 11, 10, 8, 15).getTime(), now)).toBe("10 දෙසැ");
  });
});
