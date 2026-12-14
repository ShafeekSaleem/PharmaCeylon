import { Feather } from "@expo/vector-icons";
import { Text, View } from "react-native";
import { makeStyles, useTheme } from "../theme";

/** The PharmaCeylon mark from the mockups: a teal rounded square, with the name beside it. */
export function Logo({ size = 40, showName = true }: { size?: number; showName?: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.row} accessibilityRole="image" accessibilityLabel="PharmaCeylon">
      <View style={[styles.mark, { width: size, height: size, borderRadius: size * 0.28 }]}>
        <Feather name="plus" size={size * 0.6} color={colors.accentInk} />
      </View>
      {showName ? <Text style={styles.name}>PharmaCeylon</Text> : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors, palette }) => ({
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  mark: {
    backgroundColor: palette.gradientStart,
    alignItems: "center",
    justifyContent: "center",
  },
  name: { fontSize: 20, fontWeight: "700", color: colors.accent },
}));
