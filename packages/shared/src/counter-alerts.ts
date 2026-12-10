/** W7 settings for counter alerts: which alert types are sent, and to which roles. W9 #71
 * generates and delivers the alerts; this is only who gets them. */
export const COUNTER_ALERT_TYPES = [
  "counter_offline",
  "permission_expiring",
  "snapshot_stale",
  "sync_failed",
  "discrepancy_opened",
  "incident_note",
  "device_lost",
  "fallback_changed",
  "pin_switched_off",
] as const;
export type CounterAlertType = (typeof COUNTER_ALERT_TYPES)[number];

export const COUNTER_ALERT_LABELS: Readonly<Record<CounterAlertType, { label: string; hint: string }>> = {
  counter_offline: { label: "Counter offline", hint: "A counter has lost its connection." },
  permission_expiring: {
    label: "Offline permission expiring",
    hint: "An offline counter's 24-hour permission is about to end.",
  },
  snapshot_stale: {
    label: "Stock update stale",
    hint: "A counter's last stock update is too old to start selling offline.",
  },
  sync_failed: { label: "Sync paused or failed", hint: "A counter can't upload its sales." },
  discrepancy_opened: {
    label: "Discrepancy case opened",
    hint: "Offline sales don't match stock or cash and need review.",
  },
  incident_note: { label: "Incident note", hint: "Staff recorded a note against a sale." },
  device_lost: { label: "Device reported lost", hint: "A counter was reported lost or revoked." },
  fallback_changed: {
    label: "Fallback started or ending",
    hint: "Web checkout fallback started at a branch, or is about to end.",
  },
  pin_switched_off: {
    label: "PIN switched off",
    hint: "Someone's PIN was switched off after repeated wrong PINs at a counter or co-sign.",
  },
};

export const MAX_ALERT_RECIPIENT_ROLES = 20;

/**
 * #365: the alert types whose trigger point the owner sets, in minutes, and what the counter
 * alert scan uses when nothing is stored. Other types fire on the event itself, or at a line fixed
 * for safety (a stale stock snapshot can't start offline selling, whatever the setting).
 */
export const COUNTER_ALERT_THRESHOLDS = {
  counter_offline: {
    label: "Not heard from for",
    unit: "minutes",
    hint: "Only while someone is signed in there",
    defaultMinutes: 10,
    min: 2,
    max: 240,
  },
  permission_expiring: {
    label: "Warn this long before it ends",
    unit: "minutes",
    hint: "It renews while the counter is online",
    defaultMinutes: 120,
    min: 15,
    max: 720,
  },
} as const satisfies Partial<
  Record<CounterAlertType, { label: string; unit: string; hint: string; defaultMinutes: number; min: number; max: number }>
>;
export type ThresholdAlertType = keyof typeof COUNTER_ALERT_THRESHOLDS;

export function hasAlertThreshold(type: CounterAlertType): type is ThresholdAlertType {
  return type in COUNTER_ALERT_THRESHOLDS;
}

export type CounterAlertRule = {
  type: CounterAlertType;
  enabled: boolean;
  /** `Role.key`: a built-in role name or a custom role's slug, so custom roles work. */
  recipientRoleKeys: string[];
  /** #365: only on types in `COUNTER_ALERT_THRESHOLDS`; always filled in once validated. */
  thresholdMinutes?: number;
};

/** A rule's trigger point in minutes: the stored one, or the default for its type. */
export function alertThresholdMinutes(rule: CounterAlertRule | undefined, type: ThresholdAlertType): number {
  return rule?.thresholdMinutes ?? COUNTER_ALERT_THRESHOLDS[type].defaultMinutes;
}
export type CounterAlertPolicy = { schemaVersion: 1; rules: CounterAlertRule[] };
export type CounterAlertPolicyView = {
  version: number;
  policy: CounterAlertPolicy;
  /** Switched-on alerts whose every recipient role has been deleted. Nobody receives them until
   * a role is chosen or they are switched off; saving refuses them as they are. */
  unreachableTypes: CounterAlertType[];
};

export function defaultCounterAlertPolicy(): CounterAlertPolicy {
  return {
    schemaVersion: 1,
    rules: COUNTER_ALERT_TYPES.map((type) => ({
      type,
      enabled: true,
      recipientRoleKeys: ["manager", "owner"],
      ...(hasAlertThreshold(type) ? { thresholdMinutes: COUNTER_ALERT_THRESHOLDS[type].defaultMinutes } : {}),
    })),
  };
}

const ROLE_KEY = /^[a-z0-9][a-z0-9_-]{0,63}$/;

/** One rule per type, in catalogue order. A switched-on alert needs at least one recipient role;
 * which role keys exist in the tenant is left to the server. */
export function validateCounterAlertPolicy(
  input: unknown,
): { ok: true; value: CounterAlertPolicy } | { ok: false; message: string } {
  const fail = (message: string) => ({ ok: false as const, message });
  if (!input || typeof input !== "object" || Array.isArray(input))
    return fail("Counter alert settings must be an object.");
  const doc = input as Record<string, unknown>;
  if (Object.keys(doc).some((key) => !["schemaVersion", "rules"].includes(key)))
    return fail("Counter alert settings contain unknown fields.");
  if (doc.schemaVersion !== 1 || !Array.isArray(doc.rules))
    return fail("Counter alert settings need version 1 and a list of rules.");
  const byType = new Map<CounterAlertType, CounterAlertRule>();
  for (const raw of doc.rules) {
    if (
      !raw ||
      typeof raw !== "object" ||
      Array.isArray(raw) ||
      Object.keys(raw).some((key) => !["type", "enabled", "recipientRoleKeys", "thresholdMinutes"].includes(key))
    )
      return fail("Each alert rule needs only its type, switch, recipient roles and threshold.");
    const { type, enabled, recipientRoleKeys, thresholdMinutes } = raw as Record<string, unknown>;
    if (!(COUNTER_ALERT_TYPES as readonly unknown[]).includes(type))
      return fail("Unknown counter alert type.");
    const threshold = hasAlertThreshold(type as CounterAlertType)
      ? COUNTER_ALERT_THRESHOLDS[type as ThresholdAlertType]
      : null;
    if (thresholdMinutes !== undefined) {
      if (!threshold) return fail(`"${COUNTER_ALERT_LABELS[type as CounterAlertType].label}" has no threshold to set.`);
      if (
        typeof thresholdMinutes !== "number" ||
        !Number.isInteger(thresholdMinutes) ||
        thresholdMinutes < threshold.min ||
        thresholdMinutes > threshold.max
      )
        return fail(
          `"${COUNTER_ALERT_LABELS[type as CounterAlertType].label}" needs a whole number of minutes from ${threshold.min} to ${threshold.max}.`,
        );
    }
    if (byType.has(type as CounterAlertType)) return fail("An alert type is listed twice.");
    if (typeof enabled !== "boolean") return fail("Each alert needs an explicit on/off switch.");
    if (
      !Array.isArray(recipientRoleKeys) ||
      recipientRoleKeys.length > MAX_ALERT_RECIPIENT_ROLES ||
      recipientRoleKeys.some((key) => typeof key !== "string" || !ROLE_KEY.test(key)) ||
      new Set(recipientRoleKeys).size !== recipientRoleKeys.length
    )
      return fail("Recipients must be a list of distinct roles.");
    if (enabled && recipientRoleKeys.length === 0)
      return fail(`Choose who gets "${COUNTER_ALERT_LABELS[type as CounterAlertType].label}", or switch it off.`);
    byType.set(type as CounterAlertType, {
      type: type as CounterAlertType,
      enabled,
      recipientRoleKeys: [...(recipientRoleKeys as string[])].sort(),
      ...(threshold ? { thresholdMinutes: (thresholdMinutes as number | undefined) ?? threshold.defaultMinutes } : {}),
    });
  }
  if (byType.size !== COUNTER_ALERT_TYPES.length) return fail("Every counter alert type needs a rule.");
  return {
    ok: true,
    value: { schemaVersion: 1, rules: COUNTER_ALERT_TYPES.map((type) => byType.get(type)!) },
  };
}

/**
 * Reads a stored document. Types added since it was saved get their defaults and types since
 * removed are dropped, so a release that changes the list doesn't make every saved policy
 * unreadable. Everything else must still be valid; saves use the strict validator.
 */
export function parseStoredCounterAlertPolicy(input: unknown) {
  if (input && typeof input === "object" && !Array.isArray(input)) {
    const doc = input as Record<string, unknown>;
    if (Array.isArray(doc.rules)) {
      const known = doc.rules.filter(
        (rule) =>
          rule &&
          typeof rule === "object" &&
          (COUNTER_ALERT_TYPES as readonly unknown[]).includes((rule as { type?: unknown }).type),
      ) as { type: CounterAlertType }[];
      const missing = defaultCounterAlertPolicy().rules.filter(
        (rule) => !known.some((stored) => stored.type === rule.type),
      );
      return validateCounterAlertPolicy({ ...doc, rules: [...known, ...missing] });
    }
  }
  return validateCounterAlertPolicy(input);
}
