import { QueryClient } from "@tanstack/react-query";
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
        refetchOnWindowFocus: false,
      },
      mutations: {
        retry: false,
      },
    },
  });
}
