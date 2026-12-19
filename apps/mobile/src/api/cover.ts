import { queryOptions } from "@tanstack/react-query";
import type {
  ApprovalCoverList,
  ApprovalCoverView,
  CreateApprovalCover,
} from "@pharmaceylon/shared";
import type { ApiClient } from "./client";

/**
 * Phone plan Phase 3 item 6: approval cover (`/owner/approval-cover`). Asked with no branch: a
 * cover can span several branches. Giving and ending cover are never retried automatically.
 */
export function approvalCoverQuery(client: ApiClient) {
  return queryOptions<ApprovalCoverList>({
    queryKey: ["owner", "approval-cover"],
    queryFn: ({ signal }) =>
      client.get<ApprovalCoverList>("/owner/approval-cover", { branchId: null, signal }),
    staleTime: 30_000,
  });
}

export function giveCover(client: ApiClient, body: CreateApprovalCover): Promise<ApprovalCoverView> {
  return client.post<ApprovalCoverView>("/owner/approval-cover", body, { branchId: null });
}

export function endCover(client: ApiClient, id: string): Promise<ApprovalCoverView> {
  return client.post<ApprovalCoverView>(
    `/owner/approval-cover/${encodeURIComponent(id)}/end`,
    undefined,
    { branchId: null },
  );
}
