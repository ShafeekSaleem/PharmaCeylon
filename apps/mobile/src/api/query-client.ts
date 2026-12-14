import { focusManager, QueryClient } from "@tanstack/react-query";
import type { AppStateStatus } from "react-native";
import { ApiError } from "@pharmaceylon/shared";

const MAX_RETRIES = 2;

/**
 * Retry only what might work a second time: no connection, a timeout or a server error. A
 * refusal (4xx) is an answer, so it is shown at once rather than asked again.
 */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (failureCount >= MAX_RETRIES) return false;
  if (!(error instanceof ApiError)) return true;
  return error.status === 0 || error.status === 408 || error.status === 429 || error.status >= 500;
}

/**
 * Decisions (approve, reject) are never retried by the query layer: each carries one
 * idempotency key and the person retries it themselves after seeing what happened.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: shouldRetry,
        staleTime: 30_000,
        // With `connectAppFocus`, coming back to the app reads again anything older than
        // `staleTime`, so the figures aren't a minute behind.
        refetchOnWindowFocus: true,
      },
      mutations: {
        retry: false,
      },
    },
  });
}

type AppStateSource = {
  currentState?: string | null;
  addEventListener(type: "change", listener: (state: AppStateStatus) => void): { remove(): void };
};

/**
 * Tells the query layer whether the app is on screen (Dec 14 review). A phone has no browser tab
 * to watch, so without this the minute refreshes kept running in the background, and coming back
 * didn't read anything again until the next minute.
 */
export function connectAppFocus(appState: AppStateSource): () => void {
  const now = appState.currentState;
  focusManager.setFocused(now ? now === "active" : undefined);
  const subscription = appState.addEventListener("change", (state) =>
    focusManager.setFocused(state === "active"),
  );
  return () => {
    subscription.remove();
    focusManager.setFocused(undefined);
  };
}
