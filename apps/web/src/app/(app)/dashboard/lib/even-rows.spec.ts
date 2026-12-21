import type { Layout } from "react-grid-layout";
import { evenRowHeights } from "./even-rows";

const card = (i: string, x: number, y: number, w: number, h: number): Layout => ({ i, x, y, w, h });

describe("evenRowHeights", () => {
  it("gives close neighbours the taller one's height", () => {
    // 12 rows is 298 px and 13 rows is 324 px: 92% of the taller card.
    const { layout, stretched } = evenRowHeights([card("a", 0, 0, 8, 13), card("b", 8, 0, 4, 12)]);
    expect(layout.find((item) => item.i === "b")!.h).toBe(13);
    expect([...stretched].sort()).toEqual(["a", "b"]);
  });

  it("lets a clearly shorter card keep its own height", () => {
    const { layout, stretched } = evenRowHeights([card("a", 0, 0, 8, 20), card("b", 8, 0, 4, 10)]);
    expect(layout.find((item) => item.i === "b")!.h).toBe(10);
    expect(stretched.size).toBe(0);
  });

  it("finds rows after compaction, not from saved positions", () => {
    // "c" and "d" are saved lower down but both move up under the first row.
    const { layout } = evenRowHeights([
      card("a", 0, 0, 8, 13),
      card("b", 8, 0, 4, 13),
      card("c", 0, 40, 8, 9),
      card("d", 8, 44, 4, 10),
    ]);
    expect(layout.find((item) => item.i === "c")!.h).toBe(10);
  });

  it("finds the next row again once the row above it is evened", () => {
    // "b" (12 rows) grows to "a"'s 13, which brings "d" level with "c"; before, "d" sat one row
    // higher and the two were never compared (Dec 21: 210 vs 244 px side by side).
    const { layout, stretched } = evenRowHeights(
      [card("a", 0, 0, 8, 13), card("b", 8, 0, 4, 12), card("c", 0, 13, 8, 9), card("d", 8, 12, 4, 10)],
      undefined,
      { a: 300, b: 280, c: 210, d: 244 },
    );
    expect(layout.find((item) => item.i === "c")!.h).toBe(10);
    expect([...stretched].sort()).toEqual(["a", "b", "c", "d"]);
  });

  it("leaves a card alone when it has no neighbour", () => {
    const only = [card("a", 0, 0, 12, 9)];
    expect(evenRowHeights(only).layout).toEqual(only);
  });

  it("compares measured heights when it has them, at 85%", () => {
    // Both take 13 rows, but the measured heights are 260 and 320 px: 81%, so no match.
    const rows = [card("a", 0, 0, 8, 13), card("b", 8, 0, 4, 12)];
    expect(evenRowHeights(rows, undefined, { a: 320, b: 260 }).stretched.size).toBe(0);
    expect(evenRowHeights(rows, undefined, { a: 320, b: 290 }).stretched.size).toBe(2);
  });

  it("stretches cards on the same row count whose content differs by a few px", () => {
    // Money today 272 px beside Stock health 277 px: same 11 rows, different frames.
    const rows = [card("a", 0, 0, 8, 11), card("b", 8, 0, 4, 11)];
    const { layout, stretched } = evenRowHeights(rows, undefined, { a: 272, b: 277 });
    expect(layout.map((item) => item.h)).toEqual([11, 11]);
    expect([...stretched].sort()).toEqual(["a", "b"]);
  });

  it("in a row of three, matches the two close cards and leaves the small one", () => {
    const { layout } = evenRowHeights(
      [card("a", 0, 0, 4, 13), card("b", 4, 0, 4, 12), card("c", 8, 0, 4, 6)],
      undefined,
      { a: 320, b: 300, c: 140 },
    );
    expect(layout.map((item) => item.h)).toEqual([13, 13, 6]);
  });
});
