import type { TodayBranchSnapshot } from "../api/dashboard";
import { formatMoney } from "../ui/format";
import { targetLine, targetProgress, targetSpoken } from "./targets";

function snap(
  total: number | null,
  target?: TodayBranchSnapshot["target"],
): TodayBranchSnapshot {
  return {
    branchId: "b",
    sales: total === null ? null : { total, count: 1 },
    counters: null,
    stock: null,
    ...(target ? { target } : {}),
    failed: [],
    asOf: "x",
  };
}

describe("targetProgress (phone phase 2)", () => {
  it("shows nothing without a target, from an older API or an older kept copy", () => {
    expect(targetProgress([snap(500), undefined])).toEqual([]);
    expect(targetProgress([snap(500, { daily: null, monthly: null, month: null })])).toEqual([]);
    expect(targetProgress([snap(500, { daily: 0, monthly: 0, month: 0 })])).toEqual([]);
  });

  it("gives the day and month for one branch", () => {
    const bars = targetProgress([snap(6_200, { daily: 10_000, monthly: 310_000, month: 155_000 })]);
    expect(bars).toEqual([
      expect.objectContaining({ key: "day", label: "Today", percent: 62, fill: 62, reached: false, branches: null }),
      expect.objectContaining({ key: "month", label: "This month", percent: 50, sold: 155_000 }),
    ]);
  });

  it("caps the bar at full but keeps the real percent once the target is passed", () => {
    const [day] = targetProgress([snap(15_000, { daily: 10_000, monthly: null, month: null })]);
    expect(day).toMatchObject({ percent: 150, fill: 100, reached: true });
  });

  it("hides the month when its sales so far weren't read (an older performance-today)", () => {
    const bars = targetProgress([snap(5_000, { daily: 10_000, monthly: null, month: null })]);
    expect(bars.map((bar) => bar.key)).toEqual(["day"]);
  });

  it("adds up only branches with a target, with their own sales, and says how many count", () => {
    const bars = targetProgress([
      snap(4_000, { daily: 10_000, monthly: 310_000, month: 100_000 }),
      snap(9_000, { daily: null, monthly: null, month: null }),
      snap(6_000, { daily: 10_000, monthly: 310_000, month: 210_000 }),
      snap(null),
    ]);
    expect(bars[0]).toMatchObject({ sold: 10_000, target: 20_000, percent: 50, branches: "2 of 3 branches" });
    expect(bars[1]).toMatchObject({ sold: 310_000, target: 620_000, percent: 50 });
  });

  it("words the bar for the screen and for a screen reader", () => {
    const [day] = targetProgress([snap(15_000, { daily: 10_000, monthly: null, month: null })]);
    expect(targetLine(day!)).toBe(`150% of ${formatMoney(10_000)}`);
    expect(targetSpoken(day!)).toBe(
      `Today target: Target reached. ${formatMoney(15_000)} of ${formatMoney(10_000)}, 150%`,
    );
  });
});
