import type { CounterPolicy, OnlinePaymentMethod } from "@pharmaceylon/shared";

export const DEFAULT_METHODS = [
  { value: "cash", label: "Cash" },
  { value: "card", label: "Card" },
  { value: "split", label: "Split" },
] as const;

export const METHOD_HINTS: Record<OnlinePaymentMethod, string> = {
  card: "Through a card terminal; the counter records the approval reference",
  mobile_wallet: "Paid from the customer's phone",
  credit: "Needs a named customer; what they owe shows on Customers",
};

function sameMethods(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((m) => b.includes(m));
}

function sameMerchants(a: CounterPolicy["externalCardMerchants"], b: CounterPolicy["externalCardMerchants"]): boolean {
  return (
    a.length === b.length &&
    a.every((m, i) => m.provider.trim() === b[i].provider.trim() && m.merchantId.trim() === b[i].merchantId.trim())
  );
}

/** What the Save bar names. "how sales start" is the pharmacy-wide default; the rest are the
 *  branch's counter policy. */
export function paymentChanges(
  saved: CounterPolicy,
  draft: CounterPolicy,
  savedDefault: string | null,
  draftDefault: string | null,
): string[] {
  const out: string[] = [];
  if (!sameMethods(saved.onlinePaymentMethods, draft.onlinePaymentMethods)) out.push("ways to pay");
  if (draftDefault !== null && draftDefault !== savedDefault) out.push("how sales start");
  if (!sameMerchants(saved.externalCardMerchants, draft.externalCardMerchants)) out.push("card merchants");
  if (saved.offlineExternalCardEnabled !== draft.offlineExternalCardEnabled) out.push("offline card");
  return out;
}
