import { ApiError } from "@pharmaceylon/shared";
import overviewFixture from "../../../../packages/shared/fixtures/daily-work-w11-escalate-snooze-overview.json";
import { createApiClient, NETWORK_ERROR_STATUS } from "./client";
import {
  assignWork,
  dailyWorkQuery,
  escalateWork,
  fetchBranchToday,
  isConflict,
  itemBranchId,
  workSourceKey,
} from "./dashboard";

type Route = (url: URL, init: RequestInit) => Response | Error;

function client(route: Route) {
  const calls: { url: URL; init: RequestInit }[] = [];
  const api = createApiClient({
    baseUrl: "https://api.example.lk/api/v1",
    fetch: (async (input: string, init: RequestInit) => {
      const url = new URL(input);
      calls.push({ url, init });
      const answer = route(url, init);
      if (answer instanceof Error) throw answer;
      return answer;
    }) as unknown as typeof fetch,
  });
  return { api, calls };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const salesMetrics = { today: { total: 1500, count: 3, units: 9 } };
const performance = { sales: 2400, completed: 5, previousSales: 0, previousCompleted: 0 };
const stock = { low: 2, out: 1, controlledLow: 0, controlledNearExpiry: 0, controlledAttention: 0 };

describe("fetchBranchToday (M2 #398 Phase 2)", () => {
  it("reads a picked branch's sales from sales-metrics, with the branch in x-branch-id", async () => {
    const { api, calls } = client((url) => {
      if (url.pathname.endsWith("/sales-metrics")) return json(200, salesMetrics);
      if (url.pathname.endsWith("/counters")) return json(200, []);
      return json(200, stock);
    });
    const snapshot = await fetchBranchToday(api, "b1", "branch");
    expect(snapshot.sales).toEqual({ total: 1500, count: 3 });
    expect(snapshot.stock).toEqual(stock);
    expect(snapshot.counters).toEqual([]);
    expect(snapshot.failed).toEqual([]);
    for (const call of calls) {
      expect((call.init.headers as Record<string, string>)["x-branch-id"]).toBe("b1");
    }
  });

  it("reads each branch's sales from performance-today in the overview, as the web does", async () => {
    const { api, calls } = client((url) => {
      if (url.pathname.endsWith("/performance-today")) return json(200, performance);
      if (url.pathname.endsWith("/counters")) return json(200, []);
      return json(200, stock);
    });
    const snapshot = await fetchBranchToday(api, "b2", "overview");
    expect(snapshot.sales).toEqual({ total: 2400, count: 5 });
    expect(calls.some((call) => call.url.pathname.endsWith("/sales-metrics"))).toBe(false);
  });

  it("leaves out what the person may not see, and notes what failed", async () => {
    const { api } = client((url) => {
      if (url.pathname.endsWith("/counters")) return json(403, { message: "No access" });
      if (url.pathname.endsWith("/stock-metrics")) return json(500, { message: "Boom" });
      return json(200, salesMetrics);
    });
    const snapshot = await fetchBranchToday(api, "b1", "branch");
    expect(snapshot.counters).toBeNull();
    expect(snapshot.stock).toBeNull();
    expect(snapshot.failed).toEqual(["stock"]);
  });

  it("fails as a whole with no connection, so the kept copy stays on screen", async () => {
    const { api } = client(() => new TypeError("Network request failed"));
    await expect(fetchBranchToday(api, "b1", "branch")).rejects.toMatchObject({
      status: NETWORK_ERROR_STATUS,
    });
  });
});

describe("Daily work reads and writes", () => {
  it("asks one branch for its list", async () => {
    const { api, calls } = client(() => json(200, { items: [] }));
    const query = dailyWorkQuery(api, { kind: "branch", branchId: "b1" }, "mine");
    expect(query.queryKey).toEqual(["daily-work", "b1", "mine"]);
    await query.queryFn!({ signal: new AbortController().signal } as never);
    const url = calls[0]!.url;
    expect(url.pathname).toBe("/api/v1/dashboard/work");
    expect(url.searchParams.get("filter")).toBe("mine");
    expect(url.searchParams.get("pageSize")).toBe("100");
    expect(url.searchParams.has("scope")).toBe(false);
    expect((calls[0]!.init.headers as Record<string, string>)["x-branch-id"]).toBe("b1");
  });

  it("asks for the overview with scope=branches through one of the person's branches", async () => {
    const { api, calls } = client(() => json(200, overviewFixture.overview));
    const source = { kind: "overview", via: "b2" } as const;
    const query = dailyWorkQuery(api, source, "all");
    expect(workSourceKey(source)).toBe("overview");
    const answer = await query.queryFn!({ signal: new AbortController().signal } as never);
    expect(calls[0]!.url.searchParams.get("scope")).toBe("branches");
    expect((calls[0]!.init.headers as Record<string, string>)["x-branch-id"]).toBe("b2");
    // Writes on an overview row go to the row's own branch.
    expect(itemBranchId(answer.items[0]!, source)).toBe("00000000-0000-4000-8000-0000000000c2");
  });

  it("sends a note and due time only with an assignee", async () => {
    const item = overviewFixture.escalatedItem;
    const { api, calls } = client(() => json(200, item));
    await assignWork(api, "b1", item, "u-9", {
      note: "  Call   the supplier first ",
      dueAt: "2026-12-17T11:30:00.000Z",
    });
    await assignWork(api, "b1", item, null, { note: "ignored", dueAt: "2026-12-17T11:30:00.000Z" });
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({
      assigneeId: "u-9",
      expectedVersion: 2,
      note: "Call the supplier first",
      dueAt: "2026-12-17T11:30:00.000Z",
    });
    expect(JSON.parse(calls[1]!.init.body as string)).toEqual({
      assigneeId: null,
      expectedVersion: 2,
    });
  });

  it("sends the version it saw when assigning and escalating", async () => {
    const item = overviewFixture.escalatedItem;
    const { api, calls } = client(() => json(200, item));
    await assignWork(api, "b1", item, "u-9");
    await escalateWork(api, "b1", item, "  Supplier waiting  ");
    expect(calls[0]!.init.method).toBe("PUT");
    expect(calls[0]!.url.pathname).toBe(
      `/api/v1/dashboard/work/${encodeURIComponent(item.id)}/assignment`,
    );
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({
      assigneeId: "u-9",
      expectedVersion: 2,
    });
    expect(calls[1]!.init.method).toBe("POST");
    expect(JSON.parse(calls[1]!.init.body as string)).toEqual({
      reason: "Supplier waiting",
      expectedVersion: 2,
    });
  });

  it("knows a change someone else made first", () => {
    expect(isConflict(new ApiError("Changed", 409, overviewFixture.escalateConflict))).toBe(true);
    expect(isConflict(new ApiError("No", 403, null))).toBe(false);
  });
});
