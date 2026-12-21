"use client";

import { Component, useEffect, useRef, type ReactNode } from "react";
import { IconGripVertical, IconX } from "@/components/icons";
import css from "../dashboard.module.css";

type BoundaryProps = { title: string; children: ReactNode };
type BoundaryState = { hasError: boolean };

/** Function components can't catch render errors — this keeps one widget's
 * crash from blanking the whole canvas. */
class WidgetErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { hasError: false };

  static getDerivedStateFromError(): BoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: unknown) {
    // eslint-disable-next-line no-console
    console.error(`Dashboard widget "${this.props.title}" crashed:`, error);
  }

  render() {
    if (this.state.hasError) {
      return <p className={css.widgetErrorState}>Couldn&apos;t load &ldquo;{this.props.title}&rdquo;.</p>;
    }
    return this.props.children;
  }
}

type Props = {
  widgetKey: string;
  title: string;
  isEditing: boolean;
  /** Shown in Customise so people know how much of the row the card takes. */
  width?: "wide" | "narrow";
  onRemove: (key: string) => void;
  /** Called with the card's natural height in px whenever it changes, so the canvas can give it
   * exactly the rows it needs (UI1 #205). */
  onHeight?: (key: string, px: number) => void;
  /** Fill the grid cell to match a taller card beside it, instead of sizing to the content. */
  stretch?: boolean;
  children: ReactNode;
};

/** Additive edit-mode chrome around an existing widget body — in view mode
 * this renders no extra markup, so the canvas looks identical to today. The
 * `rgl-drag-handle` class is a plain (non-CSS-module) selector matched by
 * DashboardCanvas's `draggableHandle` prop. */
export function WidgetFrame({
  widgetKey,
  title,
  isEditing,
  width,
  onRemove,
  onHeight,
  stretch = false,
  children,
}: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const report = useRef(onHeight);
  report.current = onHeight;

  // The frame is as tall as its content, so what this measures is the card's own height. A frame
  // stretched to match a taller neighbour (Dec 20) fills its grid cell instead, so it is measured
  // with the stretch lifted for that one read, and its content is watched for changes, because
  // the stretched frame itself no longer changes size when the content does.
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      if (!stretch) {
        report.current?.(widgetKey, el.getBoundingClientRect().height);
        return;
      }
      el.removeAttribute("data-stretch");
      const natural = el.getBoundingClientRect().height;
      el.setAttribute("data-stretch", "true");
      report.current?.(widgetKey, natural);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    // Dec 21: a stretched frame keeps its cell's height, but the card inside can still outgrow it
    // (a line that wraps, a strip that loads) with no element added or removed, and then it was
    // drawn over the card below. Watching the card itself catches that growth.
    const watched = new Set<Element>();
    const watchCards = () => {
      if (!stretch) return;
      for (const card of el.querySelectorAll(`:scope > .${css.widgetFrameBody} > *`)) {
        if (watched.has(card)) continue;
        watched.add(card);
        observer.observe(card);
      }
    };
    watchCards();
    let frame = 0;
    const content =
      stretch && typeof MutationObserver !== "undefined"
        ? new MutationObserver(() => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(() => {
              watchCards();
              measure();
            });
          })
        : null;
    content?.observe(el, { childList: true, subtree: true, characterData: true });
    measure();
    return () => {
      observer.disconnect();
      content?.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [widgetKey, stretch]);

  return (
    <div className={css.widgetFrame} ref={ref} data-stretch={stretch ? "true" : undefined}>
      {isEditing ? (
        <div className={css.widgetFrameBar}>
          <span className={`${css.widgetDragHandle} rgl-drag-handle`}>
            <IconGripVertical size={14} strokeWidth={1.75} aria-hidden />
            <span className={css.widgetFrameTitle}>{title}</span>
            {width ? (
              <span className={css.widgetFrameWidth}>
                {width === "wide" ? "Wide" : "Narrow"}
              </span>
            ) : null}
          </span>
          <button
            type="button"
            className={css.widgetRemoveBtn}
            onClick={() => onRemove(widgetKey)}
            aria-label={`Hide ${title}`}
          >
            <IconX size={13} strokeWidth={2} aria-hidden />
            Hide
          </button>
        </div>
      ) : null}
      <div className={css.widgetFrameBody}>
        <WidgetErrorBoundary title={title}>{children}</WidgetErrorBoundary>
      </div>
    </div>
  );
}
