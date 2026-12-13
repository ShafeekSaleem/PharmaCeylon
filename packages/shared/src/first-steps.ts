/**
 * OB1 B5: what someone who isn't the owner sees the first time they sign in, a short list for
 * their role instead of the owner's Get started page. Steps are done from records (enrolled
 * counters, a confirmed opening stock, a current SLMC registration, a PIN prepared at a counter)
 * or, for "learn where things are" steps, once the person has opened them.
 */
export type FirstStepsRole = "manager" | "pharmacist" | "inventory_clerk" | "cashier";
export type FirstStepState = "done" | "now" | "todo";

export type FirstStep = {
  key: string;
  title: string;
  detail: string;
  state: FirstStepState;
  /** Where the step's button goes. Opening it counts as done for steps marked `seenCounts`. */
  action: { label: string; href: string } | null;
  seenCounts: boolean;
};

export type FirstStepsView = {
  role: FirstStepsRole;
  roleLabel: string;
  title: string;
  where: string;
  steps: FirstStep[];
  footnote: string;
  hidden: boolean;
  complete: boolean;
};

/** Stored on `TenantMembership.firstSteps`. */
export type FirstStepsRecord = { hiddenAt?: string; seen?: string[] };

export function parseFirstStepsRecord(value: unknown): FirstStepsRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const v = value as Record<string, unknown>;
  return {
    ...(typeof v.hiddenAt === "string" ? { hiddenAt: v.hiddenAt } : {}),
    seen: Array.isArray(v.seen) ? v.seen.filter((x): x is string => typeof x === "string") : [],
  };
}
