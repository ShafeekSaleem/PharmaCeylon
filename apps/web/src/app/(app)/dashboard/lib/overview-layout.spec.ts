import { defaults, normalise, pack } from "./overview-layout";

it.each([true, false])(
  "keeps both new widgets optional and two rows by default (current %s)",
  (current) => {
    const base = defaults(current);
    expect(pack(base)).toEqual([
      current ? ["priorities", "insights"] : ["performance", "priorities"],
      ["trend", "inventory"],
    ]);
    expect(base.footer).toBe(true);
  },
);
it("migrates hidden labels without automatically enabling new widgets", () => {
  expect(normalise(["Today’s priorities", "Counters"], true)).toEqual({
    order: ["insights", "trend", "inventory"],
    wide: [],
    footer: false,
  });
});
it("discards duplicate, unknown and wrong-scope entries before sizing", () => {
  const saved = normalise(
    {
      order: [
        "approvals",
        "approvals",
        "unknown",
        "performance",
        "trend",
        "connectivity",
        "inventory",
      ],
      wide: ["performance", "trend", "insights"],
    },
    true,
  );
  expect(saved.wide).toEqual(["trend"]);
  expect(pack(saved)).toEqual([
    ["approvals"],
    ["trend"],
    ["connectivity", "inventory"],
  ]);
});
it("respects an explicit empty layout and recovers from corrupt storage", () => {
  expect(normalise({ order: [], footer: false }, true)).toEqual({
    order: [],
    wide: [],
    footer: false,
  });
  expect(normalise({ order: "trend" }, false)).toEqual(defaults(false));
});
