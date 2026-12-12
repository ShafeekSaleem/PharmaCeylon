import { APP_NAME } from "@pharmaceylon/shared";
import { StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { colors } from "../src/theme";

/** Placeholder until sign-in lands in Phase 1 of M2 #398. */
export default function Home() {
  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.container}>
        <Text style={styles.title}>{APP_NAME}</Text>
        <Text style={styles.subtitle}>
          The app for owners and managers. Sign in is coming next.
        </Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  title: {
    fontSize: 22,
    fontWeight: "600",
    color: colors.accent,
    marginBottom: 8,
  },
  subtitle: { fontSize: 14, color: colors.textMuted, textAlign: "center" },
});
