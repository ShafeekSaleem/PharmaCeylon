import {
  productStockQuery,
  stockPageCount,
  stockPageQuery,
  stockCountsQuery,
  type StockListResponse,
  stockListParams,
} from "./stock";
import type { ApiClient } from "./client";

const page = (skip: number, count: number, total: number) =>
  ({
    items: Array.from({ length: count }, () => ({})),
    skip,
    take: 30,
    total,
  }) as StockListResponse;

describe("Stock reads (Dec 15, option 2)", () => {
  it("asks for each chip the way the web's Inventory page does", () => {
    expect(stockListParams("all", "", 0, 30)).toEqual({
      skip: 0,
      take: 30,
      sort: "name",
      dir: "asc",
    });
    expect(stockListParams("low", " amox ", 30, 30)).toMatchObject({
      status: "low",
      q: "amox",
      skip: 30,
    });
    expect(stockListParams("out", "", 0, 30)).toMatchObject({ status: "out" });
    expect(stockListParams("expiring", "", 0, 30)).toMatchObject({ batchFilter: "expiring" });
    expect(stockListParams("expiring", "", 0, 30)).not.toHaveProperty("status");
  });

  it("splits the list into pages of 30", () => {
    expect(stockPageCount(75)).toBe(3);
    expect(stockPageCount(60)).toBe(2);
    expect(stockPageCount(0)).toBe(1);
  });

  it("reads the page asked for, 30 rows at a time", async () => {
    const get = jest.fn(async () => page(60, 15, 75));
    const client = { get } as unknown as ApiClient;
    const query = stockPageQuery(client, "b1", "low", " para ", 2);
    expect(query.queryKey).toEqual(["stock", "list", "b1", "low", "para", 2]);
    await (query.queryFn as (context: { signal: AbortSignal }) => Promise<unknown>)({
      signal: new AbortController().signal,
    });
    expect(get).toHaveBeenCalledWith(
      "/inventory/stock-by-product",
      expect.objectContaining({
        branchId: "b1",
        query: expect.objectContaining({ skip: 60, take: 30, status: "low", q: "para" }),
      }),
    );
  });

  it("counts each chip in the branch it looks in", async () => {
    const totals: Record<string, number> = { all: 1284, low: 9, out: 3, expiring: 14 };
    const get = jest.fn(async (_path: string, options: { query: Record<string, unknown> }) => {
      const key =
        (options.query.status as string) ?? (options.query.batchFilter as string) ?? "all";
      return { items: [], skip: 0, take: 1, total: totals[key] };
    });
    const client = { get } as unknown as ApiClient;
    const query = stockCountsQuery(client, "b1");
    const counts = await (query.queryFn as (context: { signal: AbortSignal }) => Promise<unknown>)({
      signal: new AbortController().signal,
    });
    expect(counts).toEqual({ all: 1284, low: 9, out: 3, expiring: 14 });
    for (const call of get.mock.calls) {
      expect(call[0]).toBe("/inventory/stock-by-product");
      expect(call[1]).toMatchObject({ branchId: "b1", query: { take: 1 } });
    }
  });

  it("reads one product's stock in the branch it looks in", async () => {
    const get = jest.fn(async () => ({}));
    const client = { get } as unknown as ApiClient;
    const query = productStockQuery(client, "b1", "p 1");
    await (query.queryFn as (context: { signal: AbortSignal }) => Promise<unknown>)({
      signal: new AbortController().signal,
    });
    expect(get).toHaveBeenCalledWith(
      "/inventory/products/p%201/stock",
      expect.objectContaining({ branchId: "b1" }),
    );
  });
});
