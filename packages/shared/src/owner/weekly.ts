/**
 * Phone plan Phase 4 item 3: the weekly report (`GET /owner/weekly?week=`), one Monday to
 * Sunday week in pharmacy time. Money in LKR; sales are after refunds, as Today counts them.
 * Week keys are `YYYY-MM-DD`: the Monday the week starts, and the Sunday it ends.
 */
export type OwnerWeeklyMargin = {
  /** Sale lines' totals, less completed customer returns in the week. */
  revenue: number;
  /** The batches' cost price for those units, less the returned units' cost. */
  cost: number;
  margin: number;
  /** Margin as a share of revenue, one decimal; null when there was no revenue. */
  percent: number | null;
};

export type OwnerWeeklyBranch = {
  branchId: string;
  name: string;
  /** Sales in the week after refunds. */
  sales: number;
  /** Number of sales in the week. */
  salesCount: number;
  /** The week before, counted the same way. */
  previousSales: number;
  /** Only where the caller may see costs at this branch (`costs.view`). */
  margin: OwnerWeeklyMargin | null;
};

export type OwnerWeeklyTopSeller = {
  productId: string;
  name: string;
  /** Units sold less units returned. */
  units: number;
  revenue: number;
};

export type OwnerWeeklySlowMover = {
  productId: string;
  name: string;
  onHand: number;
  /** On-hand value at the batches' selling price. */
  value: number;
  /** The pharmacy day of its last sale at these branches, or null when it never sold there. */
  lastSoldKey: string | null;
};

export type OwnerWeekly = {
  asOf: string;
  weekStart: string;
  weekEnd: string;
  /** False while the week is still running. */
  complete: boolean;
  /** The oldest week the report goes back to (12 weeks before the current one). */
  earliestWeek: string;
  branches: OwnerWeeklyBranch[];
  /** The week's five best products by revenue after refunds, across the branches shown. */
  topSellers: OwnerWeeklyTopSeller[];
  /**
   * Up to five products on hand with no sale in the 4 weeks to `weekEnd`, by value; null when
   * none of the branches shown lets the caller see stock (`inventory.view`).
   */
  slowMovers: OwnerWeeklySlowMover[] | null;
};
