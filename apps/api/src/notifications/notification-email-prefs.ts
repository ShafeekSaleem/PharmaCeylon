import { NotificationCategory, RoleName } from "@prisma/client";
import type { Prisma } from "@prisma/client";

/** Every category, in the order the settings page lists them. */
export const ALL_NOTIFICATION_CATEGORIES = Object.values(NotificationCategory);

/** Owners hold a role of owner at some branch of the pharmacy. */
export function isOwner(branchRoles: ReadonlyArray<{ role: RoleName | string }>): boolean {
  return branchRoles.some((entry) => entry.role === RoleName.owner);
}

/**
 * N1 #391 (D3): the categories whose critical notifications a person gets by email. A stored
 * list wins; with none stored, owners get every category and everyone else none, so a new
 * pharmacy's owner hears about a critical problem without visiting Settings first.
 */
export function effectiveEmailCategories(
  stored: Prisma.JsonValue | null | undefined,
  owner: boolean,
): NotificationCategory[] {
  if (Array.isArray(stored)) {
    return ALL_NOTIFICATION_CATEGORIES.filter((category) => stored.includes(category));
  }
  return owner ? [...ALL_NOTIFICATION_CATEGORIES] : [];
}
