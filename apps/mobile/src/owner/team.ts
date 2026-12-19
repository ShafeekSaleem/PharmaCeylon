import type { OwnerTeamCounter, OwnerTeamMember } from "@pharmaceylon/shared";
import { plural } from "../ui/format";

/** Phone plan Phase 3 item 3: how "Team on shift" reads. */

function clock(at: string): string {
  return new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

/** "Nimal since 08:30" or "Nobody signed in". */
export function counterLine(counter: OwnerTeamCounter): string {
  if (counter.people.length === 0) return "Nobody signed in";
  return counter.people.map((person) => `${person.name} since ${clock(person.since)}`).join(", ");
}

/** "Cashier · at Counter 1 · 2 devices" */
export function memberLine(member: OwnerTeamMember): string {
  const parts = [member.roles.join(", ")];
  if (member.atCounter) parts.push(`at ${member.atCounter}`);
  if (member.devices > 0) parts.push(`${plural(member.devices, "device")} signed in`);
  return parts.filter(Boolean).join(" · ");
}

/** The question before signing someone out of every device. */
export function signOutQuestion(member: Pick<OwnerTeamMember, "name" | "atCounter">): string {
  return member.atCounter
    ? `Sign ${member.name} out of every device? ${member.atCounter} locks until someone signs in.`
    : `Sign ${member.name} out of every device? They'll need to sign in again everywhere.`;
}

/** "Invited 18 Dec · expires 25 Dec". */
export function invitationLine(invite: { roles: string[]; invitedAt: string; expiresAt: string }) {
  const day = (at: string) =>
    new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  return [invite.roles.join(", "), `invited ${day(invite.invitedAt)}`, `expires ${day(invite.expiresAt)}`]
    .filter(Boolean)
    .join(" · ");
}
