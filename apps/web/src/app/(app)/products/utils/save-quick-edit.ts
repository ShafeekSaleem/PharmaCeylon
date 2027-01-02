import { productsApi } from "../api/products-api";
import { noAnswer } from "./no-answer";
import type { QuickEditChange, QuickEditResult } from "../types";

/** The API takes this many rows at a time. */
const CHUNK = 50;

/**
 * Saves rows a chunk at a time. If the connection drops part way, the chunks before it stay saved
 * and the rest come back as not saved, so the page never claims more or less than happened.
 */
export async function saveQuickEdit(
  rows: QuickEditChange[],
  options: { applyTo: "stock" | "deliveries"; source: "quick_edit" | "percent" },
  onProgress?: (done: number) => void,
): Promise<QuickEditResult[]> {
  const results: QuickEditResult[] = [];
  for (let at = 0; at < rows.length; at += CHUNK) {
    const chunk = rows.slice(at, at + CHUNK);
    const send = () => productsApi.saveQuickEdit({ rows: chunk, ...options });
    try {
      // No answer may still mean saved. Sending the same rows again changes nothing twice.
      const answer = await send().catch((err) => (noAnswer(err) ? send() : Promise.reject(err)));
      results.push(...answer.results);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Couldn't save";
      results.push(...rows.slice(at).map((row) => ({ productId: row.productId, ok: false as const, code: null, message })));
      break;
    }
    onProgress?.(results.length);
  }
  return results;
}
