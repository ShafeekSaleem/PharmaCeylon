import type { QuickKeyProblem } from "./quick-keys-api";

export const MAX_QUICK_KEYS = 6;

/** Moves the key at `index` one place up (−1) or down (+1); out of range leaves the list. */
export function moveKey(ids: readonly string[], index: number, delta: -1 | 1): string[] {
  const to = index + delta;
  if (index < 0 || index >= ids.length || to < 0 || to >= ids.length) return [...ids];
  const next = [...ids];
  [next[index], next[to]] = [next[to]!, next[index]!];
  return next;
}

export const removeKey = (ids: readonly string[], index: number) => ids.filter((_, i) => i !== index);

/** Fills the next empty key; a product already on a key, or a seventh, is not added. */
export function addKey(ids: readonly string[], productId: string): string[] {
  if (ids.includes(productId) || ids.length >= MAX_QUICK_KEYS) return [...ids];
  return [...ids, productId];
}

export const sameKeys = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id, i) => id === b[i]);

/** The word on a key that can't add its product at the counter now. */
export function problemText(problem: QuickKeyProblem | null): string | null {
  switch (problem) {
    case "out_of_stock":
      return "Out of stock";
    case "inactive":
      return "Inactive · can't be sold";
    case "not_ranged":
      return "Not in your range";
    default:
      return null;
  }
}

/** Why a starter key was suggested, in words for the settings page. */
export function suggestionWhy(s: { why: string; soldLast30Days?: number }): string {
  switch (s.why) {
    case "best_seller":
      return s.soldLast30Days ? `Sold ${s.soldLast30Days} in the last 30 days` : "One of this branch's best sellers";
    case "counter_favourite":
      return "Often asked for at the counter";
    default:
      return "In stock here";
  }
}

/** Puts suggestions on the empty keys, in order, after the keys already chosen. */
export function fillWith(ids: readonly string[], suggested: readonly string[]): string[] {
  return suggested.reduce<string[]>((list, id) => addKey(list, id), [...ids]);
}
