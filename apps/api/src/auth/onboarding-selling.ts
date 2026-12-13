import { BadRequestException } from "@nestjs/common";
import {
  ONLINE_PAYMENT_METHODS,
  defaultCounterPolicy,
  type CounterPolicy,
  type OnlinePaymentMethod,
} from "@pharmaceylon/shared";
import type { OnboardingDraft } from "./onboarding-draft.service";

/** Most counter slots the wizard creates; more can be added in Settings › Counters. */
export const MAX_ONBOARDING_COUNTERS = 20;

/**
 * OB1 A1: the names of the counter slots to create for the first branch. Named counters win;
 * an older draft that only has a planned count gets "Counter 1", "Counter 2", ... so the
 * number the owner typed is never thrown away. Names are trimmed and must differ at the
 * branch (case-insensitive), the same rule Settings › Counters applies.
 */
export function onboardingCounterNames(draft: OnboardingDraft): string[] {
  const named = (draft.counterNames ?? [])
    .map((name) => name.trim())
    .filter(Boolean);
  if (named.length) {
    if (named.length > MAX_ONBOARDING_COUNTERS)
      throw new BadRequestException(
        `Add up to ${MAX_ONBOARDING_COUNTERS} counters here; more can be added in Settings › Counters.`,
      );
    const seen = new Set<string>();
    for (const name of named) {
      const key = name.toLowerCase();
      if (seen.has(key))
        throw new BadRequestException(
          `Two counters are called '${name}'. Give each counter its own name.`,
        );
      seen.add(key);
    }
    return named;
  }
  const count = Math.min(
    Math.max(draft.plannedCounterCount ?? 1, 1),
    MAX_ONBOARDING_COUNTERS,
  );
  return Array.from({ length: count }, (_, i) => `Counter ${i + 1}`);
}

/** The non-cash ways to pay the owner ticked. Cash is always on and is not listed. */
export function onboardingOnlineMethods(
  draft: OnboardingDraft,
): OnlinePaymentMethod[] {
  const ticked = new Set(draft.paymentMethods ?? []);
  return ONLINE_PAYMENT_METHODS.filter((method) => ticked.has(method));
}

/** The first branch's counter policy: the ticked ways to pay, everything else at the safe
 * defaults (offline selling off until the owner chooses an offline counter). */
export function onboardingCounterPolicy(draft: OnboardingDraft): CounterPolicy {
  return {
    ...defaultCounterPolicy(),
    onlinePaymentMethods: onboardingOnlineMethods(draft),
  };
}

/** The way a new sale starts: the owner's choice when it is one they ticked, else the
 * first ticked method, else cash. */
export function onboardingDefaultPayment(draft: OnboardingDraft): string {
  // Counters start a sale on cash or card only (`effectiveDefaultPaymentMethod`), so a wallet
  // or credit choice would be stored and then quietly ignored.
  const ticked = draft.paymentMethods ?? [];
  return draft.defaultPaymentMethod === "card" && ticked.includes("card")
    ? "card"
    : "cash";
}

/** Licence expiry as a date, or null. Refuses impossible dates such as 2027-02-30. */
export function onboardingLicenceExpiry(value?: string): Date | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const date = match
    ? new Date(Date.UTC(+match[1], +match[2] - 1, +match[3]))
    : null;
  if (!date || date.toISOString().slice(0, 10) !== value)
    throw new BadRequestException("Enter a real licence expiry date.");
  return date;
}

export function optionalText(value?: string): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}
