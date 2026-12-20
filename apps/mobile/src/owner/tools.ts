import type { Href } from "expo-router";
import type { Feather } from "@expo/vector-icons";
import type { ComponentProps } from "react";

/**
 * Phone app plan, Phase 3 (Dec 19): the owner features reached from the "For owners" card at the
 * bottom of Today. Each entry is one screen. Which entries a person sees follows their roles and
 * permissions for the branch scope they picked; the API checks every read again.
 *
 * One slot per feature, kept apart by a blank line, so the features can be added in any order.
 */
export type OwnerToolInput = {
  /** Permission keys at the picked scope (`/tenant/my-permissions`). */
  keys: readonly string[];
  /** Roles the person holds, at any branch. */
  roles: readonly string[];
};

export type OwnerTool = {
  id: string;
  title: string;
  details: string;
  icon: ComponentProps<typeof Feather>["name"];
  route: Href;
};

type ToolEntry = OwnerTool & { show: (input: OwnerToolInput) => boolean };

/** Owners and managers run the phone app; some tools are for owners only. */
export function isOwner(input: OwnerToolInput): boolean {
  return input.roles.includes("owner");
}

export function isOwnerOrManager(input: OwnerToolInput): boolean {
  return input.roles.includes("owner") || input.roles.includes("manager");
}

/** The tools in the order the card lists them. */
export const OWNER_TOOLS: readonly ToolEntry[] = [
  {
    id: "digest",
    title: "Daily summary",
    details: "Yesterday against last week, cash at close and what needs you",
    icon: "sunrise",
    route: "/digest",
    show: isOwnerOrManager,
  },

  {
    id: "payments",
    title: "Payments due",
    details: "What you owe each supplier this week, and what is overdue",
    icon: "credit-card",
    route: "/payments",
    show: (input) => isOwner(input),
  },

  {
    id: "cash",
    title: "Cash by counter",
    details: "Each counter's cash by shift, and any difference at close",
    icon: "dollar-sign",
    route: "/cash",
    show: (input) => input.keys.includes("tenant.management"),
  },

  {
    id: "team",
    title: "Team on shift",
    details: "Who is signed in at each counter, and sign someone out",
    icon: "users",
    route: "/team",
    show: (input) => input.keys.includes("users.view"),
  },

  {
    id: "sales",
    title: "Sales lookup",
    details: "Find a sale by invoice number or customer phone",
    icon: "search",
    route: "/sales-lookup",
    show: (input) => input.keys.includes("sales.view"),
  },

  {
    id: "loyalty",
    title: "Loyalty lookup",
    details: "A member's points, tier and recent points by phone or name",
    icon: "award",
    route: "/loyalty",
    show: (input) => input.keys.includes("loyalty.view") && input.keys.includes("customers.view"),
  },

  {
    id: "targets",
    title: "Monthly targets",
    details: "Each branch against this month's target, and next month's",
    icon: "target",
    route: "/targets",
    show: (input) => input.keys.includes("sales.view"),
  },

  {
    id: "weekly",
    title: "Weekly report",
    details: "Top sellers, slow movers and margin by branch",
    icon: "bar-chart-2",
    route: "/weekly",
    show: (input) => input.keys.includes("reports.view"),
  },

  {
    id: "expiry",
    title: "Expiry money at risk",
    details: "Stock value expiring in the next 90 days",
    icon: "clock",
    route: "/expiry-risk",
    show: (input) => input.keys.includes("inventory.view"),
  },

  {
    id: "cover",
    title: "Approval cover",
    details: "Hand your approvals to a manager while you are away",
    icon: "user-check",
    route: "/cover",
    show: (input) => isOwner(input),
  },

];

/** What the "For owners" card lists for this person. */
export function ownerTools(input: OwnerToolInput): OwnerTool[] {
  if (!isOwnerOrManager(input)) return [];
  return OWNER_TOOLS.filter((tool) => tool.show(input)).map(({ show: _show, ...tool }) => tool);
}
