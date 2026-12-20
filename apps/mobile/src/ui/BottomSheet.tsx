import { type ReactNode, useEffect, useState } from "react";
import {
  Animated,
  Easing,
  Modal,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { shellWords as words } from "../i18n/shell.words";
import { t } from "../i18n/words";
import { makeStyles } from "../theme";

/** How long the gray background takes to fade in. */
export const SHEET_FADE_MS = 200;
/** How long the white sheet takes to slide up. Closing takes a little less. */
export const SHEET_SLIDE_MS = 280;
const CLOSE_MS = 200;

type Props = {
  visible: boolean;
  /** Leave out to make the sheet stay until one of its own buttons is pressed. */
  onClose?: () => void;
  children: ReactNode;
};

/**
 * The white sheet over a dimmed screen from the mockups. The gray background fades in where it is
 * and only the sheet slides up from the bottom (the Modal's own slide moved both together).
 */
export function BottomSheet({ visible, onClose, children }: Props) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { height: screenHeight } = useWindowDimensions();
  const [shown, setShown] = useState(visible);
  const [sheetHeight, setSheetHeight] = useState(0);
  const [fade] = useState(() => new Animated.Value(0));
  // 0 is open, 1 is fully below the screen.
  const [drop] = useState(() => new Animated.Value(1));

  if (visible && !shown) setShown(true);

  useEffect(() => {
    if (!shown) return;
    const animation = visible
      ? Animated.parallel([
          Animated.timing(fade, {
            toValue: 1,
            duration: SHEET_FADE_MS,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(drop, {
            toValue: 0,
            duration: SHEET_SLIDE_MS,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
        ])
      : Animated.parallel([
          Animated.timing(fade, { toValue: 0, duration: CLOSE_MS, useNativeDriver: true }),
          Animated.timing(drop, {
            toValue: 1,
            duration: CLOSE_MS,
            easing: Easing.in(Easing.cubic),
            useNativeDriver: true,
          }),
        ]);
    animation.start(({ finished }) => {
      if (finished && !visible) setShown(false);
    });
    return () => animation.stop();
  }, [visible, shown, fade, drop]);

  const translateY = drop.interpolate({
    inputRange: [0, 1],
    outputRange: [0, sheetHeight || screenHeight],
  });

  return (
    <Modal
      visible={shown}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={onClose ?? (() => undefined)}
    >
      <View style={styles.root}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: fade }]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            accessibilityLabel={onClose ? t(words.close) : undefined}
            onPress={onClose}
            disabled={!onClose}
          />
        </Animated.View>
        <Animated.View
          onLayout={(event) => setSheetHeight(event.nativeEvent.layout.height)}
          style={[styles.sheet, { paddingBottom: 24 + insets.bottom, transform: [{ translateY }] }]}
        >
          <View style={styles.grip} />
          {children}
        </Animated.View>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles(({ colors, palette }) => ({
  root: { flex: 1, justifyContent: "flex-end" },
  backdrop: { backgroundColor: palette.backdrop },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 24,
    paddingTop: 12,
  },
  grip: {
    alignSelf: "center",
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.line,
    marginBottom: 16,
  },
}));
