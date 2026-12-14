/**
 * OB1 B4: the team step of Get started. Everyone who will work at a branch is invited by name,
 * phone number and email (separate fields, one person per row), or the owner says they work
 * alone. The step is complete when the owner works alone, or at least one other person has a
 * role at the branch and no invitation for it is still waiting.
 */

export type TeamPersonStatus = "you" | "accepted" | "invited" | "expired";

export type TeamPerson = {
  /** `user:<id>` or `invite:<id>`. */
  key: string;
  userId: string | null;
  invitationId: string | null;
  name: string;
  email: string;
  phone: string | null;
  roleLabel: string;
  status: TeamPersonStatus;
  /** Signed in at an enrolled counter here with their current PIN. */
  counterReady: boolean;
};

export type TeamView = {
  branchId: string;
  branchName: string;
  worksAlone: boolean;
  people: TeamPerson[];
  /** Sellers (everyone but the owner) ready at a counter, of all sellers. */
  counterReady: number;
  counterTotal: number;
};

export type PhoneCheck = { ok: true; value: string } | { ok: false; message: string };

/**
 * A Sri Lankan phone number as staff type it: "077 345 6789", "0773456789" or "+94 77 345 6789".
 * Returned as "077 345 6789" so lists read the same whoever typed them.
 */
export function normalizeSriLankaPhone(input: string): PhoneCheck {
  const raw = input.trim();
  if (!/^\+?[\d\s()-]+$/.test(raw)) return { ok: false, message: "Use digits only, like 077 345 6789." };
  let digits = raw.replace(/\D/g, "");
  if (raw.startsWith("+")) {
    if (!digits.startsWith("94")) return { ok: false, message: "Enter a Sri Lankan number, like 077 345 6789." };
    digits = `0${digits.slice(2)}`;
  } else if (digits.startsWith("94") && digits.length === 11) {
    digits = `0${digits.slice(2)}`;
  }
  if (!digits.startsWith("0")) return { ok: false, message: "Start the number with 0, like 077 345 6789." };
  if (digits.length !== 10)
    return {
      ok: false,
      message: `${digits.length} digits; Sri Lankan phone numbers have 10, like 077 345 6789.`,
    };
  return { ok: true, value: `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}` };
}
