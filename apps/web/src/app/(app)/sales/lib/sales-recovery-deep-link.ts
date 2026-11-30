"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";

/** Removes deep-link id params while keeping the active Sales tab (`view`, filters). */
export function salesRecoveryHrefWithoutIds(
  searchParams: URLSearchParams,
  keys: readonly string[],
): string {
  const next = new URLSearchParams(searchParams.toString());
  for (const key of keys) next.delete(key);
  const query = next.toString();
  return query ? `/sales?${query}` : "/sales";
}

export function useSalesRecoveryDeepLink(keys: readonly string[]) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const read = useCallback(
    (param: string) => searchParams.get(param),
    [searchParams],
  );

  const clearIds = useCallback(() => {
    router.replace(salesRecoveryHrefWithoutIds(searchParams, keys));
  }, [keys, router, searchParams]);

  return { read, clearIds, searchParams };
}