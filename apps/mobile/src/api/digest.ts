import { queryOptions } from "@tanstack/react-query";
import type { OwnerDigest, OwnerDigestKind } from "@pharmaceylon/shared";
import type { ApiClient } from "./client";

/**
 * Phone plan Phase 3 item 1: the morning (yesterday) or day-close (today) summary,
 * `GET /owner/digest`. Every branch where the person is the owner or a manager, so it is asked
 * with no branch. Not kept for offline: it is read when opened.
 */
export function ownerDigestQuery(client: ApiClient, kind: OwnerDigestKind, date?: string) {
  return queryOptions<OwnerDigest>({
    queryKey: ["owner", "digest", kind, date ?? "latest"],
    queryFn: ({ signal }) =>
      client.get<OwnerDigest>("/owner/digest", {
        branchId: null,
        signal,
        query: { kind, ...(date ? { date } : {}) },
      }),
    staleTime: 60_000,
  });
}
