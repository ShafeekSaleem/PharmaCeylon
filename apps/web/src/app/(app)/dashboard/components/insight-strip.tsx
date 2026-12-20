"use client";

import { useState, type ReactElement } from "react";
import Link from "next/link";
import type { WidgetInsight, WidgetInsightTone, WidgetInsightWidget } from "@pharmaceylon/shared";
import {
  IconAlertTriangle,
  IconCheckCircle,
  IconChevronLeft,
  IconChevronRight,
  IconInfo,
} from "@/components/icons";
import { useWidgetInsights } from "../hooks/use-widget-insights";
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
  const href = dashboardHref(insight.action.href);
  if (!href) return null;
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
  box = false,
}: {
  /** The widget whose server notes to show, or a name for notes passed in `items`. */
  widget: WidgetInsightWidget | string;
  /** Notes the card works out itself from the figures it already shows (gallery widgets, Dec 20). */
  items?: WidgetInsight[];
  /** In a card with its own padding: a tinted box under the content, not a bar on the edge. */
  box?: boolean;
}) {
  const loaded = useWidgetInsights(widget as WidgetInsightWidget);
  const insights = items ?? loaded;
  const [index, setIndex] = useState(0);
  // Nothing loaded (or no provider above): no strip, and no work for the cards around it.
  if (insights.length === 0) return null;
  const position = Math.min(index, insights.length - 1);
  const current = insights[position];
  const Icon = TONE_ICON[current.tone];
  const step = (by: number) => setIndex((position + by + insights.length) % insights.length);

  return (
    <aside
      className={`${css.strip}${box ? ` ${css.box}` : ""} ${css[current.tone]}`}
      aria-label={`Insight: ${TONE_LABEL[current.tone]}`}
      data-widget-insight={widget}
    >
      <div className={css.main}>
        <span className={css.icon}>
          <Icon />
        </span>
        <p className={css.text} aria-live="polite" title={current.detail || undefined}>
          <strong>{current.headline}</strong>
        </p>
      </div>
      <div className={css.controls}>
        {insights.length > 1 ? (
          <div className={css.pager}>
            <button type="button" className={css.iconButton} onClick={() => step(-1)} aria-label="Previous insight">
              <IconChevronLeft size={14} aria-hidden />
            </button>
            <span>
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
  );
}
