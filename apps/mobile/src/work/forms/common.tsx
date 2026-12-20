import { Feather } from "@expo/vector-icons";
import { router } from "expo-router";
import type { ReactNode } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { isNetworkError } from "../../api";
import { NETWORK_ERROR_MESSAGE } from "../../api/client";
import { t } from "../../i18n";
import { makeStyles, useTheme } from "../../theme";
import { Button } from "../../ui/Button";
import { dateChipLabel } from "../new-work";
import { workWords as words } from "../work.words";

/** What the "+ New" forms share: the screen frame, the done note, errors and styles. */

export function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace("/daily-work");
}

export function errorText(failure: unknown, fallback: string): string {
  if (isNetworkError(failure)) return NETWORK_ERROR_MESSAGE;
  return failure instanceof Error && failure.message ? failure.message : fallback;
}

export type Done = { text: string; approve: (() => void) | null };

/**
 * Phase 3b: what a suggestion fills in. `supplier` starts a purchase order at that supplier;
 * `request` answers another branch's stock request; `to`, `product`, `name` and `qty` send one
 * expiring product to a busier branch (from the expiry plan).
 */
export type Prefill = {
  supplier: string | null;
  request: string | null;
  to: { id: string; name: string } | null;
  product: { id: string; name: string; qty: number } | null;
};

export function dateOptions(choices: readonly { date: string; label: string }[]) {
  return choices.map((choice) => ({ value: choice.date, label: dateChipLabel(choice.label) }));
}

export const NO_DATE = "";

export function DoneNote({ done }: { done: Done }) {
  const styles = useFormStyles();
  const { palette } = useTheme();
  return (
    <View style={styles.doneBlock}>
      <View style={styles.banner} accessibilityLiveRegion="polite">
        <Feather name="check-circle" size={20} color={palette.success} />
        <Text style={[styles.bannerText, { color: palette.success }]}>{done.text}</Text>
      </View>
      {done.approve ? <Button label={t(words.approveNow)} onPress={done.approve} /> : null}
      <Button
        label={t(words.backToWork)}
        variant={done.approve ? "outline" : "primary"}
        onPress={() => router.replace("/daily-work")}
      />
    </View>
  );
}

export function Frame({
  title,
  reference = null,
  footer = null,
  children,
}: {
  title: string;
  reference?: string | null;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const styles = useFormStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t(words.back)}
          onPress={goBack}
          style={styles.back}
        >
          <Feather name="arrow-left" size={24} color={colors.text} />
        </Pressable>
        <View style={styles.headerTitles}>
          <Text style={styles.headerTitle} accessibilityRole="header" numberOfLines={1}>
            {title}
          </Text>
          {reference ? (
            <Text style={styles.reference} numberOfLines={1}>
              {reference}
            </Text>
          ) : null}
        </View>
      </View>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
      {footer ? (
        <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>{footer}</View>
      ) : null}
    </View>
  );
}

export const useFormStyles = makeStyles(({ colors, palette, tones }) => ({
  root: { flex: 1, backgroundColor: colors.canvas },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 8,
    paddingBottom: 8,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  back: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  headerTitles: { flex: 1, flexDirection: "row", alignItems: "baseline", gap: 8 },
  headerTitle: { flexShrink: 1, fontSize: 20, fontWeight: "700", color: colors.text },
  reference: { flexShrink: 1, fontSize: 14, color: colors.textMuted },
  content: { padding: 16, gap: 20, paddingBottom: 32 },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 12,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  actions: { gap: 8 },
  total: { fontSize: 15, fontWeight: "600", color: colors.text, textAlign: "center" },
  problem: { fontSize: 14, lineHeight: 20, color: tones.dangerInk },
  muted: { fontSize: 13, color: colors.textMuted, lineHeight: 18 },
  link: { fontSize: 15, fontWeight: "600", color: colors.accent },
  people: { gap: 4 },
  person: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52 },
  personText: { flex: 1, gap: 2 },
  personName: { fontSize: 15, fontWeight: "600", color: colors.text },
  dim: { opacity: 0.5 },
  more: { minHeight: 44, justifyContent: "center" },
  weekdays: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 },
  weekday: {
    minWidth: 52,
    minHeight: 44,
    paddingHorizontal: 10,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  weekdayOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  weekdayText: { fontSize: 15, fontWeight: "600", color: colors.text },
  weekdayTextOn: { color: colors.accentInk },
  doneBlock: { gap: 12 },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    backgroundColor: palette.successSoft,
    borderColor: palette.successLine,
  },
  bannerText: { flex: 1, fontSize: 15, fontWeight: "600", lineHeight: 21 },
}));
