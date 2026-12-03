import { expect, it } from "@jest/globals";
import type { CounterCountLine } from "@pharmaceylon/shared";
import { changedCounts, countedSoFar, countStepLabel, invalidCounts, lastCountedBy, parseCount } from "./stocktake-count-model";

const line = (batchId: string, countedQty: number | null, entries: Array<[string, string]> = []): CounterCountLine => ({
  id: `l-${batchId}`, batchId, systemQty: null, countedQty, countStatus: "pending", condition: "saleable", note: null,
  product: { id: "p", sku: "P1", name: "Paracetamol" }, batch: { id: batchId, batchNo: "B1", expiryDate: "2027-01-01" },
  countEntries: entries.map(([name, at], i) => ({ id: `e${i}`, countedQty: 1, isRecount: i > 0, countedAt: at, counter: { id: name, fullName: name } })),
});

it("reads whole units only", () => {
  expect([" 12 ", "0", "", "-1", "1.5", "abc", "12345678"].map(parseCount)).toEqual([12, 0, null, null, null, null, null]);
});

it("sends only typed lines that are valid and differ from what was saved", () => {
  const lines = [line("a", 5), line("b", null), line("c", 3), line("d", null)];
  expect(changedCounts(lines, { a: "5", b: "4", c: "x", d: "" })).toEqual([{ batchId: "b", countedQty: 4 }]);
  expect(invalidCounts(lines, { a: "5", b: "4", c: "x", d: "" })).toBe(1);
  expect(countedSoFar(lines, { b: "4", c: "x" })).toBe(2);
});

it("names who counted last, and how many counts a line has had", () => {
  expect(lastCountedBy(line("a", null))).toBeNull();
  expect(lastCountedBy(line("a", 2, [["Kasun", "2026-12-02T08:00:00Z"], ["Dilini", "2026-12-02T09:00:00Z"]]))).toBe("Dilini · 2 counts");
});

it("says what each count waits for", () => {
  expect(["draft", "scheduled", "counting", "posted", "approved"].map((status) => countStepLabel({ status })))
    .toEqual(["Ready to open", "Ready to open", "Counting", "Posted · close it", "approved"]);
});
