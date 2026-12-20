import { Feather } from "@expo/vector-icons";
import { OWNER_DIGEST_KINDS, type OwnerDigestBranch, type OwnerDigestKind } from "@pharmaceylon/shared";
import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { api } from "../../src/api";
import { ownerDigestQuery } from "../../src/api/digest";
import { t } from "../../src/i18n";
import {
  branchShown,
  cashLine,
  DIGEST_TABS,
  differenceLine,
  digestHeading,
  lastWeekText,
  needsYouLine,
  salesLine,
} from "../../src/owner/digest";
import { OwnerFrame } from "../../src/owner/OwnerFrame";
import { ownerWords } from "../../src/owner/owner.words";
import { makeStyles, useTheme } from "../../src/theme";
import { LoadProblem, useCardStyle } from "../../src/ui/bits";
import { PressableRow } from "../../src/ui/motion";

function param(value: string | string[] | undefined): string | undefined {
  return (Array.isArray(value) ? value[0] : value) || undefined;
}

/**
 * Phone plan Phase 3 item 1: the morning summary (yesterday) and the day-close summary (today
 * so far), for every branch where the person is the owner or a manager. A tapped summary push
 * opens it on its own day (`?kind=&date=`); the push only said it was ready (D5).
 */
export default function DigestScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ kind?: string; date?: string }>();
  const opened = param(params.kind);
  const [kind, setKind] = useState<OwnerDigestKind>(
    (OWNER_DIGEST_KINDS as readonly string[]).includes(opened ?? "")
      ? (opened as OwnerDigestKind)
      : "morning",
  );
  // The pushed day only for the kind the push was for; the other tab reads its latest day.
  const date = kind === opened ? param(params.date) : undefined;
  const digest = useQuery(ownerDigestQuery(api, kind, date));
  const running = kind === "close" && date === undefined;
  const shown = digest.data?.branches.filter(branchShown) ?? [];

  return (
    <OwnerFrame
      title={t(ownerWords.toolDigestTitle)}
      reference={digest.data ? digestHeading(digest.data) : null}
      refreshing={digest.isRefetching}
      onRefresh={() => void digest.refetch()}
      testID="owner-digest"
    >
      <View style={styles.segments} accessibilityRole="radiogroup">
        {DIGEST_TABS.map((tab) => {
          const on = tab.kind === kind;
          return (
            <Pressable
              key={tab.kind}
              style={[styles.segment, on && styles.segmentOn]}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              onPress={() => setKind(tab.kind)}
            >
              <Text style={[styles.segmentText, on && styles.segmentTextOn]}>{t(tab.label)}</Text>
            </Pressable>
          );
        })}
      </View>

      {digest.isPending ? (
        <ActivityIndicator color={colors.accent} />
      ) : digest.error ? (
        <LoadProblem
          message={
            digest.error instanceof Error && digest.error.message
              ? digest.error.message
              : t(ownerWords.digestLoadProblem)
          }
          onRetry={() => void digest.refetch()}
        />
      ) : (
        <>
          <NeedsYouCard needsYou={digest.data.needsYou} />
          {shown.length === 0 ? (
            <Text style={styles.muted}>{t(ownerWords.digestNoFigures)}</Text>
          ) : (
            shown.map((branch) => (
              <BranchSummary
                key={branch.branchId}
                branch={branch}
                lastWeekKey={digest.data.lastWeekKey}
                running={running}
              />
            ))
          )}
          <Text style={styles.muted}>{t(ownerWords.digestFootnote)}</Text>
        </>
      )}
    </OwnerFrame>
  );
}

function NeedsYouCard({ needsYou }: { needsYou: { decisions: number; alerts: number } }) {
  const styles = useStyles();
  const card = useCardStyle();
  const { colors } = useTheme();
  const nothing = needsYou.decisions === 0 && needsYou.alerts === 0;
  return (
    <PressableRow
      accessibilityRole="button"
      accessibilityLabel={t(ownerWords.digestNeedsYouLabel, { line: needsYouLine(needsYou) })}
      disabled={nothing}
      onPress={() => router.navigate(needsYou.decisions > 0 ? "/daily-work" : "/alerts")}
      style={[card, styles.needsYou]}
    >
      <Feather name="inbox" size={18} color={colors.accent} />
      <View style={styles.grow}>
        <Text style={styles.label}>{t(ownerWords.digestNeedsYouNow)}</Text>
        <Text style={styles.strong}>{needsYouLine(needsYou)}</Text>
      </View>
      {nothing ? null : <Feather name="chevron-right" size={18} color={colors.textMuted} />}
    </PressableRow>
  );
}

function BranchSummary({
  branch,
  lastWeekKey,
  running,
}: {
  branch: OwnerDigestBranch;
  lastWeekKey: string;
  running: boolean;
}) {
  const styles = useStyles();
  const card = useCardStyle();
  const compare = lastWeekText(branch.sales, branch.lastWeek, lastWeekKey, running);
  return (
    <View style={[card, styles.branch]}>
      <Text style={styles.branchName}>{branch.name}</Text>
      {branch.sales ? (
        <>
          <Text style={styles.strong}>{salesLine(branch.sales)}</Text>
          {compare ? <Text style={styles.line}>{compare}</Text> : null}
        </>
      ) : null}
      {branch.cash ? (
        <>
          <Text style={[styles.line, styles.cashTitle]}>{cashLine(branch.cash)}</Text>
          {branch.cash.differences.map((difference) => (
            <View key={difference.shiftId} style={styles.difference}>
              <Text style={styles.line}>{differenceLine(difference)}</Text>
              {difference.note ? <Text style={styles.note}>“{difference.note}”</Text> : null}
            </View>
          ))}
        </>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors, palette }) => ({
  segments: {
    flexDirection: "row",
    gap: 4,
    padding: 4,
    borderRadius: 14,
    backgroundColor: palette.info,
  },
  segment: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentOn: { backgroundColor: colors.accent },
  segmentText: { fontSize: 15, fontWeight: "600", color: colors.textMuted },
  segmentTextOn: { color: colors.accentInk },
  needsYou: { flexDirection: "row", alignItems: "center", gap: 12 },
  grow: { flex: 1 },
  label: { fontSize: 13, color: colors.textMuted },
  strong: { fontSize: 16, fontWeight: "600", color: colors.text, marginTop: 2 },
  branch: { gap: 4 },
  branchName: { fontSize: 17, fontWeight: "700", color: colors.text, marginBottom: 2 },
  line: { fontSize: 14, color: colors.textMuted, lineHeight: 20 },
  cashTitle: { marginTop: 8, color: colors.text },
  difference: { paddingLeft: 12, borderLeftWidth: 2, borderLeftColor: colors.line, marginTop: 4 },
  note: { fontSize: 13, color: colors.textMuted, fontStyle: "italic" },
  muted: { fontSize: 13, color: colors.textMuted, lineHeight: 18 },
}));
