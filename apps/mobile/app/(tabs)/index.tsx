import { Feather } from "@expo/vector-icons";
import { topWorkItems } from "@pharmaceylon/shared";
import { useQueries, useQuery, type UseQueryResult } from "@tanstack/react-query";
import { router, useFocusEffect, useIsFocused } from "expo-router";
import { setStatusBarStyle } from "expo-status-bar";
import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from "react-native";
import { api, connection, isNetworkError, myPermissionsQuery, useConnection } from "../../src/api";
import {
  dailyWorkQuery,
  itemBranchId,
  LIVE_REFRESH_MS,
  type TodayBranchSnapshot,
  todayBranchQuery,
  overviewVia,
  todayOverviewQuery,
  workDoneQuery,
} from "../../src/api/dashboard";
import type { TenantBranch } from "../../src/api/permissions";
import { useDecidedRecently } from "../../src/approvals/decided";
import { entityIdOf, isDecisionKind, KIND_WORDS } from "../../src/approvals/decisions";
import { t } from "../../src/i18n";
import { appWords } from "../../src/i18n/app.words";
import { visibleTabs } from "../../src/navigation/tabs";
import { useScope } from "../../src/scope";
import { makeStyles, useTheme } from "../../src/theme";
import {
  type BranchIssue,
  branchIssues,
  COUNTERS_WEB_PATH,
  issueRoute,
  salesLine,
  salesShare,
  summarizeCounters,
  type TaskCounts,
  taskCountsByBranch,
  todayTotals,
} from "../../src/today/summary";
import { todayWords as words } from "../../src/today/today.words";
import {
  useCardStyle,
  Footnote,
  LoadProblem,
  OfflineBanner,
  Pill,
  SectionTitle,
  UpdatedLabel,
  useNow,
  useWebUrl,
} from "../../src/ui/bits";
import { PressableRow } from "../../src/ui/motion";
import {
  barHeights,
  dayLabel,
  dayTitle,
  mergeTrends,
  salesTrendQuery,
  TREND_REFRESH_MS,
  type TrendPoint,
  weekChange,
  weekChangeShort,
  weekChangeText,
} from "../../src/today/trend";
import { formatMoney, greeting } from "../../src/ui/format";
import {
  targetLine,
  targetProgress,
  targetSpoken,
  type TargetProgress,
} from "../../src/today/targets";
import { categoryIcon, rowButton, startRoute, type WorkRowView } from "../../src/work/presentation";
import { HERO_OVERLAP, ScreenHeader } from "../../src/ui/ScreenHeader";
import { OwnerToolsCard } from "../../src/owner/OwnerToolsCard";
import { ownerTools } from "../../src/owner/tools";

/**
 * Today (M2 #398 Phase 2): the day's sales, counters, stock and late tasks for the branch picked
 * at the top, or for every branch the person runs. Read-only; reports and settings stay on the web.
 *
 * The new look (Dec 14 mockups): a teal band with a greeting, a 7-day sales chart in the first
 * card and icons on the figures and branches. Since 17 Dec 2026 (Daily work plan, phase 1) the
 * approvals card is replaced by "Top 3 for you": the three things on the Work list that matter
 * most to this person right now.
 */
/** How old the All branches read may be when Today comes back on screen before it reads again. */
const OVERVIEW_FRESH_MS = 15_000;

/** What the Today tab needs from each read to show when it was read and to read again. */
type LiveRead = Pick<UseQueryResult<unknown>, "data" | "error" | "dataUpdatedAt" | "refetch">;

export default function TodayScreen() {
  const cardStyle = useCardStyle();
  const styles = useStyles();
  const { colors } = useTheme();
  const { ready, overview, shownBranches, workSource, branchId, me, scopeKey } = useScope();
  const mode = overview ? "overview" : "branch";
  const now = useNow();
  const [refreshing, setRefreshing] = useState(false);
  // Only the tab on screen keeps reading every minute; the others catch up when opened.
  const focused = useIsFocused();
  const refetchInterval = focused ? LIVE_REFRESH_MS : false;
  useLightStatusBar();

  // Phase 1: "All branches" is one read for every branch; a picked branch keeps its own reads.
  // "All branches" has no picked branch (`branchId` is null), so the read goes through the
  // overview's own branch. The phone emulator test caught it waiting on `branchId` forever.
  const shownIds = shownBranches.map((branch) => branch.id);
  const via = overviewVia(workSource);
  const overviewRead = useQuery({
    ...todayOverviewQuery(api, shownIds, via ?? ""),
    enabled: ready && overview && via !== null && shownIds.length > 0,
    refetchInterval,
  });
  // A task finished on Daily work refreshes the per-branch counts there at once; the one read
  // behind "All branches" catches up when Today comes back on screen.
  const { refetch: refetchOverview, dataUpdatedAt: overviewAt } = overviewRead;
  useFocusEffect(
    useCallback(() => {
      if (overview && overviewAt > 0 && Date.now() - overviewAt > OVERVIEW_FRESH_MS) {
        void refetchOverview();
      }
    }, [overview, overviewAt, refetchOverview]),
  );
  const branchQueries = useQueries({
    queries: (overview ? [] : shownBranches).map((branch) => ({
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

  const trendQueries = useQueries({
    queries: shownBranches.map((branch) => ({
      ...salesTrendQuery(api, branch.id),
      enabled: ready,
      refetchInterval: focused ? TREND_REFRESH_MS : (false as const),
    })),
  });
  const trend = mergeTrends(trendQueries.map((query) => query.data));
  // The chart's first read is still on its way: keep its place so the card doesn't open without
  // the chart and then grow (Dec 17).
  const trendLoading = trend === null && trendQueries.some((query) => query.isPending);

  const permissions = useQuery({ ...myPermissionsQuery(api, branchId), enabled: ready });
  const tabs = visibleTabs(permissions.data?.keys ?? []);
  const tools = ownerTools({
    keys: permissions.data?.keys ?? [],
    roles: (me?.branchRoles ?? []).map((entry) => entry.role),
  });
  const doneQueries = useQueries({
    queries: (overview ? [] : shownBranches).map((branch) => ({
      ...workDoneQuery(api, branch.id),
      enabled: ready,
      refetchInterval,
    })),
  });
  const doneToday = overview
    ? Object.values(overviewRead.data?.done ?? {}).reduce((sum, count) => sum + count, 0)
    : doneQueries.reduce((sum, query) => sum + (query.data?.count ?? 0), 0);
  // A decision made on this phone leaves the Top 3 at once, before the next read confirms it.
  const decided = useDecidedRecently();
  const decidedIds = new Set(decided.map((entry) => entry.entityId));
  const workItems = (work.data?.items ?? []).filter(
    (item) => !(isDecisionKind(item.kind) && decidedIds.has(entityIdOf(item.id))),
  );
  const top = topWorkItems(workItems, {
    now,
    timeZone: work.data?.timezone,
    viewerId: me?.id ?? null,
  });

  const figureQueries: LiveRead[] = overview ? [overviewRead] : branchQueries;
  const queries: LiveRead[] = [...figureQueries, work];
  const loaded = queries.filter((query) => query.data !== undefined);
  // Phase 0: the banner shows as soon as the phone knows it can't reach the server.
  const unreachable = useConnection(connection) === "offline";
  const offline = unreachable || queries.some((query) => isNetworkError(query.error));
  const oldest = loaded.length ? Math.min(...loaded.map((query) => query.dataUpdatedAt)) : 0;
  const firstError = figureQueries.find((query) => query.error)?.error;
  const nothingYet = figureQueries.every((query) => query.data === undefined);

  const snapshots: (TodayBranchSnapshot | undefined)[] = overview
    ? shownBranches.map((branch) =>
        overviewRead.data?.snapshots.find((snapshot) => snapshot.branchId === branch.id),
      )
    : branchQueries.map((query) => query.data);
  const totals = todayTotals(snapshots, shownBranches.length, now);
  const targets = targetProgress(snapshots);
  const tasks = taskCountsByBranch(work.data, branchId);

  async function refresh() {
    setRefreshing(true);
    await Promise.allSettled(
      [...queries, ...trendQueries, ...doneQueries].map((query) => query.refetch()),
    );
    setRefreshing(false);
  }

  return (
    <View style={styles.root}>
      <ScreenHeader
        hero
        title={greeting(me?.fullName)}
        status={oldest ? <UpdatedLabel at={oldest} light /> : null}
      />
      <ScrollView
        style={styles.scroll}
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
          <View style={cardStyle}>
            <LoadProblem
              message={
                firstError instanceof Error && firstError.message
                  ? firstError.message
                  : t(words.loadFailed)
              }
              onRetry={() => void refresh()}
            />
          </View>
        ) : (
          <>
            <SalesCard
              key={scopeKey}
              totals={totals}
              overview={overview}
              anySales={snapshots.some((snapshot) => snapshot?.sales)}
              trend={trend}
              trendLoading={trendLoading}
              targets={targets}
            />

            {work.data ? (
              <TopThreeCard
                rows={top}
                open={work.data.total}
                done={doneToday}
                showBranch={overview}
                onOpen={(row) => {
                  const button = rowButton(row.item, row.view);
                  if (button?.go === "decide") {
                    router.push({
                      pathname: "/decide",
                      params: {
                        kind: row.item.kind,
                        id: entityIdOf(row.item.id),
                        branch: itemBranchId(
                          row.item,
                          workSource ?? { kind: "branch", branchId: "" },
                        ),
                        ...(row.item.requester?.name ? { who: row.item.requester.name } : {}),
                      },
                    });
                  } else if (button?.go === "start") {
                    // Phase 3b: a suggestion opens its form, filled in.
                    const route = startRoute(
                      row.item,
                      itemBranchId(row.item, workSource ?? { kind: "branch", branchId: "" }),
                    );
                    if (route) router.push(route);
                    else router.navigate("/daily-work");
                  } else {
                    router.navigate("/daily-work");
                  }
                }}
              />
            ) : null}

            <SectionTitle>{t(overview ? words.branches : words.thisBranch)}</SectionTitle>
            {shownBranches.map((branch, index) => (
              <BranchCard
                key={branch.id}
                branch={branch}
                snapshot={snapshots[index]}
                tasks={tasks.get(branch.id)}
                dayTotal={totals.total}
                overview={overview}
                now={now}
                tabs={tabs}
              />
            ))}

            <OwnerToolsCard tools={tools} />
          </>
        )}

        <Footnote text={t(words.webFootnote)} path="/dashboard" />
      </ScrollView>
    </View>
  );
}

/** White status bar icons over the teal band while Today is in front. */
function useLightStatusBar() {
  const { scheme } = useTheme();
  useFocusEffect(
    useCallback(() => {
      setStatusBarStyle("light");
      return () => setStatusBarStyle(scheme === "dark" ? "light" : "dark");
    }, [scheme]),
  );
}

type FeatherName = React.ComponentProps<typeof Feather>["name"];

function SalesCard({
  totals,
  overview,
  anySales,
  trend,
  trendLoading,
  targets,
}: {
  totals: ReturnType<typeof todayTotals>;
  overview: boolean;
  anySales: boolean;
  /** The last 7 days, or `null` when this person can't see sales trends. */
  trend: TrendPoint[] | null;
  /** The chart hasn't been read yet; its place is kept with grey bars. */
  trendLoading: boolean;
  /** Progress to the day's and month's targets; empty when no target is set. */
  targets: TargetProgress[];
}) {
  const cardStyle = useCardStyle();
  const styles = useStyles();
  const { colors, palette, tones } = useTheme();
  // A past day picked on the chart; `null` shows today.
  const [picked, setPicked] = useState<number | null>(null);
  const points = trend && trend.length ? trend : null;
  const pastDay = points && picked !== null && picked < points.length - 1 ? points[picked] : null;
  const change = points ? weekChange(points) : null;
  const short = change !== null ? weekChangeShort(change) : null;
  const heights = points ? barHeights(points) : [];
  const weekTotal = points ? points.reduce((sum, point) => sum + point.value, 0) : 0;

  return (
    <View style={[cardStyle, styles.salesCard]}>
      <View style={styles.salesTop}>
        <Feather name="trending-up" size={18} color={colors.accent} />
        <Text style={styles.cardLabel}>
          {pastDay ? t(words.salesOn, { date: dayTitle(pastDay.date) }) : t(words.salesToday)}
        </Text>
        {/* The 7-day change is about the week, so it shows beside "Sales today" only. Short
            words and a wrapping row keep it whole on a small phone or with large text (Dec 17). */}
        {change !== null && short && !pastDay ? (
          <View
            style={[styles.change, change < 0 && styles.changeDown]}
            accessible
            accessibilityLabel={t(words.lastSevenDays, { value: weekChangeText(change) })}
          >
            {short.direction !== "same" ? (
              <Feather
                name={short.direction === "up" ? "arrow-up-right" : "arrow-down-right"}
                size={12}
                color={change < 0 ? tones.warnInk : palette.success}
              />
            ) : null}
            <Text style={[styles.changeText, change < 0 && styles.changeTextDown]}>
              {short.text}
            </Text>
          </View>
        ) : null}
      </View>

      {pastDay ? (
        <>
          <Text style={styles.bigNumber}>{formatMoney(pastDay.value)}</Text>
          <Text style={styles.muted}>
            {t(words.lastSevenDays, { value: formatMoney(weekTotal) })}
          </Text>
        </>
      ) : anySales ? (
        <>
          <Text style={styles.bigNumber}>{formatMoney(totals.total)}</Text>
          <Text style={styles.muted}>{salesLine(totals, overview)}</Text>
        </>
      ) : (
        <Text style={styles.muted}>{t(words.noSalesForRole)}</Text>
      )}

      {points ? (
        <View accessibilityLabel={t(words.chartSpoken)}>
          <View style={styles.chart}>
            {points.map((point, index) => {
              const isLast = index === points.length - 1;
              const on = picked === null ? isLast : picked === index;
              return (
                <Pressable
                  key={point.date}
                  style={styles.barSlot}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`${isLast ? t(words.today) : dayTitle(point.date)}, ${formatMoney(point.value)}`}
                  onPress={() => setPicked(isLast ? null : index)}
                >
                  <View
                    style={[
                      styles.bar,
                      { height: `${heights[index] ?? 0}%` },
                      on ? styles.barOn : styles.barOff,
                    ]}
                  />
                </Pressable>
              );
            })}
          </View>
          <View style={styles.dayRow}>
            {points.map((point, index) => {
              const isLast = index === points.length - 1;
              const on = picked === null ? isLast : picked === index;
              return (
                <Text key={point.date} style={[styles.dayText, on && styles.dayTextOn]}>
                  {dayLabel(point.date, isLast)}
                </Text>
              );
            })}
          </View>
        </View>
      ) : trendLoading ? (
        <ChartPlaceholder />
      ) : (
        <View style={styles.divider} />
      )}

      <View style={styles.tiles}>
        <Tile icon="shopping-bag" label={t(words.salesToday)} value={String(totals.count)} />
        <Tile
          icon="credit-card"
          label={t(words.averageSale)}
          value={totals.average === null ? t(words.noSalesYet) : formatMoney(totals.average)}
        />
        <Tile
          icon="monitor"
          label={t(words.countersOpen)}
          value={
            totals.counters
              ? t(words.openOfTotal, { open: totals.counters.open, total: totals.counters.total })
              : t(words.notShown)
          }
        />
      </View>

      {targets.length ? (
        <View style={styles.targets}>
          {targets.map((bar) => (
            <TargetBar key={bar.key} bar={bar} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

/**
 * One target bar (phone phase 2): "Today" or "This month", how far along, and the target. Still,
 * with no animation, so it needs nothing for "less motion".
 */
function TargetBar({ bar }: { bar: TargetProgress }) {
  const styles = useStyles();
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={targetSpoken(bar)}>
      <View style={styles.targetTop}>
        <Text style={styles.targetLabel}>
          {bar.label}
          {bar.branches ? <Text style={styles.targetNote}> · {bar.branches}</Text> : null}
        </Text>
        <Text style={[styles.targetText, bar.reached && styles.targetTextReached]}>
          {bar.reached ? t(words.targetReachedLine, { line: targetLine(bar) }) : targetLine(bar)}
        </Text>
      </View>
      <View style={styles.track}>
        <View
          style={[styles.fill, bar.reached && styles.fillReached, { width: `${bar.fill}%` }]}
        />
      </View>
    </View>
  );
}

/** Grey bars in the chart's place while its first read is on the way, at the chart's height. */
const PLACEHOLDER_HEIGHTS = [45, 60, 38, 70, 52, 64, 80];

function ChartPlaceholder() {
  const styles = useStyles();
  return (
    <View accessible accessibilityLabel={t(words.chartLoading)}>
      <View style={styles.chart}>
        {PLACEHOLDER_HEIGHTS.map((height, index) => (
          <View key={index} style={styles.barSlot}>
            <View style={[styles.bar, styles.barWaiting, { height: `${height}%` }]} />
          </View>
        ))}
      </View>
      <View style={styles.dayRow}>
        {PLACEHOLDER_HEIGHTS.map((_, index) => (
          <Text key={index} style={styles.dayText}>
            {" "}
          </Text>
        ))}
      </View>
    </View>
  );
}

function Tile({ icon, label, value }: { icon: FeatherName; label: string; value: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.tile}>
      <Feather name={icon} size={18} color={colors.accent} />
      <Text style={styles.tileValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
        {value}
      </Text>
      <Text style={styles.tileLabel}>{label}</Text>
    </View>
  );
}

/**
 * "Top 3 for you" (17 Dec 2026): the three things on the Work list that matter most to this
 * person now, each with why it is here, and a link to the whole list.
 */
function TopThreeCard({
  rows,
  open,
  done,
  showBranch,
  onOpen,
}: {
  rows: WorkRowView[];
  open: number;
  done: number;
  showBranch: boolean;
  onOpen: (row: WorkRowView) => void;
}) {
  const cardStyle = useCardStyle();
  const styles = useStyles();
  const { colors, tones } = useTheme();
  const footer = [
    t(words.openCount, { count: open }),
    done ? t(words.doneToday, { count: done }) : "",
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <View style={[cardStyle, styles.top]}>
      <Text style={styles.topTitle}>{t(words.topTitle)}</Text>
      {rows.length === 0 ? (
        <Text style={styles.muted}>{t(words.nothingNeedsYou)}</Text>
      ) : (
        rows.map((row, index) => {
          const button = rowButton(row.item, row.view);
          const why =
            showBranch && row.item.branchName
              ? `${row.view.why} · ${row.item.branchName}`
              : row.view.why;
          const whyColor =
            row.view.tone === "late"
              ? tones.dangerInk
              : row.view.tone === "soon"
                ? tones.warnInk
                : colors.textMuted;
          return (
            <PressableRow
              key={row.item.id}
              accessibilityRole="button"
              accessibilityLabel={[row.item.title, why, button?.label].filter(Boolean).join(". ")}
              onPress={() => onOpen(row)}
              style={[styles.topRow, index > 0 && styles.topDivider]}
            >
              <Feather
                name={
                  isDecisionKind(row.item.kind)
                    ? KIND_WORDS[row.item.kind].icon
                    : categoryIcon(row.item.category)
                }
                size={18}
                color={colors.accent}
              />
              <View style={styles.topText}>
                <Text style={styles.topRowTitle} numberOfLines={1}>
                  {row.item.title}
                </Text>
                <Text style={[styles.topWhy, { color: whyColor }]} numberOfLines={1}>
                  {why}
                </Text>
              </View>
              {button ? <Text style={styles.topButton}>{button.label}</Text> : null}
            </PressableRow>
          );
        })
      )}
      <PressableRow
        feel="button"
        accessibilityRole="link"
        accessibilityLabel={t(words.seeAllWorkSpoken, { footer })}
        onPress={() => router.navigate("/daily-work")}
        style={styles.topAll}
      >
        <Text style={styles.topAllText}>{t(words.seeAllWork, { footer })}</Text>
        <Feather name="chevron-right" size={18} color={colors.accent} />
      </PressableRow>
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
  tabs,
}: {
  branch: TenantBranch;
  snapshot: TodayBranchSnapshot | undefined;
  tasks: TaskCounts | undefined;
  dayTotal: number;
  overview: boolean;
  now: number;
  tabs: readonly string[];
}) {
  const cardStyle = useCardStyle();
  const styles = useStyles();
  if (!snapshot) {
    return (
      <View style={[cardStyle, styles.branchCard]}>
        <BranchIcon />
        <View style={styles.branchBody}>
          <Text style={styles.branchName}>{branch.name}</Text>
          <Text style={styles.muted}>{t(words.notLoadedYet)}</Text>
        </View>
      </View>
    );
  }
  const counters = snapshot.counters ? summarizeCounters(snapshot.counters, now) : null;
  const issues = branchIssues(counters, snapshot.stock, tasks);
  const share = snapshot.sales ? salesShare(snapshot.sales.total, dayTotal) : 0;
  const facts = [
    snapshot.sales ? t(words.salesCount, { count: snapshot.sales.count }) : null,
    counters ? t(words.countersOpenOf, { open: counters.open, total: counters.total }) : null,
    tasks ? t(words.dailyTasks, { count: tasks.all }) : null,
  ].filter(Boolean);

  return (
    <View style={[cardStyle, styles.branchCard]}>
      <BranchIcon />
      <View style={styles.branchBody}>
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
            <Text style={styles.shareText}>{t(words.shareOfSales, { percent: share })}</Text>
          </View>
        ) : null}
        {facts.length ? <Text style={styles.muted}>{facts.join(" · ")}</Text> : null}
        {snapshot.failed.length ? (
          <Text style={styles.muted}>{t(words.someFiguresFailed)}</Text>
        ) : null}
        {issues.length ? (
          <View style={styles.chips}>
            {issues.map((issue) => (
              <IssueChip key={issue.text} issue={issue} branch={branch} tabs={tabs} />
            ))}
          </View>
        ) : null}
      </View>
    </View>
  );
}

/**
 * A chip under a branch that opens what it counts (Dec 17): low stock opens Stock on the Low (or
 * Out) chip, overdue tasks open Daily work on Overdue, each for this branch. A quiet counter opens
 * the web's Counters page when the web address is known; otherwise the chip only informs.
 */
function IssueChip({
  issue,
  branch,
  tabs,
}: {
  issue: BranchIssue;
  branch: TenantBranch;
  tabs: readonly string[];
}) {
  const route = issueRoute(issue, branch.id, tabs);
  const counterUrl = useWebUrl(issue.kind === "counter" ? COUNTERS_WEB_PATH : null);
  const opens = route !== null || counterUrl !== null;
  const pill = (
    <Pill
      tone={issue.tone}
      text={issue.text}
      icon={issue.tone === "danger" ? "clock" : "alert-triangle"}
      chevron={opens}
    />
  );
  if (!opens) return pill;
  const where = t(
    issue.kind === "stock"
      ? appWords.tabStock
      : issue.kind === "tasks"
        ? words.dailyWork
        : words.countersOnWeb,
  );
  return (
    <PressableRow
      feel="button"
      accessibilityRole={route ? "button" : "link"}
      accessibilityLabel={t(words.issueSpoken, { issue: issue.text, branch: branch.name, where })}
      onPress={() => {
        if (route) router.navigate(route);
        else if (counterUrl) void Linking.openURL(counterUrl);
      }}
    >
      {pill}
    </PressableRow>
  );
}

function BranchIcon() {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={[styles.iconBox, styles.branchIcon]}>
      <Feather name="home" size={20} color={colors.accent} />
    </View>
  );
}

const useStyles = makeStyles(({ colors, palette, tones }) => ({
  root: { flex: 1, backgroundColor: colors.canvas },
  scroll: { marginTop: -HERO_OVERLAP },
  body: { paddingHorizontal: 16, paddingBottom: 16, gap: 12 },
  loading: { marginTop: HERO_OVERLAP + 24 },
  salesCard: {
    borderRadius: 20,
    boxShadow: palette.shadow,
  },
  salesTop: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, rowGap: 6 },
  cardLabel: { fontSize: 14, fontWeight: "600", color: colors.textMuted },
  change: {
    marginLeft: "auto",
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    backgroundColor: palette.successSoft,
  },
  changeDown: { backgroundColor: tones.warnBg },
  changeText: { color: palette.success, fontSize: 12, fontWeight: "600" },
  changeTextDown: { color: tones.warnInk },
  bigNumber: { fontSize: 30, fontWeight: "700", color: colors.text, marginTop: 4 },
  muted: { fontSize: 14, color: colors.textMuted, lineHeight: 20, marginTop: 2 },
  divider: { height: 1, backgroundColor: colors.line, marginVertical: 12 },
  chart: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    height: 112,
    marginTop: 12,
    paddingBottom: 4,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  barSlot: { flex: 1, height: "100%", justifyContent: "flex-end" },
  bar: { borderTopLeftRadius: 6, borderTopRightRadius: 6, borderRadius: 3 },
  barOn: { backgroundColor: colors.accent },
  barOff: { backgroundColor: palette.chartBar },
  barWaiting: { backgroundColor: palette.info },
  dayRow: { flexDirection: "row", gap: 8, marginTop: 6, marginBottom: 12 },
  dayText: { flex: 1, textAlign: "center", fontSize: 12, color: colors.textMuted },
  dayTextOn: { color: colors.accent, fontWeight: "700" },
  tiles: { flexDirection: "row", gap: 8 },
  tile: { flex: 1, backgroundColor: palette.info, borderRadius: 12, padding: 10, gap: 4 },
  tileValue: { fontSize: 15, fontWeight: "600", color: colors.text },
  tileLabel: { fontSize: 12, color: colors.textMuted },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: palette.accentSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  top: { gap: 4, borderRadius: 20 },
  topTitle: { fontSize: 16, fontWeight: "700", color: colors.text, marginBottom: 4 },
  topRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10 },
  topDivider: { borderTopWidth: 1, borderTopColor: colors.line },
  topText: { flex: 1, gap: 2 },
  topRowTitle: { fontSize: 15, fontWeight: "600", color: colors.text },
  topWhy: { fontSize: 13, fontWeight: "600" },
  topButton: { fontSize: 14, fontWeight: "600", color: colors.accent },
  topAll: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  topAllText: { fontSize: 14, fontWeight: "600", color: colors.accent },
  branchCard: { flexDirection: "row", gap: 12, borderRadius: 20 },
  branchIcon: { width: 40, height: 40, borderRadius: 12 },
  branchBody: { flex: 1, gap: 8 },
  branchTop: { flexDirection: "row", alignItems: "baseline", gap: 12 },
  branchName: { flex: 1, fontSize: 16, fontWeight: "600", color: colors.text },
  branchTotal: { fontSize: 16, fontWeight: "600", color: colors.text },
  shareRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  track: { flex: 1, height: 6, borderRadius: 3, backgroundColor: palette.info, overflow: "hidden" },
  fill: { height: 6, borderRadius: 3, backgroundColor: colors.accent },
  shareText: { fontSize: 13, color: colors.textMuted, minWidth: 84, textAlign: "right" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  targets: { gap: 10, marginTop: 14 },
  targetTop: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    columnGap: 8,
    marginBottom: 4,
  },
  targetLabel: { fontSize: 13, fontWeight: "600", color: colors.text },
  targetNote: { fontWeight: "400", color: colors.textMuted },
  targetText: { fontSize: 13, color: colors.textMuted },
  targetTextReached: { color: palette.success, fontWeight: "600" },
  fillReached: { backgroundColor: palette.success },
}));
