import { ApiError, parseApiError, parseApiErrorBody } from "@pharmaceylon/shared";
import { shellWords } from "../i18n/shell.words";
import { t } from "../i18n/words";

/**
 * The app's one way to call the API (M2 #398 Phase 0).
 *
 * The phone is a bearer client: it sends `Authorization: Bearer <access token>`, so the API's
 * CSRF check (cookie sessions only) doesn't apply. Branch scope rides in `x-branch-id`, exactly
 * like the web; leaving it off asks for "All branches". Failures throw the shared `ApiError`,
 * whose message is already the words to show (counter-boundary refusals included).
 */

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type QueryValue = string | number | boolean | null | undefined;

export type RequestOptions = {
  method?: HttpMethod;
  /** Sent as JSON. */
  body?: unknown;
  query?: Record<string, QueryValue | readonly QueryValue[]>;
  /** A branch for this call only; `null` sends no branch ("All branches"). */
  branchId?: string | null;
  /** Keep the same key for every retry of one decision (see `newIdempotencyKey`). */
  idempotencyKey?: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** Overrides the client's `timeoutMs` for this call. */
  timeoutMs?: number;
};

export type ApiClientOptions = {
  baseUrl: string;
  /** The access token, held in memory only. */
  getAccessToken?: () => string | null | undefined;
  /** The branch the person picked; `null` or nothing means all their branches. */
  getBranchId?: () => string | null | undefined;
  /**
   * Called once when a call is refused with 401 (the access token expired or is missing). Resolve
   * `true` once a new access token is in place and the call is sent again, once; resolve `false`
   * to give up and throw the 401.
   */
  refreshAccessToken?: () => Promise<boolean>;
  /** Called on a 401 that refreshing didn't fix, before it is thrown. */
  onUnauthorized?: (error: ApiError) => void;
  /**
   * How long a call may take, answer included, before it gives up (phone app review, Phase 0).
   * Without one, a call on weak signal or to a waking server spun for ever. Default
   * `DEFAULT_TIMEOUT_MS`.
   */
  timeoutMs?: number;
  /**
   * Told after each call whether the API could be reached: `true` for any answer below 500,
   * `false` when the call never got one (no connection or timed out). Server errors say nothing.
   */
  onReachability?: (reachable: boolean) => void;
  fetch?: typeof fetch;
};

export type ApiClient = {
  request<T>(path: string, options?: RequestOptions): Promise<T>;
  get<T>(path: string, options?: Omit<RequestOptions, "method" | "body">): Promise<T>;
  post<T>(
    path: string,
    body?: unknown,
    options?: Omit<RequestOptions, "method" | "body">,
  ): Promise<T>;
  put<T>(
    path: string,
    body?: unknown,
    options?: Omit<RequestOptions, "method" | "body">,
  ): Promise<T>;
  patch<T>(
    path: string,
    body?: unknown,
    options?: Omit<RequestOptions, "method" | "body">,
  ): Promise<T>;
  delete<T>(path: string, options?: Omit<RequestOptions, "method" | "body">): Promise<T>;
};

/** `status` on an `ApiError` thrown when the request never reached the API. */
export const NETWORK_ERROR_STATUS = 0;

export const NETWORK_ERROR_MESSAGE =
  "Can't reach PharmaCeylon right now. Check your connection and try again.";

export function isNetworkError(error: unknown): boolean {
  return error instanceof ApiError && error.status === NETWORK_ERROR_STATUS;
}

/**
 * The no-connection message in the phone's language (Phase 4 item 1). The error itself keeps
 * the English `NETWORK_ERROR_MESSAGE`, like every other `ApiError` message.
 */
export function networkErrorText(): string {
  return t(shellWords.networkError);
}

/** How long a call may take before it gives up. A sleeping free server takes longer to wake. */
export const DEFAULT_TIMEOUT_MS = 20_000;

/** `code` on the `ApiError` of a call that ran out of time (its status is still 0). */
export const TIMEOUT_CODE = "REQUEST_TIMEOUT";

export const TIMEOUT_MESSAGE =
  "PharmaCeylon is taking too long to answer. Check your connection and try again.";

/**
 * True when the call gave up waiting. Unlike no connection, the server may have received it, so
 * a decision that timed out has to be read again before it is tried again.
 */
export function isTimeoutError(error: unknown): boolean {
  return isNetworkError(error) && (error as ApiError).code === TIMEOUT_CODE;
}

function fallbackMessage(status: number): string {
  if (status === 401) return "Your session has ended. Sign in again.";
  if (status === 403) return "You don't have access to this.";
  if (status === 404) return "This couldn't be found. It may have been removed.";
  if (status >= 500) return "PharmaCeylon couldn't finish this. Try again in a moment.";
  return "Something went wrong. Try again.";
}

export function buildUrl(baseUrl: string, path: string, query?: RequestOptions["query"]): string {
  const root = baseUrl.replace(/\/+$/, "");
  const suffix = path.startsWith("/") ? path : `/${path}`;
  const params: string[] = [];
  for (const [key, raw] of Object.entries(query ?? {})) {
    const values = Array.isArray(raw) ? raw : [raw];
    for (const value of values) {
      if (value === null || value === undefined) continue;
      params.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
    }
  }
  return `${root}${suffix}${params.length > 0 ? `?${params.join("&")}` : ""}`;
}

async function readBody(response: Response): Promise<unknown> {
  if (response.status === 204 || response.status === 205) return undefined;
  const text = await response.text();
  if (text.length === 0) return undefined;
  const type = response.headers.get("content-type") ?? "";
  return type.includes("json") ? JSON.parse(text) : text;
}

export function createApiClient(options: ApiClientOptions): ApiClient {
  const doFetch = options.fetch ?? ((input, init) => fetch(input, init));
  const report = (reachable: boolean) => {
    try {
      options.onReachability?.(reachable);
    } catch {
      // A listener's failure never changes the call's outcome.
    }
  };

  async function request<T>(path: string, init: RequestOptions = {}): Promise<T> {
    try {
      return await send<T>(path, init);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 401) throw error;
      if (options.refreshAccessToken && (await options.refreshAccessToken())) {
        try {
          return await send<T>(path, init);
        } catch (retryError) {
          if (retryError instanceof ApiError && retryError.status === 401) {
            options.onUnauthorized?.(retryError);
          }
          throw retryError;
        }
      }
      options.onUnauthorized?.(error);
      throw error;
    }
  }

  async function send<T>(path: string, init: RequestOptions): Promise<T> {
    const method = init.method ?? "GET";
    const headers: Record<string, string> = {
      Accept: "application/json",
      ...init.headers,
    };

    const token = options.getAccessToken?.();
    if (token) headers.Authorization = `Bearer ${token}`;

    const branchId = init.branchId === undefined ? options.getBranchId?.() : init.branchId;
    if (branchId) headers["x-branch-id"] = branchId;

    if (init.idempotencyKey) headers["Idempotency-Key"] = init.idempotencyKey;

    let body: string | undefined;
    if (init.body !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(init.body);
    }

    // One controller per call: the caller's signal (a screen closing) and the time limit both
    // stop it. The limit covers reading the answer too, which can stall on weak signal.
    const controller = new AbortController();
    const timeoutMs = init.timeoutMs ?? options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    let timedOut = false;
    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            controller.abort();
          }, timeoutMs)
        : null;
    const stopWithCaller = () => controller.abort();
    if (init.signal?.aborted) controller.abort();
    else init.signal?.addEventListener("abort", stopWithCaller);

    const unreachable = () => {
      report(false);
      return timedOut
        ? new ApiError(TIMEOUT_MESSAGE, NETWORK_ERROR_STATUS, { code: TIMEOUT_CODE })
        : new ApiError(NETWORK_ERROR_MESSAGE, NETWORK_ERROR_STATUS, null);
    };

    try {
      let response: Response;
      try {
        response = await doFetch(buildUrl(options.baseUrl, path, init.query), {
          method,
          headers,
          body,
          signal: controller.signal,
        });
      } catch (cause) {
        if (init.signal?.aborted && !timedOut) throw cause;
        throw unreachable();
      }

      if (response.status < 500) report(true);

      if (!response.ok) {
        const text = await response.text().catch(() => "");
        if (timedOut) throw unreachable();
        throw new ApiError(
          parseApiError(text, fallbackMessage(response.status)),
          response.status,
          parseApiErrorBody(text),
        );
      }

      try {
        return (await readBody(response)) as T;
      } catch (cause) {
        if (timedOut) throw unreachable();
        throw cause;
      }
    } finally {
      if (timer) clearTimeout(timer);
      init.signal?.removeEventListener("abort", stopWithCaller);
    }
  }

  return {
    request,
    get: (path, opts) => request(path, { ...opts, method: "GET" }),
    post: (path, body, opts) => request(path, { ...opts, method: "POST", body }),
    put: (path, body, opts) => request(path, { ...opts, method: "PUT", body }),
    patch: (path, body, opts) => request(path, { ...opts, method: "PATCH", body }),
    delete: (path, opts) => request(path, { ...opts, method: "DELETE" }),
  };
}
