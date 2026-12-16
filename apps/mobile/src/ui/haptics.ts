import * as Haptics from "expo-haptics";

/**
 * A short buzz that confirms an action (Dec 15 mockups, option 3): a light tap when a swipe
 * crosses the line, a success buzz after an approval, a warning buzz after a rejection. It is
 * only a confirmation, so a phone that can't buzz (or has vibration off) simply doesn't.
 */
export type Buzz = "swipe" | "approved" | "rejected";

export function buzz(kind: Buzz): void {
  const run =
    kind === "swipe"
      ? Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
      : Haptics.notificationAsync(
          kind === "approved"
            ? Haptics.NotificationFeedbackType.Success
            : Haptics.NotificationFeedbackType.Warning,
        );
  void Promise.resolve(run).catch(() => undefined);
}
