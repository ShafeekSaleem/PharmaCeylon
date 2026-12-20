import { Feather } from "@expo/vector-icons";
import { router } from "expo-router";
import type { ReactNode } from "react";
import { Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { t } from "../i18n/words";
import { makeStyles, useTheme } from "../theme";
import { ownerWords } from "./owner.words";

/** Back to where the screen was opened from, or Today. */
export function goBackToToday() {
  if (router.canGoBack()) router.back();
  else router.navigate("/");
}

/**
 * Phone plan Phase 3: the frame every owner screen shares, a back arrow, a title, an optional
 * second line, and a scrolling body that can be pulled to read again.
 */
export function OwnerFrame({
  title,
  reference,
  refreshing,
  onRefresh,
  children,
  testID,
}: {
  title: string;
  reference?: string | null;
  refreshing?: boolean;
  onRefresh?: () => void;
  children: ReactNode;
  testID?: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.root} testID={testID}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t(ownerWords.back)}
          onPress={goBackToToday}
          style={styles.back}
        >
          <Feather name="arrow-left" size={24} color={colors.text} />
        </Pressable>
        <View style={styles.titles}>
          <Text style={styles.title} accessibilityRole="header" numberOfLines={1}>
            {title}
          </Text>
          {reference ? (
            <Text style={styles.reference} numberOfLines={1}>
              {reference}
            </Text>
          ) : null}
        </View>
      </View>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 32 }]}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={refreshing ?? false}
              onRefresh={onRefresh}
              colors={[colors.accent]}
            />
          ) : undefined
        }
      >
        {children}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  root: { flex: 1, backgroundColor: colors.canvas },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingBottom: 12,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  titles: { flex: 1 },
  title: { fontSize: 20, fontWeight: "700", color: colors.text },
  reference: { fontSize: 13, color: colors.textMuted, marginTop: 2 },
  content: { padding: 16, gap: 12 },
}));
