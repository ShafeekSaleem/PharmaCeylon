import { pairHeights } from "./use-even-columns";

describe("pairHeights", () => {
  it("evens a level pair that is close, and the next pair starts level", () => {
    expect(pairHeights([320, 240], [300, 230], 12)).toEqual({ left: [320, 240], right: [320, 240] });
  });

  it("leaves a clearly shorter card at its own height", () => {
    expect(pairHeights([320], [150], 12)).toEqual({ left: [320], right: [150] });
  });

  it("pairs cards that start level even after an unmatched one", () => {
    // The right column's two short cards (150 + 12 + 158 = 320) end level with the left card.
    expect(pairHeights([320, 200], [150, 158, 190], 12)).toEqual({ left: [320, 200], right: [150, 158, 200] });
  });
});
