import type { Feather } from "@expo/vector-icons";
import { formatDayMonth, formatDisplayDate } from "@pharmaceylon/shared";
import type {
  ProductStockResponse,
  StockBatch,
  StockChip,
  StockListRow,
  StockProduct,
} from "../api/stock";
import { localDateWords } from "../i18n/dates";
import { t } from "../i18n/words";
import { formatMoney } from "../ui/format";
import { stockWords as words } from "./stock.words";

type FeatherName = React.ComponentProps<typeof Feather>["name"];

export type StockTone = "danger" | "warn" | "ok";

/**
 * The words for a count of a product: "tablets", "1 bottle", "units" when it has no unit. A unit
 * saved on the product stays as it was typed; "units" is in the phone's language.
 */
export function unitWord(unit: string | null | undefined, count: number): string {
  const word = (unit ?? "").trim().toLowerCase();
  if (!word || word === "each" || word === "unit" || word === "units") {
    return t(words.unit, { count });
  }
  if (count === 1 || /s$|^(ml|l|g|mg|mcg|kg)$/.test(word)) return word;
  return `${word}s`;
}

/** The second line of a product row: "Tablet · 500 mg · 10 x 10". */
export function productLine(product: StockProduct): string {
  return [product.dosageForm, product.strength, product.packLabel]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" · ");
}

/** The icon at the start of a product row, by its form. */
export function formIcon(dosageForm: string | null | undefined): FeatherName {
  const form = (dosageForm ?? "").toLowerCase();
  if (/syrup|suspension|solution|liquid|drop|elixir|mixture/.test(form)) return "droplet";
  if (/inhal|spray|nebul/.test(form)) return "wind";
  if (/cream|ointment|gel|lotion/.test(form)) return "layers";
  if (/inject|vial|ampoule/.test(form)) return "thermometer";
  return "package";
}

/**
 * The small label under a product: out of stock in red, low with its reorder level in amber,
 * a batch near expiry in amber, otherwise in stock in green.
 */
export function stockTag(
  row: Pick<StockListRow, "stockStatus" | "nearExpiryBatchCount" | "nextExpiry"> & {
    product: Pick<StockProduct, "reorderLevel">;
  },
  timeZone?: string,
): { tone: StockTone; text: string } {
  if (row.stockStatus === "out") return { tone: "danger", text: t(words.outOfStock) };
  if (row.stockStatus === "low") {
    return {
      tone: "warn",
      text: t(words.lowReorderAt, { level: formatAmountWhole(row.product.reorderLevel) }),
    };
  }
  if (row.nearExpiryBatchCount > 0 && row.nextExpiry) {
    return {
      tone: "warn",
      text: t(words.expiresDate, {
        date: localDateWords(formatDayMonth(row.nextExpiry, { timeZone })),
      }),
    };
  }
  return { tone: "ok", text: t(words.inStock) };
}

function formatAmountWhole(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

/** "Also at Galle Fort 140 · Kandy 60": the two branches with the most to sell, or nothing. */
export function elsewhereText(others: StockListRow["otherBranches"]): string | null {
  const withStock = others.filter((branch) => branch.available > 0).slice(0, 2);
  if (!withStock.length) return null;
  return t(words.alsoAt, {
    branches: withStock
      .map((branch) => `${branch.name} ${formatAmountWhole(branch.available)}`)
      .join(" · "),
  });
}

/** The number on the right of a row: what can be sold now. */
export function quantityText(available: number): string {
  return formatAmountWhole(available);
}

/** "No products match “amox”." or the chip's own empty message. */
export function emptyStockText(chip: StockChip, q: string): string {
  const text = q.trim();
  if (text) return t(words.noMatch, { text });
  switch (chip) {
    case "low":
      return t(words.emptyLow);
    case "out":
      return t(words.emptyOut);
    case "expiring":
      return t(words.emptyExpiring);
    default:
      return t(words.emptyAll);
  }
}

/**
 * The line between Previous and Next: "31–60 of 1,284". `null` when everything fits on one page.
 * `skip` is where the page starts and `shown` how many rows it holds.
 */
export function pageRangeText(skip: number, shown: number, total: number): string | null {
  if (total <= shown && skip === 0) return null;
  if (shown === 0) return t(words.rangeNone, { total: formatAmountWhole(total) });
  const first = formatAmountWhole(skip + 1);
  const last = formatAmountWhole(skip + shown);
  return t(words.range, { first, last, total: formatAmountWhole(total) });
}

/** The detail sheet's subtitle: "Tablet · 500 mg · 10 x 10 · Prescription". */
export function sheetSubtitle(product: StockProduct): string {
  return [
    productLine(product),
    product.genericName && product.genericName !== product.name ? product.genericName : null,
    product.isControlled
      ? t(words.controlled)
      : product.requiresPrescription
        ? t(words.prescription)
        : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Units held back from sale here: quarantined, promised to a transfer, or expired. */
export function heldUnits(totals: ProductStockResponse["totals"]): number {
  return Math.max(0, totals.onHand - totals.available);
}

/**
 * The coloured note in the sheet: none left (and who has some), how far under the reorder level,
 * or the batch to sell first. `null` when there is nothing to say.
 */
export function stockNote(
  data: Pick<ProductStockResponse, "stockStatus" | "totals" | "batches" | "otherBranches"> & {
    product: Pick<StockProduct, "reorderLevel" | "unit">;
  },
  timeZone?: string,
): { tone: "danger" | "warn"; text: string } | null {
  const best = data.otherBranches
    .filter((branch) => branch.available > 0)
    .sort((a, b) => b.available - a.available)[0];
  const unit = (count: number) => unitWord(data.product.unit, count);
  if (data.stockStatus === "out") {
    return {
      tone: "danger",
      text: best
        ? t(words.noneLeftThere, { branch: best.name, count: formatAmountWhole(best.available) })
        : t(words.noneLeftAnywhere),
    };
  }
  if (data.stockStatus === "low") {
    const gap = Math.max(0, data.product.reorderLevel - data.totals.available);
    return {
      tone: "warn",
      text: t(words.underReorder, {
        gap: formatAmountWhole(gap),
        level: formatAmountWhole(data.product.reorderLevel),
      }),
    };
  }
  const soon = data.batches.find((batch) => batch.nearExpiry && batch.availableQty > 0);
  if (soon) {
    return {
      tone: "warn",
      text: t(words.sellFirst, {
        count: formatAmountWhole(soon.availableQty),
        unit: unit(soon.availableQty),
        batch: soon.batchNo,
        date: localDateWords(formatDisplayDate(soon.expiryDate, { timeZone })),
      }),
    };
  }
  return null;
}

/** One batch's row in the sheet. */
export function batchRow(batch: StockBatch, timeZone?: string) {
  const price = Number(batch.sellingPrice);
  const status = batch.expired
    ? t(words.batchExpired)
    : batch.isQuarantined
      ? t(words.batchHeld)
      : batch.needsExpiryReview
        ? t(words.batchCheckExpiry)
        : null;
  return {
    no: batch.batchNo,
    expiry: localDateWords(formatDisplayDate(batch.expiryDate, { timeZone })),
    soon: batch.nearExpiry || batch.expired,
    qty: formatAmountWhole(batch.qtyOnHand),
    price: Number.isFinite(price) ? formatMoney(price) : null,
    status,
  };
}

/** "Galle Fort · 140", or "Kandy · none". */
export function otherBranchLabel(branch: { name: string; available: number }): string {
  const count = branch.available > 0 ? formatAmountWhole(branch.available) : t(words.branchNone);
  return `${branch.name} · ${count}`;
}

/** The order other branches show in: most to sell first, then by name. */
export function sortOtherBranches<T extends { name: string; available: number }>(
  branches: readonly T[],
): T[] {
  return [...branches].sort((a, b) => b.available - a.available || a.name.localeCompare(b.name));
}
