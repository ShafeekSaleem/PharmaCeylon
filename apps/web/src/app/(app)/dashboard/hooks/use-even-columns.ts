"use client";

import { useEffect, type RefObject } from "react";
import { EVEN_ROW_RATIO } from "../lib/even-rows";

/**
 * The All branches view stacks its cards in two columns, each at its own heights (Dec 20 review).
 * Where a card in one column starts level with a card in the other, and the two are close in
 * height, the shorter one grows to the taller one's height, so the pair ends on one line and the
 * next pair starts level too. A clearly shorter card keeps its own height.
 *
 * Each card is measured with the added height lifted for that one read, so the evening never
 * feeds back into the measurement.
 */
export function pairHeights(
  left: readonly number[],
  right: readonly number[],
  gap: number,
  ratio = EVEN_ROW_RATIO,
): { left: number[]; right: number[] } {
  const out = { left: [...left], right: [...right] };
  let i = 0;
  let j = 0;
  let topLeft = 0;
  let topRight = 0;
  while (i < left.length && j < right.length) {
    if (Math.abs(topLeft - topRight) < 2) {
      const tall = Math.max(left[i], right[j]);
      if (Math.min(left[i], right[j]) >= ratio * tall) {
        out.left[i] = tall;
        out.right[j] = tall;
      }
      topLeft += out.left[i] + gap;
      topRight += out.right[j] + gap;
      i += 1;
      j += 1;
    } else if (topLeft < topRight) {
      topLeft += out.left[i] + gap;
      i += 1;
    } else {
      topRight += out.right[j] + gap;
      j += 1;
    }
  }
  return out;
}

export function useEvenColumns(
  leftRef: RefObject<HTMLElement | null>,
  rightRef: RefObject<HTMLElement | null>,
  enabled: boolean,
) {
  useEffect(() => {
    const left = leftRef.current;
    const right = rightRef.current;
    if (!left || !right || typeof ResizeObserver === "undefined") return;
    const cards = (column: HTMLElement) =>
      [...column.children].filter((el): el is HTMLElement => el instanceof HTMLElement);
    const clear = () => [...cards(left), ...cards(right)].forEach((card) => (card.style.minHeight = ""));
    if (!enabled) {
      clear();
      return;
    }
    let frame = 0;
    const apply = () => {
      const columns = [cards(left), cards(right)];
      // Side by side only: one column under the other (a narrow window) has nothing to line up.
      const sideBySide =
        columns[0][0] && columns[1][0]
          ? Math.abs(columns[0][0].getBoundingClientRect().top - columns[1][0].getBoundingClientRect().top) < 2
          : false;
      const natural = columns.map((list) =>
        list.map((card) => {
          const kept = card.style.minHeight;
          card.style.minHeight = "";
          const height = card.getBoundingClientRect().height;
          card.style.minHeight = kept;
          return height;
        }),
      );
      const gap = Number.parseFloat(window.getComputedStyle(left).rowGap) || 0;
      const target = sideBySide
        ? pairHeights(natural[0], natural[1], gap)
        : { left: natural[0], right: natural[1] };
      const set = (list: HTMLElement[], want: number[], had: number[]) =>
        list.forEach((card, k) => {
          const value = want[k] > had[k] + 0.5 ? `${want[k]}px` : "";
          if (card.style.minHeight !== value) card.style.minHeight = value;
        });
      set(columns[0], target.left, natural[0]);
      set(columns[1], target.right, natural[1]);
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(apply);
    };
    const resize = new ResizeObserver(schedule);
    const watch = () => {
      resize.disconnect();
      [left, right, ...cards(left), ...cards(right)].forEach((el) => resize.observe(el));
    };
    const content = new MutationObserver(() => {
      watch();
      schedule();
    });
    content.observe(left, { childList: true, subtree: true, characterData: true });
    content.observe(right, { childList: true, subtree: true, characterData: true });
    watch();
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      content.disconnect();
      clear();
    };
  }, [leftRef, rightRef, enabled]);
}
