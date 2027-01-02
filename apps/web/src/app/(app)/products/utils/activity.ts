import { formatMoney } from "@/lib/money";
import type { AuditHistoryItem, PriceChange } from "../types";
import { formatAuditEventName, formatHistorySummary, formatMovementType } from "./format";

export type ActivityLine = { id: string; at: string; who: string; what: string; detail?: string; kind: "price" | "stock" | "product" };

const FIELD_WORDS: Record<string, string> = {
  name: "name", brandName: "brand", genericName: "generic name", manufacturer: "maker", reorderLevel: "reorder level",
  unitHolds: "how it is sold", unit: "how it is sold", unitsPerPack: "buying pack", packLabel: "buying pack",
  isControlled: "controlled", requiresPrescription: "needs a prescription", isActive: "selling", imageUrl: "photo",
  storage: "storage", schedule: "schedule", registrationNo: "registration",
};

const SOURCES: Record<string, string> = {
  delivery: "from a delivery", import: "from an import", quick_edit: "in quick edit", percent: "with a % change", opening: "with opening stock",
};

function changedFields(payload: Record<string, unknown>): string | null {
  const changes = payload.changes;
  const names = Array.isArray(changes)
    ? changes.map((c) => (c && typeof c === "object" ? String((c as { field?: unknown }).field ?? "") : ""))
    : changes && typeof changes === "object"
      ? Object.keys(changes)
      : [];
  const words = [...new Set(names.filter(Boolean).map((n) => FIELD_WORDS[n] ?? n.replace(/([A-Z])/g, " $1").toLocaleLowerCase()))];
  return words.length ? words.join(", ") : null;
}

function auditLine(item: AuditHistoryItem): Omit<ActivityLine, "id" | "at" | "who"> {
  const payload = (item.payload && typeof item.payload === "object" ? item.payload : {}) as Record<string, unknown>;
  const code = payload.code ? String(payload.code) : "";
  switch (item.eventName) {
    case "product.created":
      return { what: "Added to your products", kind: "product" };
    case "products.reference_added":
      return { what: "Added from the NMRA register", kind: "product" };
    case "product.updated":
      return { what: "Details changed", detail: changedFields(payload) ?? undefined, kind: "product" };
    case "product.barcode_added":
      return {
        what: `Barcode ${code} added`,
        detail: [
          payload.made ? "Your own code, made for a label" : null,
          Number(payload.quantity) > 1 ? `Adds ${Number(payload.quantity)} when scanned` : null,
          payload.movedFrom ? `Moved from ${String(payload.movedFrom)}` : null,
        ].filter(Boolean).join(" · ") || undefined,
        kind: "product",
      };
    case "product.barcode_removed":
      return { what: `Barcode ${code} removed`, kind: "product" };
    case "product.barcode_changed":
      return { what: `Barcode ${code} changed`, kind: "product" };
  }
  const stock = item.eventName.startsWith("stock.") || item.eventName.startsWith("inventory.");
  const word = item.eventName.startsWith("stock.") ? formatMovementType(item.eventName.slice(6)) : formatAuditEventName(item.eventName);
  return { what: word, detail: formatHistorySummary(item.eventName, item.payload), kind: stock ? "stock" : "product" };
}

function priceLine(row: PriceChange): Omit<ActivityLine, "id" | "at" | "who"> {
  const where = row.branchName ?? (row.kind === "branch" ? "A branch" : null);
  const what =
    row.kind === "maximum"
      ? row.newPrice ? `NMRA maximum set to ${formatMoney(row.newPrice)}` : "NMRA maximum removed"
      : row.newPrice
        ? `${where ? `Price at ${where}` : "Price"} set to ${formatMoney(row.newPrice)}`
        : `${where} went back to the price for every branch`;
  const detail = [
    row.oldPrice ? `Was ${formatMoney(row.oldPrice)}` : null,
    row.kind === "maximum" || !row.oldPrice ? null : row.appliedToStock ? "All stock" : "New deliveries only",
    SOURCES[row.source] ?? null,
  ].filter(Boolean).join(" · ");
  return { what, detail, kind: "price" };
}

/** What happened to a product, newest first. Price changes come from their own history. */
export function activityLines(history: AuditHistoryItem[], changes: PriceChange[]): ActivityLine[] {
  return [
    ...history
      // Prices have their own history, and an adjustment is already there as the stock it moved.
      .filter((item) => changes.length === 0 || item.eventName !== "product.price_changed")
      .filter((item) => !item.eventName.startsWith("inventory.adjust"))
      .map((item) => ({ id: item.id, at: item.createdAt, who: item.actor?.fullName ?? "PharmaCeylon", ...auditLine(item) })),
    ...changes.map((row) => ({ id: row.id, at: row.createdAt, who: row.changedBy ?? "PharmaCeylon", ...priceLine(row) })),
  ].sort((a, b) => b.at.localeCompare(a.at));
}
