import type { OwnerTeamCounter, OwnerTeamMember } from "@pharmaceylon/shared";
import { localDateWords } from "../i18n/dates";
import { t } from "../i18n/words";
import { ownerWords } from "./owner.words";

/** Phone plan Phase 3 item 3: how "Team on shift" reads. */

function clock(at: string): string {
  return new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

/** "Nimal since 08:30" or "Nobody signed in". */
export function counterLine(counter: OwnerTeamCounter): string {
  if (counter.people.length === 0) return t(ownerWords.teamNobodySignedIn);
  return counter.people
    .map((person) => t(ownerWords.teamPersonSince, { name: person.name, time: clock(person.since) }))
    .join(", ");
}

/** "Cashier · at Counter 1 · 2 devices" */
export function memberLine(member: OwnerTeamMember): string {
  const parts = [member.roles.join(", ")];
  if (member.atCounter) parts.push(t(ownerWords.teamAtCounter, { counter: member.atCounter }));
  if (member.devices > 0) parts.push(t(ownerWords.teamDevicesSignedIn, { count: member.devices }));
  return parts.filter(Boolean).join(" · ");
}

/** The question before signing someone out of every device. */
export function signOutQuestion(member: Pick<OwnerTeamMember, "name" | "atCounter">): string {
  return member.atCounter
    ? t(ownerWords.teamSignOutAtCounter, { name: member.name, counter: member.atCounter })
    : t(ownerWords.teamSignOutAnywhere, { name: member.name });
}

/** "Invited 18 Dec · expires 25 Dec". */
export function invitationLine(invite: { roles: string[]; invitedAt: string; expiresAt: string }) {
  const day = (at: string) =>
    localDateWords(new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" }));
  return [
    invite.roles.join(", "),
    t(ownerWords.teamInvited, { date: day(invite.invitedAt) }),
    t(ownerWords.teamExpires, { date: day(invite.expiresAt) }),
  ]
    .filter(Boolean)
    .join(" · ");
}
