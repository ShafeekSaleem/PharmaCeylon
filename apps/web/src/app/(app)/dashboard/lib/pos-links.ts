/**
 * W9 #71, P7 #53: the web till is gone, so no dashboard widget may open `/pos`. The shared
 * dashboard pieces (panel footers, quick actions, hero links, ticker, insights, work queue)
 * drop `/pos` links through these helpers, so a widget or a server-sent link can't bring one
 * back by accident.
 */
export function isPosHref(href: string | null | undefined): boolean {
  return !!href && (href === "/pos" || href.startsWith("/pos?") || href.startsWith("/pos/"));
}

/** The link, or `undefined` when it would open the removed web till. */
export function dashboardHref(href: string | undefined): string | undefined {
  return isPosHref(href) ? undefined : href;
}
