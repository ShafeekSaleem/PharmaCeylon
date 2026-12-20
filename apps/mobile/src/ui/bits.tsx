import { Feather } from "@expo/vector-icons";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Linking, Pressable, Text, View } from "react-native";
import { resolveWebBaseUrl, subscribeWebUrl, webUrl } from "../api/config";
import { shellWords as words } from "../i18n/shell.words";
import { t } from "../i18n/words";
import { makeStyles, useTheme, ON_HERO } from "../theme";
import { clockText, updatedText } from "./format";
import { PressableRow } from "./motion";

/**
 * Small pieces the Phase 2 tabs share (M2 #398): the "Updated" line, the offline banner, chips,
 * cards, and the links that open a screen on the web back office.
 */

/** The current time, ticking every `everyMs`, so "Updated 2 min ago" stays true. */
export function useNow(everyMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  return now;
}

/** "Updated 2 min ago"; `light` is the white version on Today's teal band. */
export function UpdatedLabel({ at, light = false }: { at: number; light?: boolean }) {
  const styles = useStyles();
  const now = useNow();
  if (!at) return null;
  if (!light) return <Text style={styles.updated}>{updatedText(at, now)}</Text>;
  return (
    <View style={styles.updatedRow}>
      <Feather name="refresh-cw" size={13} color={ON_HERO} />
      <Text style={[styles.updated, styles.updatedLight]}>{updatedText(at, now)}</Text>
    </View>
  );
}

/** Shown when the phone can't reach PharmaCeylon and the tab is showing its kept copy. */
export function OfflineBanner({ at }: { at: number }) {
  const styles = useStyles();
  const { tones } = useTheme();
  return (
    <View style={styles.offline} accessibilityRole="alert">
      <Feather name="wifi-off" size={18} color={tones.warnInk} />
      <Text style={styles.offlineText}>{t(words.offlineBanner, { time: clockText(at) })}</Text>
    </View>
  );
}

/** A tab with nothing kept and no connection, or another failure, with a way to try again. */
export function LoadProblem({ message, onRetry }: { message: string; onRetry: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.problem}>
      <Feather name="cloud-off" size={32} color={colors.textMuted} />
      <Text style={styles.problemText}>{message}</Text>
      <Pressable accessibilityRole="button" onPress={onRetry} style={styles.retry}>
        <Text style={styles.link}>{t(words.tryAgain)}</Text>
      </Pressable>
    </View>
  );
}

export type Tone = "warn" | "danger" | "plain";

type FeatherName = React.ComponentProps<typeof Feather>["name"];

/**
 * A small rounded label: amber for something to look at, red for late, with an optional icon.
 * `chevron` adds a ">" at the end, for a pill that opens something when tapped.
 */
export function Pill({
  tone,
  text,
  icon,
  chevron = false,
}: {
  tone: Tone;
  text: string;
  icon?: FeatherName;
  chevron?: boolean;
}) {
  const styles = useStyles();
  const { colors, tones } = useTheme();
  const ink =
    tone === "warn" ? tones.warnInk : tone === "danger" ? tones.dangerInk : colors.textMuted;
  return (
    <View style={[styles.pill, tone === "warn" && styles.warn, tone === "danger" && styles.danger]}>
      {icon ? <Feather name={icon} size={13} color={ink} /> : null}
      <Text
        style={[
          styles.pillText,
          tone === "warn" && styles.warnText,
          tone === "danger" && styles.dangerText,
        ]}
      >
        {text}
      </Text>
      {chevron ? <Feather name="chevron-right" size={13} color={ink} /> : null}
    </View>
  );
}

/** A filter chip; the picked one is filled teal. */
export function FilterChip({
  label,
  count,
  selected,
  onPress,
}: {
  label: string;
  count?: number | null;
  selected: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();
  const text = count === null || count === undefined ? label : `${label} ${count}`;
  return (
    <PressableRow
      feel="button"
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      accessibilityLabel={text}
      onPress={onPress}
      style={[styles.chip, selected && styles.chipSelected]}
    >
      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{text}</Text>
    </PressableRow>
  );
}

export function SectionTitle({ children }: { children: string }) {
  const styles = useStyles();
  return <Text style={styles.section}>{children.toUpperCase()}</Text>;
}

const readWebBase = () => resolveWebBaseUrl();

/**
 * The web back office address for a path, or `null`. It updates once the server names the web
 * address, for a build that has none of its own.
 */
export function useWebUrl(path: string | null | undefined): string | null {
  const base = useSyncExternalStore(subscribeWebUrl, readWebBase, readWebBase);
  return webUrl(path, base);
}

/**
 * "Open on the web" for a path on the web back office. Shows nothing while no web address is
 * known (the build's `EXPO_PUBLIC_WEB_URL`, or the server's `PUBLIC_WEB_URL`).
 */
export function WebLink({ path, label }: { path: string; label?: string }) {
  const styles = useStyles();
  const url = useWebUrl(path);
  if (!url) return null;
  return (
    <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(url)}>
      <Text style={styles.link}>{label ?? t(words.openOnWeb)}</Text>
    </Pressable>
  );
}

/** The grey note at the foot of a tab, with its web link when there is one. */
export function Footnote({ text, path }: { text: string; path?: string }) {
  const styles = useStyles();
  return (
    <View style={styles.footnote}>
      <Text style={styles.footnoteText}>{text}</Text>
      {path ? <WebLink path={path} /> : null}
    </View>
  );
}

/** The white (or, in dark mode, navy) card every screen uses. */
export function useCardStyle() {
  return useStyles().card;
}

const useStyles = makeStyles(({ colors, palette, tones }) => ({
  card: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 16,
  },
  updated: { fontSize: 13, color: colors.textMuted },
  updatedRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  updatedLight: { color: ON_HERO, opacity: 0.9 },
  offline: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: tones.warnBg,
    borderColor: tones.warnLine,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  offlineText: { flex: 1, fontSize: 14, color: tones.warnInk, lineHeight: 20 },
  problem: { alignItems: "center", padding: 32, gap: 12 },
  problemText: { fontSize: 15, color: colors.textMuted, textAlign: "center", lineHeight: 22 },
  retry: { minHeight: 44, justifyContent: "center", paddingHorizontal: 12 },
  link: { fontSize: 15, fontWeight: "600", color: colors.accent },
  pill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: palette.info,
  },
  warn: { backgroundColor: tones.warnBg, borderColor: tones.warnLine },
  danger: { backgroundColor: tones.dangerBg, borderColor: tones.dangerLine },
  pillText: { fontSize: 13, fontWeight: "500", color: colors.textMuted },
  warnText: { color: tones.warnInk },
  dangerText: { color: tones.dangerInk },
  chip: {
    height: 34,
    borderRadius: 17,
    paddingHorizontal: 14,
    justifyContent: "center",
    borderWidth: 1,
    borderColor: palette.field,
    backgroundColor: colors.surface,
  },
  chipSelected: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { fontSize: 14, fontWeight: "600", color: colors.text },
  chipTextSelected: { color: colors.accentInk },
  section: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.96,
    color: colors.textMuted,
    marginTop: 8,
  },
  footnote: { alignItems: "center", gap: 6, paddingVertical: 16, paddingHorizontal: 12 },
  footnoteText: { fontSize: 13, color: colors.textMuted, textAlign: "center", lineHeight: 19 },
}));
