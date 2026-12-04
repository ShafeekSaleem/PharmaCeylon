"use client";

import { useCallback } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/** Cross-branch overview is URL-driven only (`?work=branches`). */
export function useDailyWorkOverview() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const overview = searchParams.get("work") === "branches";

  const setOverviewMode = useCallback(
    (next: boolean) => {
      const params = new URLSearchParams(searchParams.toString());
      if (next) params.set("work", "branches");
      else params.delete("work");
      const q = params.toString();
      router.replace(`${pathname}${q ? `?${q}` : ""}`, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  return { overview, setOverviewMode };
}