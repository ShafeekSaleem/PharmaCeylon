import { type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  LayoutAnimation,
  Pressable,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { makeStyles } from "../theme";

/**
 * Touch feedback and motion from the Dec 15 mockups ("Touch and motion" board): a row shrinks a
 * little and darkens while pressed, a list's first rows come in one after another, and an alert
 * opens in place. Timings are the board's; everything stops when the phone asks for less motion
 * (Settings > Accessibility > Remove animations).
 */
export const MOTION = {
  /** A row or button going down and back. */
  pressMs: 120,
  /** An alert or row opening in place. */
  openMs: 220,
  /** How far a pressed row shrinks. */
  pressScale: 0.985,
  /** A pressed button. */
  buttonScale: 0.96,
  /** The first rows of a list come in this far apart... */
  staggerMs: 40,
  /** ...and only the first this many; the rest are already there. */
  staggerRows: 8,
  enterMs: 220,
} as const;

let reduceMotion = false;
const listeners = new Set<(value: boolean) => void>();
let watching = false;

function watchReduceMotion() {
  if (watching) return;
  watching = true;
  void AccessibilityInfo.isReduceMotionEnabled()
    .then((value) => setReduceMotion(value))
    .catch(() => undefined);
  AccessibilityInfo.addEventListener?.("reduceMotionChanged", setReduceMotion);
}

function setReduceMotion(value: boolean) {
  reduceMotion = value;
  for (const listener of listeners) listener(value);
}

function subscribeReduceMotion(listener: (value: boolean) => void) {
  watchReduceMotion();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** True while the phone asks for less motion. */
export function useReduceMotion(): boolean {
  return useSyncExternalStore(
    subscribeReduceMotion,
    () => reduceMotion,
    () => reduceMotion,
  );
}

/** Call just before a row opens or closes, so it grows in place instead of jumping. */
export function animateNextLayout() {
  if (reduceMotion) return;
  LayoutAnimation.configureNext(
    LayoutAnimation.create(MOTION.openMs, LayoutAnimation.Types.easeInEaseOut, "opacity"),
  );
}

type PressableRowProps = Omit<PressableProps, "style" | "children"> & {
  children: ReactNode;
  /** The row's own look, at rest. */
  style?: StyleProp<ViewStyle>;
  /** The outer box (margins, flex), which doesn't change on press. */
  containerStyle?: StyleProp<ViewStyle>;
  /** `button` shrinks more and gets no pressed fill, for pill buttons. */
  feel?: "row" | "button";
};

/**
 * A `Pressable` that answers the finger: it shrinks a little while held and, for rows, takes the
 * theme's pressed fill. Use it for every row and card that opens something.
 */
export function PressableRow({
  children,
  style,
  containerStyle,
  feel = "row",
  onPressIn,
  onPressOut,
  disabled,
  ...rest
}: PressableRowProps) {
  const styles = useStyles();
  const [scale] = useState(() => new Animated.Value(1));
  const calm = useReduceMotion();

  function to(value: number) {
    if (calm) return;
    Animated.timing(scale, {
      toValue: value,
      duration: MOTION.pressMs,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  }

  return (
    <Animated.View style={[containerStyle, { transform: [{ scale }] }]}>
      <Pressable
        {...rest}
        disabled={disabled}
        onPressIn={(event) => {
          to(feel === "button" ? MOTION.buttonScale : MOTION.pressScale);
          onPressIn?.(event);
        }}
        onPressOut={(event) => {
          to(1);
          onPressOut?.(event);
        }}
        style={({ pressed }) => [style, pressed && feel === "row" && styles.pressed]}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
}

/**
 * Fades a list row in and lifts it 6 pixels, `index` rows after the first. Rows past the first
 * few, and every row when the phone asks for less motion, are simply there.
 */
export function EnterRow({
  index,
  children,
  style,
}: {
  index: number;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  // Fixed when the row first appears, so a row never fades in twice.
  const [animate] = useState(() => index < MOTION.staggerRows && !reduceMotion);
  const [motion] = useState(() => {
    const progress = new Animated.Value(animate ? 0 : 1);
    return {
      progress,
      lift: progress.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }),
    };
  });
  useEffect(() => {
    if (!animate) return;
    const run = Animated.timing(motion.progress, {
      toValue: 1,
      duration: MOTION.enterMs,
      delay: index * MOTION.staggerMs,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    run.start();
    return () => run.stop();
    // The delay is read once, when the row first appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [animate, motion]);
  if (!animate) return <Animated.View style={style}>{children}</Animated.View>;
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: motion.progress,
          transform: [{ translateY: motion.lift }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

const useStyles = makeStyles(({ palette }) => ({
  pressed: { backgroundColor: palette.pressed },
}));
