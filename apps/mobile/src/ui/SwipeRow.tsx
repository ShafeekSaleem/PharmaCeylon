import { Feather } from "@expo/vector-icons";
import { type ReactNode, useRef, useState } from "react";
import { Animated, Easing, type StyleProp, Text, View, type ViewStyle } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import { makeStyles, useTheme } from "../theme";
import { buzz } from "./haptics";
import { MOTION, useReduceMotion } from "./motion";
import { swipeOffset, swipeResult, SWIPE_TRIGGER, type SwipeSide } from "./swipe";

type FeatherName = React.ComponentProps<typeof Feather>["name"];

export type SwipeAction = {
  label: string;
  icon: FeatherName;
  /** Amber for a snooze or an escalation, grey for archive or assign. */
  tone: "warn" | "plain";
  onAction: () => void;
};

/**
 * A list row that can be swiped for its quick action (Dec 15 mockups, option 3). Swiping right
 * shows `left` (snooze, escalate); swiping left shows `right` (archive, assign). Letting go past
 * the line runs it, with a short buzz. Screen readers get the same actions from the row's
 * actions menu, because a swipe is not something everyone can do.
 */
export function SwipeRow({
  left,
  right,
  enabled = true,
  children,
  style,
  testID,
}: {
  left?: SwipeAction;
  right?: SwipeAction;
  enabled?: boolean;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const styles = useStyles();
  const { colors, tones, palette } = useTheme();
  const calm = useReduceMotion();
  const [offset] = useState(() => new Animated.Value(0));
  const [showing, setShowing] = useState<SwipeSide | null>(null);
  // The last place the row was drawn, read when the finger lets go.
  const last = useRef(0);
  const passed = useRef(false);
  const sides = { left: Boolean(left), right: Boolean(right) };

  function settle(to: number, then?: () => void) {
    if (calm) {
      offset.setValue(to);
      then?.();
      return;
    }
    Animated.timing(offset, {
      toValue: to,
      duration: MOTION.openMs,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start(() => then?.());
  }

  const pan = usePanGesture({
    disableReanimated: true,
    runOnJS: true,
    enabled: enabled && (sides.left || sides.right),
    activeOffsetX: [-16, 16],
    failOffsetY: [-12, 12],
    onUpdate: (event) => {
      const next = swipeOffset(event.translationX, sides);
      last.current = next;
      offset.setValue(next);
      const side: SwipeSide | null = next > 0 ? "left" : next < 0 ? "right" : null;
      setShowing((current) => (current === side ? current : side));
      const over = Math.abs(next) >= SWIPE_TRIGGER;
      if (over && !passed.current) buzz("swipe");
      passed.current = over;
    },
    onDeactivate: (event) => {
      const result = event.canceled ? null : swipeResult(last.current, sides);
      last.current = 0;
      passed.current = false;
      settle(0, () => setShowing(null));
      if (result === "left") left?.onAction();
      if (result === "right") right?.onAction();
    },
  });

  const action = showing === "left" ? left : showing === "right" ? right : undefined;
  const ink = action?.tone === "warn" ? tones.warnInk : colors.textMuted;
  const bg = action?.tone === "warn" ? tones.warnBg : palette.info;
  const actions = [left, right].filter((item): item is SwipeAction => Boolean(item));

  return (
    <View
      style={[styles.wrap, style]}
      testID={testID}
      accessibilityActions={actions.map((item) => ({ name: item.label, label: item.label }))}
      onAccessibilityAction={(event) =>
        actions.find((item) => item.label === event.nativeEvent.actionName)?.onAction()
      }
    >
      {action ? (
        <View
          style={[
            styles.under,
            { backgroundColor: bg },
            showing === "left" ? styles.underLeft : styles.underRight,
          ]}
          importantForAccessibility="no-hide-descendants"
        >
          <Feather name={action.icon} size={18} color={ink} />
          <Text style={[styles.underText, { color: ink }]}>{action.label}</Text>
        </View>
      ) : null}
      <GestureDetector gesture={pan}>
        <Animated.View style={{ transform: [{ translateX: offset }] }}>{children}</Animated.View>
      </GestureDetector>
    </View>
  );
}

const useStyles = makeStyles(() => ({
  wrap: { overflow: "hidden" },
  under: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 20,
  },
  underLeft: { justifyContent: "flex-start" },
  underRight: { justifyContent: "flex-end" },
  underText: { fontSize: 13, fontWeight: "600" },
}));
