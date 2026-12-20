import { createApiClient } from "../api/client";
import { setCurrentLanguage } from "../i18n/words";
import {
  barHeights,
  dayLabel,
  dayTitle,
  fetchBranchTrend,
  mergeTrends,
  type TrendPoint,
  trendFromPulse,
  weekChange,
  weekChangeShort,
  weekChangeText,
} from "./trend";

function client(answer: () => Response) {
  const calls: { url: URL; init: RequestInit }[] = [];
  const api = createApiClient({
    baseUrl: "https://api.example.lk/api/v1",
    fetch: (async (input: string, init: RequestInit) => {
      calls.push({ url: new URL(input), init });
      return answer();
    }) as unknown as typeof fetch,
  });
  return { api, calls };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const week = (values: number[], previous: (number | null)[] = values.map(() => 0)) =>
  values.map<TrendPoint>((value, index) => ({
    date: `2026-12-${String(8 + index).padStart(2, "0")}`,
    value,
    previous: previous[index] ?? null,
  }));

describe("fetchBranchTrend", () => {
  it("reads one branch's 7 days with the week before", async () => {
    const { api, calls } = client(() =>
      json({
        salesTrend: [
          { label: "Sun", date: "2026-12-13", value: 100 },
          { label: "Mon", date: "2026-12-14", value: 250.5 },
        ],
        previousSalesTrend: [
          { date: "2026-12-06", value: 80 },
          { date: "2026-12-07", value: 200 },
        ],
      }),
    );
    const points = await fetchBranchTrend(api, "b1");
    expect(points).toEqual([
      { date: "2026-12-13", value: 100, previous: 80 },
      { date: "2026-12-14", value: 250.5, previous: 200 },
    ]);
    const { url, init } = calls[0]!;
    expect(url.pathname).toBe("/api/v1/analytics/sales-pulse");
    expect(url.searchParams.get("days")).toBe("7");
    expect(url.searchParams.get("compare")).toBe("previous");
    expect(url.searchParams.get("branchId")).toBe("b1");
    expect((init.headers as Record<string, string>)["x-branch-id"]).toBe("b1");
  });

  it("leaves the chart out when this person may not see sales trends", async () => {
    const { api } = client(() => json({ message: "Forbidden" }, 403));
    await expect(fetchBranchTrend(api, "b1")).resolves.toBeNull();
  });

  it("passes other failures on so the screen can say so", async () => {
    const { api } = client(() => json({ message: "Boom" }, 500));
    await expect(fetchBranchTrend(api, "b1")).rejects.toBeTruthy();
  });
});

describe("trendFromPulse", () => {
  it("falls back to the older field and marks a missing week before", () => {
    expect(trendFromPulse({ salesTrend7d: [{ date: "2026-12-14", value: 5 }] })).toEqual([
      { date: "2026-12-14", value: 5, previous: null },
    ]);
  });
});

describe("mergeTrends", () => {
  it("adds branches up by day, oldest first", () => {
    const merged = mergeTrends([week([1, 2, 3], [1, 1, 1]), null, week([10, 20, 30], [5, 5, 5])]);
    expect(merged?.map((point) => point.value)).toEqual([11, 22, 33]);
    expect(merged?.map((point) => point.previous)).toEqual([6, 6, 6]);
  });

  it("stays hidden when no branch could be read", () => {
    expect(mergeTrends([null, undefined])).toBeNull();
  });

  it("drops the week before when any branch lacks it", () => {
    expect(mergeTrends([week([1], [1]), week([1], [null])])?.[0]?.previous).toBeNull();
  });
});

describe("weekChange", () => {
  it("compares the 7 days with the 7 before", () => {
    expect(weekChange(week([108, 108], [100, 100]))).toBe(8);
    expect(weekChangeText(8)).toBe("Up 8% on the week before");
    expect(weekChangeText(-3)).toBe("Down 3% on the week before");
    expect(weekChangeText(0)).toBe("Same as the week before");
  });

  it("keeps the chip's words short enough for a small phone", () => {
    expect(weekChangeShort(-12)).toEqual({ text: "12% vs last week", direction: "down" });
    expect(weekChangeShort(8)).toEqual({ text: "8% vs last week", direction: "up" });
    expect(weekChangeShort(0)).toEqual({ text: "Same as last week", direction: "same" });
  });

  it("says nothing when the week before had no sales", () => {
    expect(weekChange(week([5, 5], [0, 0]))).toBeNull();
    expect(weekChange(week([5], [null]))).toBeNull();
  });
});

describe("barHeights", () => {
  it("scales to the best day and keeps small days visible", () => {
    expect(barHeights(week([200, 100, 1, 0, -50]))).toEqual([100, 50, 4, 0, 0]);
    expect(barHeights(week([0, 0]))).toEqual([0, 0]);
  });
});

describe("day words", () => {
  it("names the weekday, and today as Today", () => {
    expect(dayLabel("2026-12-10", false)).toBe("Thu");
    expect(dayLabel("2026-12-14", true)).toBe("Today");
    expect(dayTitle("2026-12-10")).toBe("Thu 10 Dec");
  });

  it("names the days and the week's change in the chosen language (Phase 4 item 1)", () => {
    setCurrentLanguage("ta");
    try {
      expect(dayLabel("2026-12-14", true)).toBe("இன்று");
      expect(dayTitle("2026-12-10")).toBe("வியா. 10 டிச.");
      expect(weekChangeShort(-12)).toEqual({ text: "கடந்த வாரத்தை விட 12%", direction: "down" });
    } finally {
      setCurrentLanguage("en");
    }
  });
});
