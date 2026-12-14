import type {
  ReadinessTaskKey,
  SetupReadiness,
} from "@pharmaceylon/shared";
import { apiJson } from "./auth-client";

export type { ReadinessTaskKey, SetupReadiness };

export const SETUP_JOURNEY_CHANGED_EVENT = "pharmaceylon-setup-journey-changed";

export function notifySetupJourneyChanged(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(SETUP_JOURNEY_CHANGED_EVENT));
  }
}

export const fetchSetupReadiness = () =>
  apiJson<SetupReadiness>("/setup/readiness");

export const confirmSetupTask = (
  task: "sales_settings" | "opening_inventory",
) =>
  apiJson<SetupReadiness>("/setup/readiness/confirm", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ task }),
  });

export const completeSetupJourney = () =>
  apiJson<{ completed: true; completedAt: string; nextPath: string }>(
    "/setup/readiness/complete",
    { method: "POST" },
  );

/** OB1 B1: a branch still in setup, for the branch picker on Get started. */
export type SetupBranchProgress = {
  branchId: string;
  name: string;
  completedCount: number;
  totalCount: number;
  readyForSales: boolean;
  isNew: boolean;
};

export const fetchSetupBranches = () =>
  apiJson<SetupBranchProgress[]>("/setup/readiness/branches");
