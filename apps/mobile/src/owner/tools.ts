import type { Href } from "expo-router";
import type { Feather } from "@expo/vector-icons";
import type { ComponentProps } from "react";
import { type Phrase, t } from "../i18n/words";
import { ownerWords } from "./owner.words";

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

/** A tool's title and details are phrases, put in the chosen language when the card is drawn. */
type ToolEntry = Omit<OwnerTool, "title" | "details"> & {
  title: Phrase;
  details: Phrase;
  show: (input: OwnerToolInput) => boolean;
};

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
    title: ownerWords.toolDigestTitle,
    details: ownerWords.toolDigestDetails,
    icon: "sunrise",
    route: "/digest",
    show: isOwnerOrManager,
  },

  {
    id: "payments",
    title: ownerWords.toolPaymentsTitle,
    details: ownerWords.toolPaymentsDetails,
    icon: "credit-card",
    route: "/payments",
    show: (input) => isOwner(input),
  },

  {
    id: "cash",
    title: ownerWords.toolCashTitle,
    details: ownerWords.toolCashDetails,
    icon: "dollar-sign",
    route: "/cash",
    show: (input) => input.keys.includes("tenant.management"),
  },

  {
    id: "team",
    title: ownerWords.toolTeamTitle,
    details: ownerWords.toolTeamDetails,
    icon: "users",
    route: "/team",
    show: (input) => input.keys.includes("users.view"),
  },

  {
    id: "sales",
    title: ownerWords.toolSalesTitle,
    details: ownerWords.toolSalesDetails,
    icon: "search",
    route: "/sales-lookup",
    show: (input) => input.keys.includes("sales.view"),
  },

  {
    id: "loyalty",
    title: ownerWords.toolLoyaltyTitle,
    details: ownerWords.toolLoyaltyDetails,
    icon: "award",
    route: "/loyalty",
    show: (input) => input.keys.includes("loyalty.view") && input.keys.includes("customers.view"),
  },

  {
    id: "targets",
    title: ownerWords.toolTargetsTitle,
    details: ownerWords.toolTargetsDetails,
    icon: "target",
    route: "/targets",
    show: (input) => input.keys.includes("sales.view"),
  },

  {
    id: "weekly",
    title: ownerWords.toolWeeklyTitle,
    details: ownerWords.toolWeeklyDetails,
    icon: "bar-chart-2",
    route: "/weekly",
    show: (input) => input.keys.includes("reports.view"),
  },

  {
    id: "expiry",
    title: ownerWords.toolExpiryTitle,
    details: ownerWords.toolExpiryDetails,
    icon: "clock",
    route: "/expiry-risk",
    show: (input) => input.keys.includes("inventory.view"),
  },

  {
    id: "cover",
    title: ownerWords.toolCoverTitle,
    details: ownerWords.toolCoverDetails,
    icon: "user-check",
    route: "/cover",
    show: (input) => isOwner(input),
  },

];

/** What the "For owners" card lists for this person. */
export function ownerTools(input: OwnerToolInput): OwnerTool[] {
  if (!isOwnerOrManager(input)) return [];
  return OWNER_TOOLS.filter((tool) => tool.show(input)).map(({ show: _show, ...tool }) => ({
    ...tool,
    title: t(tool.title),
    details: t(tool.details),
  }));
}
