import { Feather } from "@expo/vector-icons";
import type { OwnerCashBranch, OwnerCashShift } from "@pharmaceylon/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { api } from "../../src/api";
import { cashByCounterQuery } from "../../src/api/cash";
import { t } from "../../src/i18n";
import { branchCashLine, shiftCashLine, shiftDifference, shiftTitle } from "../../src/owner/cash";
import { OwnerFrame } from "../../src/owner/OwnerFrame";
import { ownerWords } from "../../src/owner/owner.words";
import { useScope } from "../../src/scope";
import { makeStyles, useTheme } from "../../src/theme";
import { COUNTERS_WEB_PATH } from "../../src/today/summary";
import { LoadProblem, useCardStyle, WebLink } from "../../src/ui/bits";

const DAYS = [
  { id: "today", label: ownerWords.cashToday },
  { id: "yesterday", label: ownerWords.cashYesterday },
] as const;

/** Yesterday as `YYYY-MM-DD` on this phone's calendar. */
function yesterdayKey(now = new Date()): string {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}

/**
 * Phone plan Phase 3 item 2: cash per counter and shift, today or yesterday, for the branch
 * picked at the top (or every branch). Read only: counting and closing stay at the counter (D6).
 */
export default function CashScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { branchId, label } = useScope();
  const [day, setDay] = useState<(typeof DAYS)[number]["id"]>("today");
  const cash = useQuery(
    cashByCounterQuery(api, branchId, day === "today" ? undefined : yesterdayKey()),
  );

  return (
    <OwnerFrame
      title={t(ownerWords.toolCashTitle)}
      reference={label}
      refreshing={cash.isRefetching}
      onRefresh={() => void cash.refetch()}
      testID="owner-cash"
    >
      <View style={styles.segments} accessibilityRole="radiogroup">
        {DAYS.map((option) => {
          const on = option.id === day;
          return (
            <Pressable
              key={option.id}
              style={[styles.segment, on && styles.segmentOn]}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              onPress={() => setDay(option.id)}
            >
              <Text style={[styles.segmentText, on && styles.segmentTextOn]}>{t(option.label)}</Text>
            </Pressable>
          );
        })}
      </View>
      {cash.isPending ? (
        <ActivityIndicator color={colors.accent} />
      ) : cash.error ? (
        <LoadProblem
          message={
            cash.error instanceof Error && cash.error.message
              ? cash.error.message
              : t(ownerWords.cashLoadProblem)
          }
          onRetry={() => void cash.refetch()}
        />
      ) : cash.data.branches.length === 0 ? (
        <Text style={styles.muted}>{t(ownerWords.cashNoCounters)}</Text>
      ) : (
        <>
          {cash.data.branches.map((branch) => (
            <BranchCash key={branch.branchId} branch={branch} />
          ))}
          <Text style={styles.muted}>{t(ownerWords.cashFootnote)}</Text>
          <WebLink path={COUNTERS_WEB_PATH} label={t(ownerWords.cashWebLink)} />
        </>
      )}
    </OwnerFrame>
  );
}

function BranchCash({ branch }: { branch: OwnerCashBranch }) {
  const styles = useStyles();
  const card = useCardStyle();
  return (
    <View style={[card, styles.branch]}>
      <Text style={styles.branchName}>{branch.name}</Text>
      <Text style={styles.muted}>{branchCashLine(branch)}</Text>
      {branch.counters.map((counter) => (
        <View key={counter.counterId} style={styles.counter}>
          <Text style={styles.counterName}>{counter.counterName}</Text>
          {counter.shifts.map((shift) => (
            <ShiftRow key={shift.shiftId} shift={shift} />
          ))}
        </View>
      ))}
    </View>
  );
}

function ShiftRow({ shift }: { shift: OwnerCashShift }) {
  const styles = useStyles();
  const { colors, tones } = useTheme();
  const difference = shiftDifference(shift);
  const ink =
    difference.tone === "short"
      ? tones.dangerInk
      : difference.tone === "over"
        ? tones.warnInk
        : colors.textMuted;
  return (
    <View style={styles.shift}>
      <Feather
        name={shift.closedAt ? "lock" : "unlock"}
        size={16}
        color={colors.textMuted}
        style={styles.shiftIcon}
      />
      <View style={styles.grow}>
        <Text style={styles.shiftTitle} numberOfLines={1}>
          {shiftTitle(shift)}
        </Text>
        <Text style={styles.line}>{shiftCashLine(shift)}</Text>
        <Text style={[styles.line, styles.difference, { color: ink }]}>
          {difference.text}
          {shift.assisted ? ` · ${t(ownerWords.cashClosedByManager)}` : ""}
        </Text>
        {shift.note ? <Text style={styles.note}>“{shift.note}”</Text> : null}
      </View>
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
  branch: { gap: 4 },
  branchName: { fontSize: 17, fontWeight: "700", color: colors.text },
  counter: { marginTop: 10, gap: 6 },
  counterName: { fontSize: 14, fontWeight: "700", color: colors.text },
  shift: { flexDirection: "row", gap: 10, paddingVertical: 4 },
  shiftIcon: { marginTop: 2 },
  grow: { flex: 1 },
  shiftTitle: { fontSize: 14, fontWeight: "600", color: colors.text },
  line: { fontSize: 13, color: colors.textMuted, lineHeight: 18 },
  difference: { fontWeight: "600" },
  note: { fontSize: 13, color: colors.textMuted, fontStyle: "italic" },
  muted: { fontSize: 13, color: colors.textMuted, lineHeight: 18 },
}));
