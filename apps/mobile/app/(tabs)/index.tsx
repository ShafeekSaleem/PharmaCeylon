import { useQueries, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useIsFocused } from "expo-router";
import { api, isNetworkError } from "../../src/api";
import {
  dailyWorkQuery,
  LIVE_REFRESH_MS,
  type TodayBranchSnapshot,
  todayBranchQuery,
} from "../../src/api/dashboard";
import type { TenantBranch } from "../../src/api/permissions";
import { useScope } from "../../src/scope";
import { colors, palette } from "../../src/theme";
import {
  branchIssues,
  salesLine,
  salesShare,
  summarizeCounters,
  type TaskCounts,
  taskCountsByBranch,
  todayTotals,
} from "../../src/today/summary";
import {
  cardStyle,
  Footnote,
  LoadProblem,
  OfflineBanner,
  Pill,
  SectionTitle,
  UpdatedLabel,
  useNow,
} from "../../src/ui/bits";
import { formatMoney, plural } from "../../src/ui/format";
import { ScreenHeader } from "../../src/ui/ScreenHeader";

/**
 * Today (M2 #398 Phase 2): the day's sales, counters, stock and late tasks for the branch picked
 * at the top, or for every branch the person runs. Read-only; reports and settings stay on the web.
 */
export default function TodayScreen() {
  const { ready, overview, shownBranches, workSource, branchId } = useScope();
  const mode = overview ? "overview" : "branch";
  const now = useNow();
  const [refreshing, setRefreshing] = useState(false);
  // Only the tab on screen keeps reading every minute; the others catch up when opened.
  const refetchInterval = useIsFocused() ? LIVE_REFRESH_MS : false;

  const branchQueries = useQueries({
    queries: shownBranches.map((branch) => ({
      ...todayBranchQuery(api, branch.id, mode),
      enabled: ready,
      refetchInterval,
    })),
  });
  const work = useQuery({
    ...dailyWorkQuery(api, workSource ?? { kind: "branch", branchId: "" }, "all"),
    enabled: ready && workSource !== null,
    refetchInterval,
  });

  const queries = [...branchQueries, work];
  const loaded = queries.filter((query) => query.data !== undefined);
  const offline = queries.some((query) => isNetworkError(query.error));
  const oldest = loaded.length ? Math.min(...loaded.map((query) => query.dataUpdatedAt)) : 0;
  const firstError = branchQueries.find((query) => query.error)?.error;
  const nothingYet = branchQueries.every((query) => query.data === undefined);

  const snapshots = branchQueries.map((query) => query.data);
  const totals = todayTotals(snapshots, shownBranches.length, now);
  const tasks = taskCountsByBranch(work.data, branchId);

  async function refresh() {
    setRefreshing(true);
    await Promise.allSettled(queries.map((query) => query.refetch()));
    setRefreshing(false);
  }

  return (
    <View style={styles.root}>
      <ScreenHeader title="Today" status={oldest ? <UpdatedLabel at={oldest} /> : null} />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void refresh()}
            colors={[colors.accent]}
          />
        }
      >
        {offline && oldest ? <OfflineBanner at={oldest} /> : null}

        {!ready || (nothingYet && !firstError) ? (
          <ActivityIndicator color={colors.accent} style={styles.loading} />
        ) : nothingYet ? (
          <LoadProblem
            message={
              firstError instanceof Error && firstError.message
                ? firstError.message
                : "Couldn't load today's figures."
            }
            onRetry={() => void refresh()}
          />
        ) : (
          <>
            <SalesCard
              totals={totals}
              overview={overview}
              anySales={snapshots.some((snapshot) => snapshot?.sales)}
            />

            <SectionTitle>{overview ? "Branches" : "This branch"}</SectionTitle>
            {shownBranches.map((branch, index) => (
              <BranchCard
                key={branch.id}
                branch={branch}
                snapshot={snapshots[index]}
                tasks={tasks.get(branch.id)}
                dayTotal={totals.total}
                overview={overview}
                now={now}
              />
            ))}
          </>
        )}

        <Footnote
          text="Reports, stock and settings open in the web back office."
          path="/dashboard"
        />
      </ScrollView>
    </View>
  );
}

function SalesCard({
  totals,
  overview,
  anySales,
}: {
  totals: ReturnType<typeof todayTotals>;
  overview: boolean;
  anySales: boolean;
}) {
  return (
    <View style={cardStyle}>
      <Text style={styles.cardLabel}>Sales today</Text>
      {anySales ? (
        <>
          <Text style={styles.bigNumber}>{formatMoney(totals.total)}</Text>
          <Text style={styles.muted}>{salesLine(totals, overview)}</Text>
        </>
      ) : (
        <Text style={styles.muted}>Your role doesn&apos;t show sales here.</Text>
      )}
      <View style={styles.divider} />
      <View style={styles.grid}>
        <View style={styles.cell}>
          <Text style={styles.cellLabel}>Average sale</Text>
          <Text style={styles.cellValue}>
            {totals.average === null ? "No sales yet" : formatMoney(totals.average)}
          </Text>
        </View>
        <View style={styles.cell}>
          <Text style={styles.cellLabel}>Counters open</Text>
          <Text style={styles.cellValue}>
            {totals.counters ? `${totals.counters.open} of ${totals.counters.total}` : "Not shown"}
          </Text>
        </View>
      </View>
    </View>
  );
}

function BranchCard({
  branch,
  snapshot,
  tasks,
  dayTotal,
  overview,
  now,
}: {
  branch: TenantBranch;
  snapshot: TodayBranchSnapshot | undefined;
  tasks: TaskCounts | undefined;
  dayTotal: number;
  overview: boolean;
  now: number;
}) {
  if (!snapshot) {
    return (
      <View style={cardStyle}>
        <Text style={styles.branchName}>{branch.name}</Text>
        <Text style={styles.muted}>Not loaded yet.</Text>
      </View>
    );
  }
  const counters = snapshot.counters ? summarizeCounters(snapshot.counters, now) : null;
  const issues = branchIssues(counters, snapshot.stock, tasks);
  const share = snapshot.sales ? salesShare(snapshot.sales.total, dayTotal) : 0;
  const facts = [
    snapshot.sales ? plural(snapshot.sales.count, "sale") : null,
    counters ? `${counters.open} of ${counters.total} counters open` : null,
    tasks ? plural(tasks.all, "daily task") : null,
  ].filter(Boolean);

  return (
    <View style={[cardStyle, styles.branchCard]}>
      <View style={styles.branchTop}>
        <Text style={styles.branchName} numberOfLines={1}>
          {branch.name}
        </Text>
        {snapshot.sales ? (
          <Text style={styles.branchTotal}>{formatMoney(snapshot.sales.total)}</Text>
        ) : null}
      </View>
      {overview && snapshot.sales ? (
        <View style={styles.shareRow}>
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${share}%` }]} />
          </View>
          <Text style={styles.shareText}>{share}% of sales</Text>
        </View>
      ) : null}
      {facts.length ? <Text style={styles.muted}>{facts.join(" · ")}</Text> : null}
      {snapshot.failed.length ? (
        <Text style={styles.muted}>Some figures couldn&apos;t load. Pull down to try again.</Text>
      ) : null}
      {issues.length ? (
        <View style={styles.chips}>
          {issues.map((issue) => (
            <Pill key={issue.text} tone={issue.tone} text={issue.text} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  body: { padding: 16, gap: 12 },
  loading: { marginTop: 48 },
  cardLabel: { fontSize: 14, fontWeight: "600", color: colors.textMuted },
  bigNumber: { fontSize: 30, fontWeight: "700", color: colors.text, marginTop: 4 },
  muted: { fontSize: 14, color: colors.textMuted, lineHeight: 20, marginTop: 2 },
  divider: { height: 1, backgroundColor: colors.line, marginVertical: 12 },
  grid: { flexDirection: "row", gap: 12 },
  cell: { flex: 1 },
  cellLabel: { fontSize: 13, color: colors.textMuted },
  cellValue: { fontSize: 17, fontWeight: "600", color: colors.text, marginTop: 2 },
  branchCard: { gap: 8 },
  branchTop: { flexDirection: "row", alignItems: "baseline", gap: 12 },
  branchName: { flex: 1, fontSize: 16, fontWeight: "600", color: colors.text },
  branchTotal: { fontSize: 16, fontWeight: "600", color: colors.text },
  shareRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  track: { flex: 1, height: 6, borderRadius: 3, backgroundColor: palette.info, overflow: "hidden" },
  fill: { height: 6, borderRadius: 3, backgroundColor: colors.accent },
  shareText: { fontSize: 13, color: colors.textMuted, minWidth: 84, textAlign: "right" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
});
