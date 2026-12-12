/**
 * C1 #397: how a redemption code reaches the member's mobile.
 *
 * The pharmacy has not chosen an SMS provider yet, so none is built in: a provider is a class
 * that implements `LoyaltySmsSender` and is listed under `LOYALTY_SMS_SENDERS`. The programme's
 * `smsProvider` setting names which one sends. With no setting, or a name nothing is registered
 * under, redemption is off and the counter is told why (`LOYALTY_SMS_NOT_SET_UP`).
 */
export interface LoyaltySmsSender {
  /** The name the programme's `smsProvider` setting uses, e.g. "dialog" or "notify-lk". */
  readonly id: string;
  /**
   * Sends one text. Resolves with the provider's message id when it gives one; rejects when the
   * provider refused or could not be reached, so the code is withdrawn and nothing is spent.
   */
  send(input: { to: string; message: string }): Promise<{ messageId: string | null }>;
}

/** Injection token for the registered senders. Empty until a provider is chosen. */
export const LOYALTY_SMS_SENDERS = Symbol("LOYALTY_SMS_SENDERS");

/** The registered sender for this name, or null. */
export function findSmsSender(
  senders: readonly LoyaltySmsSender[],
  provider: string | null | undefined,
): LoyaltySmsSender | null {
  const name = provider?.trim();
  if (!name) return null;
  return senders.find((sender) => sender.id === name) ?? null;
}

/**
 * C1 #397 phase 6: a member's mobile as a receipt prints it, "077***4521": the first three and
 * last four digits, plain characters a thermal printer has. Null for a number too short to mask.
 */
export function receiptMobile(phone: string | null | undefined): string | null {
  const digits = (phone ?? "").replace(/\D/g, "");
  if (digits.length < 8) return null;
  return `${digits.slice(0, 3)}***${digits.slice(-4)}`;
}

/** The last digits of a number, for "sent to ••• 4567" without showing the whole number. */
export function mobileHint(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return `••• ${digits.slice(-4)}`;
}
