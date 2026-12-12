import { headerDate, initialsOf } from "./format";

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
