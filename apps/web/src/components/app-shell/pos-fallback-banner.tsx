import { IconAlertTriangle } from "@/components/icons";
import css from "./pos-fallback-banner.module.css";
import { DISPLAY_LOCALE } from "@pharmaceylon/shared";

/** "6:00 PM" today, "Wed, Oct 28, 6:00 PM" on another day — whichever reads as the end. */
export function formatFallbackEnd(endsAt: string, now: Date = new Date()): string {
  const end = new Date(endsAt);
  const sameDay = end.toDateString() === now.toDateString();
  return end.toLocaleString(DISPLAY_LOCALE,
    sameDay
      ? { hour: "numeric", minute: "2-digit" }
      : { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" },
  );
}

/**
 * Shown on every page of a branch while its owner's web fallback runs (D-W1). The web till is
 * gone (P7 #53), so a fallback only lets the browser do the branch's counter stock work again.
 */
export function PosFallbackBanner({ endsAt }: { endsAt: string }) {
  return (
    <div className={css.banner} role="status">
      <span className={css.icon} aria-hidden>
        <IconAlertTriangle size={16} />
      </span>
      <p className={css.message}>
        Web fallback is on for this branch until{" "}
        <time dateTime={endsAt}>{formatFallbackEnd(endsAt)}</time>. Stock work the counters
        normally do can be done here; sales stay at the counters.
      </p>
    </div>
  );
}
