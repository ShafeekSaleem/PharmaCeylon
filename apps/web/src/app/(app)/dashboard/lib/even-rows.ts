import type { Layout } from "react-grid-layout";
import { CANVAS_MARGIN_Y, CANVAS_ROW_HEIGHT } from "./content-rows";

/**
 * Cards side by side are given one height when they're close (Dec 20 review): a card at least
 * this share of its tallest neighbour's height (85%, as asked on review) grows to match it; a clearly shorter card keeps its
 * own height, so a small card never stands mostly empty beside a big one.
 */
export const EVEN_ROW_RATIO = 0.85;

const px = (rows: number) => rows * CANVAS_ROW_HEIGHT + (rows - 1) * CANVAS_MARGIN_Y;

/** Where react-grid-layout's vertical compaction puts each card: as high as it fits, in order. */
function compactedTops(layout: Layout[]): Map<string, number> {
  const placed: Array<{ x: number; w: number; y: number; h: number }> = [];
  const tops = new Map<string, number>();
  for (const item of [...layout].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const y = placed
      .filter((p) => p.x < item.x + item.w && item.x < p.x + p.w)
      .reduce((top, p) => Math.max(top, p.y + p.h), 0);
    placed.push({ x: item.x, w: item.w, y, h: item.h });
    tops.set(item.i, y);
  }
  return tops;
}

/**
 * Returns the layout with close neighbours given the same height, and the keys of the cards that
 * were made taller than their own content. Cards that start on the same line count as a row.
 */
export function evenRowHeights(
  layout: Layout[],
  ratio = EVEN_ROW_RATIO,
  /** Each card's measured height in px, where known; the comparison uses it over the row count. */
  natural: Readonly<Record<string, number>> = {},
): { layout: Layout[]; stretched: Set<string> } {
  // Rows are taken top to bottom, and the tops are found again after each row is evened: a row
  // that grows moves the cards under it, which can bring two of them level (Dec 21: Branch
  // performance under Today's priorities, Money today under a shorter Sales card).
  let current = layout;
  const stretched = new Set<string>();
  let done = -1;
  for (;;) {
    const tops = compactedTops(current);
    const next = Math.min(...[...tops.values()].filter((top) => top > done));
    if (!Number.isFinite(next)) break;
    done = next;
    const row = current.filter((item) => tops.get(item.i) === next);
    if (row.length < 2) continue;
    const tallest = Math.max(...row.map((item) => item.h));
    const size = (item: Layout) => natural[item.i] ?? px(item.h);
    const tallestSize = Math.max(...row.map(size));
    // Three narrow cards in a row: the close ones match the tallest, a clearly smaller one keeps
    // its own height.
    // Cards on the same row count can still differ by a few px of content (272 vs 277), so
    // closeness is by measured size, and a card already at the tallest row count counts too.
    const close = row.filter((item) => size(item) >= ratio * tallestSize);
    if (close.length < 2) continue;
    const grow = new Set(close.filter((item) => item.h < tallest).map((item) => item.i));
    // The tallest card fills its cell too: a cell can be up to one row step taller than the card's
    // content, and the cards should end on the same line.
    for (const item of row) if (item.h === tallest || grow.has(item.i)) stretched.add(item.i);
    if (grow.size) current = current.map((item) => (grow.has(item.i) ? { ...item, h: tallest } : item));
  }
  return { layout: current, stretched };
}
