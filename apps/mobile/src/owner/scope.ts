/**
 * Phone plan Phase 3: owner reads follow the branch picked at the top of the phone. "All
 * branches" sends no branch, so the API reads every branch where the person is owner or manager.
 */
export function ownerScopeKey(branchId: string | null): string {
  return branchId ?? "all";
}
