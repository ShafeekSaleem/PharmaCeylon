/** How far a row must travel before letting go runs its action, in points. */
export const SWIPE_TRIGGER = 88;
/** How far past the trigger the row still follows the finger before it stops. */
export const SWIPE_LIMIT = 132;

export type SwipeSide = "left" | "right";

/**
 * Where the row sits while the finger moves: it follows the finger up to `SWIPE_LIMIT`, only
 * towards a side that has an action, and a little stiffer past the trigger.
 */
export function swipeOffset(dx: number, sides: { left: boolean; right: boolean }): number {
  // Moving right reveals the left action; moving left reveals the right one.
  if (dx > 0 && !sides.left) return 0;
  if (dx < 0 && !sides.right) return 0;
  const size = Math.abs(dx);
  const eased = size <= SWIPE_TRIGGER ? size : SWIPE_TRIGGER + (size - SWIPE_TRIGGER) * 0.4;
  return Math.sign(dx) * Math.min(SWIPE_LIMIT, eased);
}

/** Which action letting go runs, if any: the row must have passed the trigger on that side. */
export function swipeResult(
  offset: number,
  sides: { left: boolean; right: boolean },
): SwipeSide | null {
  if (offset >= SWIPE_TRIGGER && sides.left) return "left";
  if (offset <= -SWIPE_TRIGGER && sides.right) return "right";
  return null;
}
