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

export function salesRecoveryHrefPatched(
  searchParams: URLSearchParams,
  patch: Record<string, string | null>,
): string {
  const next = new URLSearchParams(searchParams.toString());
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) next.delete(key);
    else next.set(key, value);
  }
  const query = next.toString();
  return query ? `/sales?${query}` : "/sales";
}

export function useSalesRecoveryDeepLink(idKeys: readonly string[] = []) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const read = useCallback(
    (param: string) => searchParams.get(param),
    [searchParams],
  );

  const clearIds = useCallback(() => {
    router.replace(salesRecoveryHrefWithoutIds(searchParams, idKeys));
  }, [idKeys, router, searchParams]);

  const replaceQuery = useCallback(
    (patch: Record<string, string | null>) => {
      router.replace(salesRecoveryHrefPatched(searchParams, patch));
    },
    [router, searchParams],
  );

  return { read, clearIds, replaceQuery, searchParams };
}