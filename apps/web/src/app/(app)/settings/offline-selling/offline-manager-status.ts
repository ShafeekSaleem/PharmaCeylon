import type { OfflineCounterCardView, OfflineManagerAction } from "@pharmaceylon/shared";

type Counter = NonNullable<OfflineCounterCardView["counter"]>;

export type ManagerCounterStatus = Readonly<{
  tone: "ok" | "pending" | "blocked";
  text: string;
}>;

const ACTION_TEXT: Record<OfflineManagerAction, string> = {
  acknowledge_business_hours: "after-hours selling",
  assist_shift_handover: "shift handover",
};

const list = (actions: ReadonlyArray<OfflineManagerAction>) =>
  actions.map((a) => ACTION_TEXT[a]).join(" and ");

const counterName = (counter: Counter) => counter.counterLabel ?? counter.computerLabel;

/**
 * W3 #65: a role permission names who *may* be an offline manager. Whether they can act as one
 * when the internet drops depends on P2 and P3: a PIN prepared on the branch's offline counter at
 * its current version, and an issued offline permission that carries their manager actions. This
 * joins the two so the settings page says where each manager actually stands.
 */
export function managerCounterStatus(
  userId: string,
  roleActions: ReadonlyArray<OfflineManagerAction>,
  card: OfflineCounterCardView,
): ManagerCounterStatus {
  const counter = card.counter;
  if (!counter)
    return {
      tone: "blocked",
      text: "No offline counter is chosen at this branch yet, so nobody can act offline.",
    };
  const name = counterName(counter);
  if (counter.disabled)
    return {
      tone: "blocked",
      text: `${name} was revoked or retired. Choose a new offline counter in Counters.`,
    };
  const staff = counter.staff.find((s) => s.staffUserId === userId);
  if (!staff)
    return {
      tone: "blocked",
      text: `Not prepared on ${name}. They sign in there once with their PIN while it is online.`,
    };
  switch (staff.state) {
    case "pin_changed":
      return {
        tone: "blocked",
        text: `Changed their PIN since preparing ${name}. They sign in there once online again.`,
      };
    case "no_pin":
      return { tone: "blocked", text: `Their PIN is off or locked, so ${name} won't accept it.` };
    case "not_allowed":
      return { tone: "blocked", text: `Their role here no longer lets them sell at ${name}.` };
    case "next_renewal":
      return {
        tone: "pending",
        text: `Prepared on ${name}. Joins its offline permission when it next renews online.`,
      };
    case "ready": {
      const granted = roleActions.filter((a) => staff.offlineManagerActions.includes(a));
      const missing = roleActions.filter((a) => !staff.offlineManagerActions.includes(a));
      if (granted.length === 0)
        return {
          tone: "pending",
          text: `Can sign in offline on ${name}, but its permission doesn't carry their manager role yet. It does at the next renewal.`,
        };
      if (missing.length > 0)
        return {
          tone: "pending",
          text: `Ready on ${name} for ${list(granted)}. ${capitalize(list(missing))} is added at the next renewal.`,
        };
      return { tone: "ok", text: `Ready on ${name} for ${list(granted)}.` };
    }
  }
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
