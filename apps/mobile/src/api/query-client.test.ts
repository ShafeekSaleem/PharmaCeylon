import { ApiError } from "@pharmaceylon/shared";
import { createQueryClient, shouldRetry } from "./query-client";

describe("shouldRetry", () => {
  it("retries no connection, timeouts and server errors, up to twice", () => {
    expect(shouldRetry(0, new ApiError("offline", 0, null))).toBe(true);
    expect(shouldRetry(1, new ApiError("busy", 503, null))).toBe(true);
    expect(shouldRetry(0, new ApiError("slow", 408, null))).toBe(true);
    expect(shouldRetry(2, new ApiError("busy", 503, null))).toBe(false);
  });

  it("never retries a refusal", () => {
    for (const status of [400, 401, 403, 404, 409, 422]) {
      expect(shouldRetry(0, new ApiError("no", status, null))).toBe(false);
    }
  });
});

describe("createQueryClient", () => {
  it("never retries a decision", () => {
    const client = createQueryClient();
    expect(client.getDefaultOptions().mutations?.retry).toBe(false);
  });
});
