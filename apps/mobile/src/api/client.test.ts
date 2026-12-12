import { ApiError, COUNTER_BOUNDARY_MESSAGES } from "@pharmaceylon/shared";
import {
  buildUrl,
  createApiClient,
  isNetworkError,
  NETWORK_ERROR_MESSAGE,
  type ApiClientOptions,
} from "./client";
import { DEV_API_BASE_URL, resolveApiBaseUrl } from "./config";

type Call = { url: string; init: RequestInit };

function jsonResponse(status: number, body: unknown): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function setup(responses: (Response | Error)[], overrides: Partial<ApiClientOptions> = {}) {
  const calls: Call[] = [];
  const fetchMock = jest.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const next = responses.shift();
    if (!next) throw new Error("no response queued");
    if (next instanceof Error) throw next;
    return next;
  });
  const client = createApiClient({
    baseUrl: "https://api.example.lk/api/v1/",
    fetch: fetchMock as unknown as typeof fetch,
    ...overrides,
  });
  return { client, calls };
}

const headersOf = (call: Call | undefined) => (call?.init.headers ?? {}) as Record<string, string>;

describe("buildUrl", () => {
  it("joins the root and path and drops empty query values", () => {
    expect(
      buildUrl("https://a.lk/api/v1/", "dashboard/work", {
        page: 2,
        q: "",
        x: null,
        ids: ["a", "b"],
      }),
    ).toBe("https://a.lk/api/v1/dashboard/work?page=2&q=&ids=a&ids=b");
    expect(buildUrl("https://a.lk/api/v1", "/tenant/my-permissions")).toBe(
      "https://a.lk/api/v1/tenant/my-permissions",
    );
  });
});

describe("resolveApiBaseUrl", () => {
  it("uses the configured root without a trailing slash, else the emulator's host", () => {
    expect(resolveApiBaseUrl("https://pharmacy.lk/api/v1/")).toBe("https://pharmacy.lk/api/v1");
    expect(resolveApiBaseUrl("  ")).toBe(DEV_API_BASE_URL);
    expect(resolveApiBaseUrl(undefined)).toBe(DEV_API_BASE_URL);
  });
});

describe("createApiClient", () => {
  it("sends the bearer token and the picked branch, and parses JSON", async () => {
    const { client, calls } = setup([jsonResponse(200, { permissionKeys: ["refunds.approve"] })], {
      getAccessToken: () => "access-1",
      getBranchId: () => "branch-1",
    });
    await expect(client.get("/tenant/my-permissions")).resolves.toEqual({
      permissionKeys: ["refunds.approve"],
    });
    expect(calls[0]?.url).toBe("https://api.example.lk/api/v1/tenant/my-permissions");
    expect(calls[0]?.init.method).toBe("GET");
    expect(headersOf(calls[0])).toMatchObject({
      Authorization: "Bearer access-1",
      "x-branch-id": "branch-1",
    });
    expect(headersOf(calls[0])["X-CSRF-Token"]).toBeUndefined();
  });

  it("sends no branch for All branches, and a per-call branch over the session's", async () => {
    const { client, calls } = setup([jsonResponse(200, {}), jsonResponse(200, {})], {
      getBranchId: () => "branch-1",
    });
    await client.get("/dashboard/sales-metrics", { branchId: null });
    await client.get("/dashboard/sales-metrics", { branchId: "branch-2" });
    expect(headersOf(calls[0])["x-branch-id"]).toBeUndefined();
    expect(headersOf(calls[1])["x-branch-id"]).toBe("branch-2");
  });

  it("sends a JSON body and the idempotency key on a decision", async () => {
    const { client, calls } = setup([new Response(null, { status: 204 })]);
    await expect(
      client.post(
        "/refunds/r1/approve",
        { expectedVersion: 3 },
        { idempotencyKey: "refund-r1-key" },
      ),
    ).resolves.toBeUndefined();
    expect(calls[0]?.init.body).toBe(JSON.stringify({ expectedVersion: 3 }));
    expect(headersOf(calls[0])).toMatchObject({
      "Content-Type": "application/json",
      "Idempotency-Key": "refund-r1-key",
    });
  });

  it("throws the shared ApiError with the counter-boundary copy and the body", async () => {
    const { client } = setup([
      jsonResponse(403, {
        code: "TERMINAL_REQUIRED",
        message: "Terminal authorization failed",
      }),
    ]);
    const error = await client.post("/sales/checkout", {}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(403);
    expect((error as ApiError).code).toBe("TERMINAL_REQUIRED");
    expect((error as ApiError).message).toBe(COUNTER_BOUNDARY_MESSAGES.TERMINAL_REQUIRED);
  });

  it("reports a 401 to the session before throwing", async () => {
    const onUnauthorized = jest.fn();
    const { client } = setup([new Response("", { status: 401 })], {
      onUnauthorized,
    });
    await expect(client.get("/auth/me")).rejects.toMatchObject({
      status: 401,
      message: "Your session has ended. Sign in again.",
    });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it("refreshes once on a 401 and sends the call again with the new token", async () => {
    let token = "old";
    const refreshAccessToken = jest.fn(async () => {
      token = "new";
      return true;
    });
    const onUnauthorized = jest.fn();
    const { client, calls } = setup(
      [new Response("", { status: 401 }), jsonResponse(200, { ok: true })],
      { getAccessToken: () => token, refreshAccessToken, onUnauthorized },
    );
    await expect(client.get("/auth/me")).resolves.toEqual({ ok: true });
    expect(refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(headersOf(calls[0]).Authorization).toBe("Bearer old");
    expect(headersOf(calls[1]).Authorization).toBe("Bearer new");
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it("gives up after one refresh when the call is still refused", async () => {
    const refreshAccessToken = jest.fn(async () => true);
    const onUnauthorized = jest.fn();
    const { client, calls } = setup(
      [new Response("", { status: 401 }), new Response("", { status: 401 })],
      { getAccessToken: () => "t", refreshAccessToken, onUnauthorized },
    );
    await expect(client.get("/auth/me")).rejects.toMatchObject({ status: 401 });
    expect(calls).toHaveLength(2);
    expect(refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it("throws the 401 when the refresh fails, without sending the call again", async () => {
    const refreshAccessToken = jest.fn(async () => false);
    const onUnauthorized = jest.fn();
    const { client, calls } = setup([new Response("", { status: 401 })], {
      refreshAccessToken,
      onUnauthorized,
    });
    await expect(client.get("/auth/me")).rejects.toMatchObject({ status: 401 });
    expect(calls).toHaveLength(1);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it("does not refresh on a 403", async () => {
    const refreshAccessToken = jest.fn(async () => true);
    const { client } = setup([jsonResponse(403, { message: "No access to requested branch" })], {
      refreshAccessToken,
    });
    await expect(client.get("/tenant/my-permissions")).rejects.toMatchObject({ status: 403 });
    expect(refreshAccessToken).not.toHaveBeenCalled();
  });

  it("turns a failed connection into a network ApiError", async () => {
    const { client } = setup([new TypeError("Network request failed")]);
    const error = await client.get("/dashboard/sales-metrics").catch((e: unknown) => e);
    expect(isNetworkError(error)).toBe(true);
    expect((error as ApiError).message).toBe(NETWORK_ERROR_MESSAGE);
  });
});
