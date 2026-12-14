import { Feather } from "@expo/vector-icons";
import { Text, View } from "react-native";
import { makeStyles, useTheme } from "../theme";
import { ScreenHeader } from "./ScreenHeader";

type Props = {
  title: string;
  icon: React.ComponentProps<typeof Feather>["name"];
  message: string;
};

/** A tab whose content comes in a later phase of M2 #398. */
export function ComingSoon({ title, icon, message }: Props) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.root}>
      <ScreenHeader title={title} />
      <View style={styles.body}>
        <Feather name={icon} size={36} color={colors.textMuted} />
        <Text style={styles.message}>{message}</Text>
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  root: { flex: 1, backgroundColor: colors.canvas },
  body: { flex: 1, alignItems: "center", justifyContent: "center", padding: 32, gap: 12 },
  message: { fontSize: 15, color: colors.textMuted, textAlign: "center", lineHeight: 22 },
}));
