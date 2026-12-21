import { defaultBranchesLayout, layoutFromCards } from "./branches-layout";
import { readPreferences, writePreferences, EMPTY_PREFERENCES } from "./dashboard-preferences";

describe("All branches canvas", () => {
  it("starts with the cards the view showed before", () => {
    expect(defaultBranchesLayout("owner").map(({ key }) => key)).toEqual([
      "branches.performance",
      "branch.sales-trend",
      "branch.financial",
    ]);
    expect(defaultBranchesLayout("manager").map(({ key }) => key)).toContain("branches.expiring");
  });

  it("keeps a layout someone arranged in the old columns", () => {
    const layout = layoutFromCards(
      { wide: ["counters", "performance"], narrow: ["money", "deliveries", "gone"] },
      "manager",
    );
    expect(layout).toEqual([
      { key: "branches.counters", x: 0, y: 40 },
      { key: "branches.performance", x: 0, y: 64 },
      { key: "branches.expiring", x: 8, y: 0 },
      { key: "branch.deliveries", x: 8, y: 16 },
    ]);
  });

  it("saves the canvas as tiles, apart from the Current branch canvas", () => {
    const tiles = [{ key: "branches.stock", x: 8, y: 12 }];
    const entries = writePreferences({ ...EMPTY_PREFERENCES, saved: true, tiles }, "branches");
    expect(entries).toEqual(
      expect.arrayContaining([
        { key: "canvas:branches", x: 0, y: 0 },
        { key: "tile:branches:branches.stock", x: 8, y: 12 },
      ]),
    );
    expect(readPreferences(entries, "branches").tiles).toEqual(tiles);
    expect(readPreferences(entries, "branch").tiles).toBeUndefined();
  });
});
