import { queryOptions } from "@tanstack/react-query";
import type { CreateStockRequestInput, StockRequestView } from "@pharmaceylon/shared";
import type { ApiClient } from "./client";

/**
 * "Ask another branch to send" (Dec 15 mockups, option 4), the phone side of the web's Request
 * transfer. A request only asks: nothing moves or is reserved until the other branch sends a
 * normal transfer, which goes through its own approval and counter dispatch.
 */
export const stockRequestKeys = {
  /** Open requests the branch has made (stock would come in). */
  open: (branchId: string) => ["stock-requests", "in", branchId] as const,
  /** Phase 3b: open requests other branches have made of this branch (stock would go out). */
  asked: (branchId: string) => ["stock-requests", "out", branchId] as const,
};

/** `GET /stock-requests?direction=in`: the branch's own open requests, so it doesn't ask twice. */
export function openStockRequestsQuery(client: ApiClient, branchId: string) {
  return queryOptions<StockRequestView[]>({
    queryKey: stockRequestKeys.open(branchId),
    queryFn: ({ signal }) =>
      client.get<StockRequestView[]>("/stock-requests", {
        branchId,
        query: { direction: "in" },
        signal,
      }),
    staleTime: 30_000,
  });
}

/**
 * `POST /stock-requests` from the branch that is short (`x-branch-id`). Sent once: a failure is
 * shown, never retried by itself. The API refuses a second open request for the same product to
 * the same branch with a 409 and its own words.
 */
export function askBranchToSend(
  client: ApiClient,
  branchId: string,
  input: CreateStockRequestInput,
): Promise<StockRequestView> {
  return client.post<StockRequestView>(
    "/stock-requests",
    {
      fromBranchId: input.fromBranchId,
      productId: input.productId,
      qty: input.qty,
      neededBy: input.neededBy ?? null,
      note: input.note?.trim() || null,
    },
    { branchId },
  );
}

/** `GET /stock-requests?direction=out`: what other branches have asked this branch to send. */
export function askedOfBranchQuery(client: ApiClient, branchId: string) {
  return queryOptions<StockRequestView[]>({
    queryKey: stockRequestKeys.asked(branchId),
    queryFn: ({ signal }) =>
      client.get<StockRequestView[]>("/stock-requests", {
        branchId,
        query: { direction: "out" },
        signal,
      }),
    staleTime: 30_000,
  });
}

/**
 * Phase 3b: the branch asked says no (`POST /stock-requests/:id/decline`), with a reason the
 * asking branch reads. Sent once; a failure is shown, never retried by itself.
 */
export function declineStockRequest(
  client: ApiClient,
  branchId: string,
  requestId: string,
  reason: string,
): Promise<StockRequestView> {
  return client.post<StockRequestView>(
    `/stock-requests/${encodeURIComponent(requestId)}/decline`,
    { reason: reason.trim() },
    { branchId },
  );
}
