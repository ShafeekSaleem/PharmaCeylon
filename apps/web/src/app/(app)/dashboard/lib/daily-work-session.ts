import type { WorkFilter } from "@pharmaceylon/shared";
import type { DailyWorkClientFilters } from "./daily-work-client-filters";

const KEY = "pharmaceylon-daily-work-session";

export type DailyWorkSession = {
  filter: WorkFilter;
  clientFilters: DailyWorkClientFilters;
  overview: boolean;
};

const DEFAULT: DailyWorkSession = {
  filter: "all",
  clientFilters: {
    modules: [],
    branchIds: [],
    stages: [],
    urgencies: [],
  },
  overview: false,
};

export function readDailyWorkSession(): DailyWorkSession {
  if (typeof window === "undefined") return DEFAULT;
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return DEFAULT;
    const parsed = JSON.parse(raw) as Partial<DailyWorkSession>;
    return {
      filter: parsed.filter ?? DEFAULT.filter,
      clientFilters: {
        modules: parsed.clientFilters?.modules ?? [],
        branchIds: parsed.clientFilters?.branchIds ?? [],
        stages: parsed.clientFilters?.stages ?? [],
        urgencies: parsed.clientFilters?.urgencies ?? [],
      },
      overview: parsed.overview ?? false,
    };
  } catch {
    return DEFAULT;
  }
}

export function writeDailyWorkSession(session: DailyWorkSession): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(KEY, JSON.stringify(session));
  } catch {}
}