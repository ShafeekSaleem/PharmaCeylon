"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { readDailyWorkSession, writeDailyWorkSession } from "../lib/daily-work-session";

export function useDailyWorkOverview() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const paramOn = searchParams.get("work") === "branches";
  const [overview, setOverview] = useState(
    () => paramOn || readDailyWorkSession().overview,
  );

  useEffect(() => {
    setOverview(paramOn || readDailyWorkSession().overview);
  }, [paramOn]);

  const setOverviewMode = useCallback(
    (next: boolean) => {
      setOverview(next);
      writeDailyWorkSession({ ...readDailyWorkSession(), overview: next });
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