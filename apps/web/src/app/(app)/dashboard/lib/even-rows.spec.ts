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

  it("leaves a card alone when it has no neighbour", () => {
    const only = [card("a", 0, 0, 12, 9)];
    expect(evenRowHeights(only).layout).toEqual(only);
  });
});
