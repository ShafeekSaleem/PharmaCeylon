/**
 * Dec 21: every dashboard link opens its page already narrowed to what the card or insight was
 * about. Two things the card can't always say on its own are added here: which scope a report
 * opens in (this branch, or every branch from the All branches view), and the report range that
 * matches the card's own period.
 */
export type DashboardView = "branch" | "branches";

/** The range a report opens with, for a card period. Reports offer 7, 30 and 90 days. */
export function reportDaysFor(period: string | number): 7 | 30 | 90 {
  if (typeof period === "number") return period <= 7 ? 7 : period <= 30 ? 30 : 90;
  if (/90/.test(period)) return 90;
  return /month|30|14/i.test(period) ? 30 : 7;
}

function split(href: string): { path: string; params: URLSearchParams; hash: string } {
  const [beforeHash, hash = ""] = href.split("#");
  const [path, query = ""] = beforeHash!.split("?");
  return { path: path!, params: new URLSearchParams(query), hash };
}

function join({ path, params, hash }: { path: string; params: URLSearchParams; hash: string }): string {
  const query = params.toString();
  return `${path}${query ? `?${query}` : ""}${hash ? `#${hash}` : ""}`;
}

/** Adds the parameters a link leaves out; ones the link already sets are kept as they are. */
export function withParams(href: string, extra: Record<string, string | number | undefined>): string {
  const parts = split(href);
  for (const [key, value] of Object.entries(extra)) {
    if (value === undefined || value === "" || parts.params.has(key)) continue;
    parts.params.set(key, String(value));
  }
  return join(parts);
}

/**
 * A report opens in the same scope as the dashboard view the link sits on: the current branch
 * from the branch view, every branch from All branches. Other pages already follow the branch in
 * the top bar.
 */
export function scopedHref(href: string, view: DashboardView | null): string {
  if (!view || !href.startsWith("/reports")) return href;
  return withParams(href, { scope: view === "branches" ? "tenant" : "branch" });
}

/** The first day a card period covers, as YYYY-MM-DD, for pages that filter by date. */
export function periodStart(period: "today" | "week" | "month", today: string): string {
  if (period === "today") return today;
  if (period === "month") return `${today.slice(0, 8)}01`;
  const [y, m, d] = today.split("-").map(Number);
  const start = new Date(Date.UTC(y!, m! - 1, d! - 6));
  return start.toISOString().slice(0, 10);
}
