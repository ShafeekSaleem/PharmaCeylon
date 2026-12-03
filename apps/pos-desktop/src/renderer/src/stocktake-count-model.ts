import { counterCountStep, type CounterCount, type CounterCountLine } from "@pharmaceylon/shared";

/** What a person has typed for each line, by batch, before it is saved. */
export type CountDraft = Readonly<Record<string, string>>;

/** A whole number of units, or null for anything else (empty, negative, decimals, letters). */
export function parseCount(raw: string | undefined): number | null {
  const text = (raw ?? "").trim();
  if (!/^\d{1,7}$/.test(text)) return null;
  return Number(text);
}

/** The lines typed here that differ from what the server holds; invalid entries are left out. */
export function changedCounts(lines: ReadonlyArray<CounterCountLine>, draft: CountDraft) {
  return lines.flatMap((line) => {
    if (!(line.batchId in draft)) return [];
    const value = parseCount(draft[line.batchId]);
    return value === null || value === line.countedQty ? [] : [{ batchId: line.batchId, countedQty: value }];
  });
}

/** Typed entries that aren't a whole number of units: saving would drop them silently. */
export function invalidCounts(lines: ReadonlyArray<CounterCountLine>, draft: CountDraft) {
  return lines.filter((line) => line.batchId in draft && (draft[line.batchId] ?? "").trim() !== ""
    && parseCount(draft[line.batchId]) === null).length;
}

/** Lines with a count, saved or typed and valid. */
export function countedSoFar(lines: ReadonlyArray<CounterCountLine>, draft: CountDraft) {
  return lines.filter((line) =>
    line.batchId in draft ? parseCount(draft[line.batchId]) !== null : line.countedQty !== null).length;
}

/** "Counted by Kasun J. · 2 counts", from the line's attributed entries. */
export function lastCountedBy(line: CounterCountLine): string | null {
  const last = [...line.countEntries].sort((a, b) => b.countedAt.localeCompare(a.countedAt))[0];
  if (!last) return null;
  const who = last.counter.fullName ?? "someone";
  return line.countEntries.length > 1 ? `${who} · ${line.countEntries.length} counts` : who;
}

/** What the list card says the count waits for. */
export function countStepLabel(count: Pick<CounterCount, "status">): string {
  switch (counterCountStep(count.status)) {
    case "start": return "Ready to open";
    case "count": return "Counting";
    case "complete": return "Posted · close it";
    default: return count.status;
  }
}
