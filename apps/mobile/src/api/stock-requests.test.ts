import type { ApiClient } from "./client";
import { askBranchToSend, openStockRequestsQuery } from "./stock-requests";

describe("Asking another branch to send stock (Dec 16, option 4)", () => {
  it("reads the branch's own open requests", async () => {
    const get = jest.fn(async () => []);
    const client = { get } as unknown as ApiClient;
    const query = openStockRequestsQuery(client, "b1");
    await (query.queryFn as (context: { signal: AbortSignal }) => Promise<unknown>)({
      signal: new AbortController().signal,
    });
    expect(get).toHaveBeenCalledWith(
      "/stock-requests",
      expect.objectContaining({ branchId: "b1", query: { direction: "in" } }),
    );
  });

  it("asks from the branch that is short, with the note trimmed", async () => {
    const post = jest.fn(async () => ({ id: "r1" }));
    const client = { post } as unknown as ApiClient;
    await askBranchToSend(client, "short", {
      fromBranchId: "kandy",
      productId: "p1",
      qty: 20,
      note: "  For a waiting prescription ",
    });
    expect(post).toHaveBeenCalledWith(
      "/stock-requests",
      {
        fromBranchId: "kandy",
        productId: "p1",
        qty: 20,
        neededBy: null,
        note: "For a waiting prescription",
      },
      { branchId: "short" },
    );
  });

  it("sends no note when none was typed", async () => {
    const post = jest.fn(async () => ({ id: "r1" }));
    const client = { post } as unknown as ApiClient;
    await askBranchToSend(client, "short", {
      fromBranchId: "kandy",
      productId: "p1",
      qty: 1,
      note: "   ",
    });
    expect(post).toHaveBeenCalledWith("/stock-requests", expect.objectContaining({ note: null }), {
      branchId: "short",
    });
  });
});
