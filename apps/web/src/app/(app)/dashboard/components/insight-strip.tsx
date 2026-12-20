"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactElement } from "react";
import Link from "next/link";
import type { WidgetInsight, WidgetInsightTone, WidgetInsightWidget } from "@pharmaceylon/shared";
import {
  IconAlertTriangle,
  IconCheckCircle,
  IconChevronLeft,
  IconChevronRight,
  IconInfo,
  IconMoreHorizontal,
} from "@/components/icons";
import { useAuth } from "@/lib/use-auth";
import { useWidgetInsights } from "../hooks/use-widget-insights";
import { dashboardHref } from "../lib/pos-links";
import css from "./insight-strip.module.css";

const HIDDEN_KEY = "pc.widget-insights.hidden";

/** Today in the browser's own calendar, as YYYY-MM-DD. */
function todayKey(): string {
  return new Date().toLocaleDateString("en-CA");
}

type Hidden = { user: string; day: string; ids: string[] };

function readHidden(user: string): string[] {
  try {
    const saved = JSON.parse(window.localStorage.getItem(HIDDEN_KEY) ?? "null") as Hidden | null;
    return saved && saved.user === user && saved.day === todayKey() ? saved.ids : [];
  } catch {
    return [];
  }
}

/** "Hide for today" is per person and per day: it lapses at midnight and never follows anyone else. */
export function useHiddenInsights() {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  const [hidden, setHidden] = useState<string[]>([]);
  useEffect(() => {
    setHidden(userId ? readHidden(userId) : []);
  }, [userId]);
  const hide = useCallback(
    (id: string) => {
      const ids = [...new Set([...readHidden(userId), id])];
      setHidden(ids);
      try {
        window.localStorage.setItem(HIDDEN_KEY, JSON.stringify({ user: userId, day: todayKey(), ids }));
      } catch {
        // Private browsing: it stays hidden until the page reloads.
      }
    },
    [userId],
  );
  return { hidden, hide };
}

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
 * time, most urgent first, with "1 of 3" to step through the rest and a menu for Show all,
 * Hide for today and Why am I seeing this. Nothing to act on means no strip at all.
 */
/** The notes a person will actually see: loaded, and not hidden for today. */
export function useVisibleWidgetInsights(widget: WidgetInsightWidget): WidgetInsight[] {
  const all = useWidgetInsights(widget);
  const { hidden } = useHiddenInsights();
  return useMemo(() => all.filter((item) => !hidden.includes(item.id)), [all, hidden]);
}

export function InsightStrip({
  widget,
  box = false,
}: {
  widget: WidgetInsightWidget;
  /** In a card with its own padding: a tinted box under the content, not a bar on the edge. */
  box?: boolean;
}) {
  const all = useWidgetInsights(widget);
  // Nothing loaded (or no provider above): no strip, and no work for the cards around it.
  if (all.length === 0) return null;
  return <InsightStripBody widget={widget} all={all} box={box} />;
}

function InsightStripBody({
  widget,
  all,
  box,
}: {
  widget: WidgetInsightWidget;
  all: WidgetInsight[];
  box: boolean;
}) {
  const { hidden, hide } = useHiddenInsights();
  const insights = useMemo(() => all.filter((item) => !hidden.includes(item.id)), [all, hidden]);
  const [index, setIndex] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [panel, setPanel] = useState<"none" | "all" | "why">("none");
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !menuRef.current?.contains(event.target as Node))
        setMenuOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [menuOpen]);

  if (insights.length === 0) return null;
  const current = insights[Math.min(index, insights.length - 1)];
  const position = insights.indexOf(current);
  const Icon = TONE_ICON[current.tone];
  const step = (by: number) => {
    setIndex((position + by + insights.length) % insights.length);
    setPanel((open) => (open === "why" ? "none" : open));
  };

  return (
    <aside className={`${css.strip}${box ? ` ${css.box}` : ""} ${css[current.tone]}`} aria-label={`Insight: ${TONE_LABEL[current.tone]}`} data-widget-insight={widget}>
      <div className={css.main}>
        <span className={css.icon}>
          <Icon />
        </span>
        {/* The fact only, so the strip stays one line on a wide card; the detail is in "Why". */}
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
        <div className={css.menuWrap} ref={menuRef}>
          <button
            type="button"
            className={css.iconButton}
            aria-label="More about this insight"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-controls={menuOpen ? menuId : undefined}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <IconMoreHorizontal size={16} aria-hidden />
          </button>
          {menuOpen ? (
            <ul className={css.menu} role="menu" id={menuId}>
              {insights.length > 1 ? (
                <li role="none">
                  <button type="button" role="menuitem" onClick={() => { setPanel("all"); setMenuOpen(false); }}>
                    Show all {insights.length}
                  </button>
                </li>
              ) : null}
              <li role="none">
                <button type="button" role="menuitem" onClick={() => { setPanel("why"); setMenuOpen(false); }}>
                  Why am I seeing this?
                </button>
              </li>
              <li role="none">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    hide(current.id);
                    setMenuOpen(false);
                    setPanel("none");
                  }}
                >
                  Hide for today
                </button>
              </li>
            </ul>
          ) : null}
        </div>
        <ActionLink insight={current} className={css.action} />
      </div>
      {panel === "why" ? (
        <p className={css.why}>
          {current.detail ? `${current.detail} ` : ""}
          {current.why}{" "}
          <button type="button" className={css.textButton} onClick={() => setPanel("none")}>
            Close
          </button>
        </p>
      ) : null}
      {panel === "all" ? (
        <ul className={css.all} aria-label="All insights for this widget">
          {insights.map((item) => (
            <li key={item.id}>
              <span className={`${css.dot} ${css[item.tone]}`} aria-hidden />
              <span className={css.allText}>{item.headline}</span>
              <ActionLink insight={item} className={css.allAction} />
            </li>
          ))}
          <li>
            <button type="button" className={css.textButton} onClick={() => setPanel("none")}>
              Show one at a time
            </button>
          </li>
        </ul>
      ) : null}
    </aside>
  );
}
