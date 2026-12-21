"use client";

import { createContext, useContext, useEffect, useRef, useState, type RefObject } from "react";

/** One step of fill: the height of one Today's priorities row (Dec 20). */
export const FILL_STEP_PX = 48;
/** At most six steps, so a very tall screen doesn't stretch the chart out of shape. */
export const MAX_FILL_STEPS = 6;
/**
 * Dec 21: when the page runs a little past the window (more branches, longer notes on live data),
 * the steps go below zero and the sales chart gives back up to this much height, in smaller steps,
 * so the view still fits one screen. Today's priorities never shows fewer than its base rows.
 */
export const SHRINK_STEP_PX = 20;
export const MIN_FILL_STEPS = -2;

/** The height in px that a number of steps adds to the sales chart (less than zero shrinks it). */
export function fillPx(steps: number): number {
  return steps >= 0 ? steps * FILL_STEP_PX : steps * SHRINK_STEP_PX;
}

/** The steps for this much spare room below the page (less than zero when the page runs past). */
export function stepsForSlack(slack: number): number {
  if (slack >= 0) return Math.min(MAX_FILL_STEPS, Math.floor(slack / FILL_STEP_PX));
  return Math.max(MIN_FILL_STEPS, -Math.ceil(-slack / SHRINK_STEP_PX));
}

/**
 * How many steps of empty space sit below the dashboard on this screen (Dec 20). On a tall
 * monitor the default view used to end with a band of empty page; now Today's priorities shows
 * one more row for each step and the sales chart grows by the same height, so both columns end
 * together at the bottom of the window. The page's natural height is its rendered height minus
 * the space the steps already added, so the count settles instead of feeding on itself.
 */
export function useFillSteps(pageRef: RefObject<HTMLElement | null>, enabled: boolean): number {
  const [steps, setSteps] = useState(0);
  const applied = useRef(0);
  applied.current = steps;

  useEffect(() => {
    if (!enabled) {
      setSteps(0);
      return;
    }
    const page = pageRef.current;
    if (!page || typeof ResizeObserver === "undefined") return;
    let timer: number | undefined;
    const measure = () => {
      const main = page.closest("main");
      const below = main ? parseFloat(getComputedStyle(main).paddingBottom) || 0 : 0;
      const bottom = page.getBoundingClientRect().bottom + window.scrollY + below;
      const natural = bottom - fillPx(applied.current);
      const slack = window.innerHeight - natural;
      const next = stepsForSlack(slack);
      setSteps((previous) => (previous === next ? previous : next));
    };
    // Wait for the cards to settle (the layout measures them after each change) before measuring.
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(measure, 150);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(page);
    window.addEventListener("resize", schedule);
    schedule();
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
      window.removeEventListener("resize", schedule);
    };
  }, [enabled, pageRef]);

  return enabled ? steps : 0;
}

/** The fill steps for the dashboard below, from the page. */
export const FillStepsContext = createContext(0);
export const useFillStepsContext = () => useContext(FillStepsContext);
