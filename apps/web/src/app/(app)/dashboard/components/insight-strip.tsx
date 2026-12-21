"use client";

import { useLayoutEffect, useRef, useState, type ReactElement } from "react";
import Link from "next/link";
import type { WidgetInsight, WidgetInsightTone, WidgetInsightWidget } from "@pharmaceylon/shared";
import {
  IconAlertTriangle,
  IconCheckCircle,
  IconChevronLeft,
  IconChevronRight,
  IconInfo,
} from "@/components/icons";
import { useScopedHref, useWidgetInsights } from "../hooks/use-widget-insights";
import { dashboardHref } from "../lib/pos-links";
import css from "./insight-strip.module.css";

function BulbIcon() {
  return (
    <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z" />
    </svg>
  );
}

const TONE_ICON: Record<WidgetInsightTone, () => ReactElement> = {
  risk: () => <IconAlertTriangle size={16} aria-hidden />,
  attention: BulbIcon,
  info: () => <IconInfo size={16} aria-hidden />,
  good: () => <IconCheckCircle size={16} aria-hidden />,
};

const TONE_LABEL: Record<WidgetInsightTone, string> = {
  risk: "Needs action",
  attention: "Worth a look",
  info: "Worth knowing",
  good: "Good news",
};

/** A link, or plain text where the page lives on the counter (dashboardHref drops those). */
function ActionLink({ insight, className }: { insight: WidgetInsight; className: string }) {
  const scoped = useScopedHref();
  const raw = dashboardHref(insight.action.href);
  if (!raw) return null;
  const href = scoped(raw);
  return (
    <Link href={href} className={className}>
      {insight.action.label}
    </Link>
  );
}

/**
 * Widget insights (Dec 20, 2026): the strip at the bottom of a dashboard widget. One note at a
 * time, most urgent first, with "1 of 3" to step through the rest and the note's action as a
 * capsule. The detail shows on hover. Nothing to act on means no strip at all. The three-dot menu
 * (Show all, Why, Hide for today) came out on review; those choices move to Settings later.
 */
export function InsightStrip({
  widget,
  items,
  fallback,
}: {
  /** The widget whose server notes to show, or a name for notes passed in `items`. */
  widget: WidgetInsightWidget | string;
  /** Notes the card works out itself from the figures it already shows (gallery widgets, Dec 20). */
  items?: WidgetInsight[];
  /** Notes to show when the server has none for this widget (Dec 21). */
  fallback?: WidgetInsight[];
}) {
  const loaded = useWidgetInsights(widget as WidgetInsightWidget);
  const insights = items ?? (loaded.length ? loaded : (fallback ?? []));
  const [index, setIndex] = useState(0);
  const spacer = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLElement>(null);
  const [room, setRoom] = useState<{ height: number; radius: string } | null>(null);
  const shown = insights.length > 0;

  // One look on every widget (Dec 20 review): the strip runs the card's full width and sits on
  // its very bottom edge, however tall the card is, so a card stretched to match its neighbour
  // keeps its note at the foot rather than floating above empty space. The strip is pinned to the
  // card's bottom; a spacer in the card's flow keeps room for it under the content.
  useLayoutEffect(() => {
    const card = spacer.current?.parentElement;
    const bar = strip.current;
    if (!shown || !card || !bar) return;
    const style = window.getComputedStyle(card);
    if (style.position === "static") card.style.position = "relative";
    const px = (value: string) => Number.parseFloat(value) || 0;
    const padBottom = px(style.paddingBottom);
    const radius = style.borderBottomLeftRadius;
    const measure = () => {
      const stripHeight = bar.getBoundingClientRect().height;
      // In a padded card the strip covers the bottom padding; keep a small gap above it.
      const height = Math.max(0, stripHeight - padBottom + (padBottom > 0 ? 10 : 0));
      setRoom((prev) =>
        prev && Math.abs(prev.height - height) < 0.5 && prev.radius === radius ? prev : { height, radius },
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    return () => observer.disconnect();
  }, [shown]);

  // Nothing loaded (or no provider above): no strip, and no work for the cards around it.
  if (!shown) return null;
  const position = Math.min(index, insights.length - 1);
  const current = insights[position];
  const Icon = TONE_ICON[current.tone];
  const step = (by: number) => setIndex((position + by + insights.length) % insights.length);

  return (
    <>
    <div ref={spacer} className={css.room} style={room ? { height: room.height } : undefined} aria-hidden />
    <aside
      ref={strip}
      className={`${css.strip} ${css[current.tone]}`}
      aria-label={`Insight: ${TONE_LABEL[current.tone]}`}
      data-widget-insight={widget}
      style={room ? { borderRadius: `0 0 ${room.radius} ${room.radius}` } : undefined}
    >
      <div className={css.main}>
        <span className={css.icon}>
          <Icon />
        </span>
        <p className={css.text} aria-live="polite" title={current.detail ? `${current.headline} ${current.detail}` : current.headline}>
          {current.headline}
        </p>
      </div>
      <div className={css.controls}>
        {insights.length > 1 ? (
          <div className={css.pager}>
            <button type="button" className={css.iconButton} onClick={() => step(-1)} aria-label="Previous insight">
              <IconChevronLeft size={14} aria-hidden />
            </button>
            <span className={css.count}>
              {position + 1} of {insights.length}
            </span>
            <button type="button" className={css.iconButton} onClick={() => step(1)} aria-label="Next insight">
              <IconChevronRight size={14} aria-hidden />
            </button>
          </div>
        ) : null}
        <ActionLink insight={current} className={css.action} />
      </div>
    </aside>
    </>
  );
}
