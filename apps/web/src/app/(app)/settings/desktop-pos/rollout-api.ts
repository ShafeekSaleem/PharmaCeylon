import { apiJson } from "@/lib/auth-client";
import type { PosRollout } from "@/lib/branch-rollout";

export type GoLiveCheck = {
  key: "counter_enrolled" | "staff_prepared" | "test_receipt";
  label: string;
  status: "passed" | "missing" | "pending";
};

/** `GET /tenant/branches/:branchId/pos-rollout`: the owner's view of the switch (W1 #63). */
export type PosRolloutAdminView = PosRollout & {
  branchId: string;
  checklist: GoLiveCheck[];
  canGoLive: boolean;
  maxFallbackHours: number;
};

const base = (branchId: string) => `/tenant/branches/${encodeURIComponent(branchId)}/pos-rollout`;

export const rolloutApi = {
  get: (branchId: string) => apiJson<PosRolloutAdminView>(base(branchId)),
  goLive: (branchId: string) =>
    apiJson<PosRolloutAdminView>(`${base(branchId)}/live`, { method: "POST" }),
  goNotLive: (branchId: string) =>
    apiJson<PosRolloutAdminView>(`${base(branchId)}/live`, { method: "DELETE" }),
  /** Starts a fallback, or moves the end of the one already running. */
  startFallback: (branchId: string, endsAt: string, reason?: string) =>
    apiJson<PosRolloutAdminView>(`${base(branchId)}/fallback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(reason ? { endsAt, reason } : { endsAt }),
    }),
  endFallback: (branchId: string) =>
    apiJson<PosRolloutAdminView>(`${base(branchId)}/fallback`, { method: "DELETE" }),
};

/** `YYYY-MM-DDTHH:mm` in local time, as `DateTimeField` reads and writes it. */
export function toLocalInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

/** A fallback's default end: four hours from now, on the half hour the time picker offers. */
export function defaultFallbackEnd(now: Date = new Date()): string {
  const end = new Date(now.getTime() + 4 * 3_600_000);
  end.setMinutes(end.getMinutes() < 30 ? 30 : 60, 0, 0);
  return toLocalInput(end);
}

/** Why an end time can't be used, or `null` when it can. */
export function fallbackEndProblem(
  value: string,
  maxHours: number,
  now: Date = new Date(),
): string | null {
  const end = new Date(value);
  if (!value || Number.isNaN(end.getTime())) return "Choose when the fallback ends.";
  if (end.getTime() <= now.getTime()) return "The end has to be in the future.";
  if (end.getTime() - now.getTime() > maxHours * 3_600_000) {
    return `A fallback can last at most ${maxHours / 24} days. Start another one if it's still needed then.`;
  }
  return null;
}
