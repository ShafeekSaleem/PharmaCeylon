import { ActivityIndicator, Text } from "react-native";
import { makeStyles, useTheme } from "../theme";
import { PressableRow } from "./motion";

type Props = {
  label: string;
  onPress: () => void;
  variant?: "primary" | "outline" | "text";
  busy?: boolean;
  disabled?: boolean;
  /** For the phone emulator test (`e2e/`), where two things on screen share the label. */
  testID?: string;
};

/**
 * The pill buttons from the mockups: filled teal, outlined, or a plain text link. A press shrinks
 * the button a little (Dec 15 "Touch and motion").
 */
export function Button({ label, onPress, variant = "primary", busy, disabled, testID }: Props) {
  const styles = useStyles();
  const { colors } = useTheme();
  const off = disabled || busy;
  return (
    <PressableRow
      feel="button"
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, busy }}
      disabled={off}
      onPress={onPress}
      testID={testID}
      style={[
        styles.base,
        variant === "primary" && styles.primary,
        variant === "outline" && styles.outline,
        variant === "text" && styles.text,
        off && styles.dim,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={variant === "primary" ? colors.accentInk : colors.accent} />
      ) : (
        <Text
          style={[styles.label, variant === "primary" ? styles.labelOnFill : styles.labelAccent]}
        >
          {label}
        </Text>
      )}
    </PressableRow>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  base: {
    minHeight: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  primary: { backgroundColor: colors.accent },
  outline: { borderWidth: 1.5, borderColor: colors.accent, backgroundColor: colors.surface },
  text: { minHeight: 44 },
  dim: { opacity: 0.6 },
  label: { fontSize: 16, fontWeight: "600" },
  labelOnFill: { color: colors.accentInk },
  labelAccent: { color: colors.accent },
}));
