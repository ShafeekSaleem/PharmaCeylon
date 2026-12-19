import { coverTitle, handOverSummary, rangeWords, stateWords, stepRange } from "./cover";

const view = {
  id: "c1",
  grantor: { id: "owner", name: "Shafeek" },
  cover: { id: "kumari", name: "Kumari" },
  startsOn: "2026-12-22",
  endsOn: "2026-12-28",
  branches: [{ id: "b1", name: "Kandy" }],
  reason: null,
  state: "upcoming" as const,
  endedEarlyAt: null,
};

describe("approval cover words", () => {
  it("reads the dates", () => {
    expect(rangeWords("2026-12-22", "2026-12-28")).toBe("Tue 22 Dec to Mon 28 Dec · 7 days");
  });

  it("says who covers whom", () => {
    expect(coverTitle(view, "owner")).toBe("Kumari covers your approvals");
    expect(coverTitle(view, "kumari")).toBe("You cover Shafeek's approvals");
    expect(stateWords(view)).toBe("Starts soon");
    expect(stateWords({ ...view, state: "ended", endedEarlyAt: "2026-12-23T00:00:00Z" })).toBe(
      "Ended early",
    );
  });

  it("keeps the days within what the API accepts", () => {
    const range = { startsOn: "2026-12-22", endsOn: "2026-12-28" };
    expect(stepRange(range, "start", -5, "2026-12-20")).toEqual({
      startsOn: "2026-12-20",
      endsOn: "2026-12-26",
    });
    expect(stepRange(range, "start", 1, "2026-12-20")).toEqual({
      startsOn: "2026-12-23",
      endsOn: "2026-12-29",
    });
    expect(stepRange(range, "end", -10, "2026-12-20")).toEqual({
      startsOn: "2026-12-22",
      endsOn: "2026-12-22",
    });
    expect(stepRange(range, "end", 60, "2026-12-20")).toEqual({
      startsOn: "2026-12-22",
      endsOn: "2027-01-21",
    });
  });

  it("says what handing over does", () => {
    expect(handOverSummary("Kumari", ["Kandy", "Matale"], "2026-12-22", "2026-12-28")).toBe(
      "Kumari can approve at Kandy, Matale from Tue 22 Dec to Mon 28 Dec, including requests they raised themselves.",
    );
  });
});
