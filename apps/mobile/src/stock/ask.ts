import { formatDayMonth, STOCK_REQUEST_MAX_QTY, type StockRequestView } from "@pharmaceylon/shared";
import { localDateWords } from "../i18n/dates";
import { t } from "../i18n/words";
import { sortOtherBranches, unitWord } from "./presentation";
import { stockWords as words } from "./stock.words";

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
  if (!text.trim() || !Number.isInteger(n) || n < 1) return t(words.enterWholeNumber);
  if (n > STOCK_REQUEST_MAX_QTY) return t(words.tooMany);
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
  return t(words.asked, {
    branch: request.fromBranch.name,
    qty: request.qty,
    unit: unitWord(unit, request.qty),
    date: localDateWords(formatDayMonth(request.requestedAt)),
  });
}

/** The line under the units box: what the branch can spare, or a gentle warning past it. */
export function askQtyHint(
  branch: { name: string; available: number },
  qty: number,
  unit: string | null,
): string {
  return qty > branch.available
    ? t(words.hasMayFewer, { branch: branch.name, count: branch.available })
    : t(words.hasToSell, {
        branch: branch.name,
        count: branch.available,
        unit: unitWord(unit, branch.available),
      });
}

/** What the sheet says once the request went through. */
export function askSentText(request: StockRequestView): string {
  return t(words.askSent, { branch: request.fromBranch.name, qty: request.qty });
}
