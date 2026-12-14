import { ApiError } from "@pharmaceylon/shared";
import { focusManager } from "@tanstack/react-query";
import { connectAppFocus, createQueryClient, shouldRetry } from "./query-client";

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

describe("connectAppFocus (Dec 14 review)", () => {
  it("pauses refreshes in the background and reads again on return", () => {
    let listener: ((state: "active" | "background") => void) | undefined;
    const remove = jest.fn();
    const appState = {
      currentState: "active" as const,
      addEventListener: (_: "change", next: (state: "active" | "background") => void) => {
        listener = next;
        return { remove };
      },
    };
    const stop = connectAppFocus(appState);
    expect(focusManager.isFocused()).toBe(true);
    listener?.("background");
    expect(focusManager.isFocused()).toBe(false);
    listener?.("active");
    expect(focusManager.isFocused()).toBe(true);
    stop();
    expect(remove).toHaveBeenCalled();
  });

  it("reads again on return to the app", () => {
    expect(createQueryClient().getDefaultOptions().queries?.refetchOnWindowFocus).toBe(true);
  });
});
