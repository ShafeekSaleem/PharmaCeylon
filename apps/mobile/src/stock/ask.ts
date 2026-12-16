import { formatDayMonth, STOCK_REQUEST_MAX_QTY, type StockRequestView } from "@pharmaceylon/shared";
import { sortOtherBranches, unitWord } from "./presentation";

/** The branches worth asking: those with units to sell, most first. */
export function askableBranches<T extends { name: string; available: number }>(
  others: readonly T[],
): T[] {
  return sortOtherBranches(others).filter((branch) => branch.available > 0);
}

/**
 * How many to ask for at first, the same rule as the web's Request transfer: enough to reach the
 * reorder level, never more than the branch asked can sell, and at least one.
 */
export function suggestedAskQty(reorderGap: number, branchAvailable: number): number {
  const want = Math.max(1, reorderGap || 1);
  return Math.max(1, Math.min(want, branchAvailable || want));
}

/** Why the typed number can't be sent, or null when it can. */
export function askQtyProblem(text: string): string | null {
  const n = Number(text);
  if (!text.trim() || !Number.isInteger(n) || n < 1) return "Enter a whole number of units.";
  if (n > STOCK_REQUEST_MAX_QTY) return "That's more than one request can ask for.";
  return null;
}

/** The open request this branch already has for the product, if any (one at a time per branch). */
export function openAskFor(
  requests: readonly StockRequestView[] | undefined,
  productId: string,
): StockRequestView | null {
  return (
    requests?.find((request) => request.status === "open" && request.product.id === productId) ??
    null
  );
}

/** "You asked Kandy for 20 tablets on 16 Dec. Waiting for them to send it." */
export function askedText(request: StockRequestView, unit: string | null): string {
  return `You asked ${request.fromBranch.name} for ${request.qty} ${unitWord(unit, request.qty)} on ${formatDayMonth(request.requestedAt)}. Waiting for them to send it.`;
}

/** The line under the units box: what the branch can spare, or a gentle warning past it. */
export function askQtyHint(
  branch: { name: string; available: number },
  qty: number,
  unit: string | null,
): string {
  return qty > branch.available
    ? `${branch.name} has ${branch.available} to sell, so they may send fewer.`
    : `${branch.name} has ${branch.available} ${unitWord(unit, branch.available)} to sell.`;
}

/** What the sheet says once the request went through. */
export function askSentText(request: StockRequestView): string {
  return `Asked ${request.fromBranch.name} for ${request.qty}. They'll send it or tell you why not.`;
}
