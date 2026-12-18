import {
  otherViewEntries,
  readPreferences,
  resolveFigures,
  writePreferences,
} from "./dashboard-preferences";

it("saves each view's figures, hidden signals and card order apart from the canvas", () => {
  const branches = writePreferences(
    {
      saved: true,
      figures: ["net-sales", "visits", "completed-sales", "average-sale"],
      hiddenSignals: ["counters"],
      cards: { wide: ["counters"], narrow: ["deliveries", "sales-trend"] },
    },
    "branches",
  );
  const entries = [
    { key: "branch.sales-trend", x: 8, y: 0 },
    ...writePreferences(
      { saved: true, figures: ["stock-value"], hiddenSignals: [], cards: null },
      "branch",
    ),
    ...branches,
  ];
  expect(readPreferences(entries, "branches")).toEqual({
    saved: true,
    figures: ["net-sales", "visits", "completed-sales", "average-sale"],
    hiddenSignals: ["counters"],
    cards: { wide: ["counters"], narrow: ["deliveries", "sales-trend"] },
  });
  expect(readPreferences(entries, "branch").figures).toEqual(["stock-value"]);
  expect(otherViewEntries(entries, "branches").map(({ key }) => key)).toEqual([
    "view:branch",
    "figure:branch:stock-value",
  ]);
});

it("reads an unsaved view as defaults, and a saved view with every card hidden as empty", () => {
  expect(readPreferences([], "branches")).toEqual({
    saved: false,
    figures: null,
    hiddenSignals: [],
    cards: null,
  });
  expect(
    readPreferences([{ key: "view:branches", x: 0, y: 0 }], "branches").cards,
  ).toEqual({ wide: [], narrow: [] });
});

it("keeps four known, different figures, topped up from the defaults", () => {
  const defaults = ["a", "b", "c", "d"];
  expect(resolveFigures(null, defaults, ["a", "b", "c", "d", "e"])).toEqual(defaults);
  expect(resolveFigures(["e", "e", "gone", "a"], defaults, ["a", "b", "c", "d", "e"])).toEqual([
    "e",
    "a",
    "b",
    "c",
  ]);
});
