import { Feather } from "@expo/vector-icons";
import { type DailyWorkItem, type DailyWorkResponse } from "@pharmaceylon/shared";
import { useQuery } from "@tanstack/react-query";
import { router, useIsFocused, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  SectionList,
  Text,
  View,
} from "react-native";
import { api, isNetworkError } from "../../src/api";
import {
  dailyWorkQuery,
  itemBranchId,
  LIVE_REFRESH_MS,
  type WorkSource,
} from "../../src/api/dashboard";
import { useScope } from "../../src/scope";
import { makeStyles, useTheme } from "../../src/theme";
import {
  FilterChip,
  Footnote,
  LoadProblem,
  OfflineBanner,
  Pill,
  SectionTitle,
  UpdatedLabel,
} from "../../src/ui/bits";
import { initialsOf } from "../../src/ui/format";
import { EnterRow, PressableRow } from "../../src/ui/motion";
import { SwipeRow } from "../../src/ui/SwipeRow";
import { ScreenHeader } from "../../src/ui/ScreenHeader";
import {
  cardAction,
  categoryIcon,
  dueLabel,
  groupByCategory,
  ownerText,
  WORK_CHIPS,
  type WorkChipFilter,
  workSummary,
} from "../../src/work/presentation";
import { WorkItemSheet } from "../../src/work/WorkItemSheet";

type Opened = { id: string; mode: "details" | "assign" | "escalate" };

/**
 * Daily work (M2 #398 Phase 2): the same task list as the web's Daily work, for the branch picked
 * or every branch. Tasks can be assigned or escalated here; the work itself is done on the web or
 * at the counter.
 *
 * Dec 15: a summary card at the top (open, overdue, due today, approvals waiting), then each
 * category as one card of compact rows: an icon, the task and its due label, the reference and
 * details on one line, and who has it.
 */
export default function DailyWorkScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { ready, workSource, overview, branches, scopeKey } = useScope();
  const [filter, setFilter] = useState<WorkChipFilter>("all");
  const [opened, setOpened] = useState<Opened | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // A chip on Today ("2 tasks overdue" under a branch) opens this tab on that filter, and under
  // "All branches" on that branch only (Dec 17). The params are cleared once applied, so the same
  // chip tapped again opens it again.
  const params = useLocalSearchParams<{ branch?: string; filter?: string }>();
  const [onlyBranch, setOnlyBranch] = useState<string | null>(null);
  const asked =
    params.branch || params.filter ? `${params.branch ?? ""}|${params.filter ?? ""}` : "";
  const [seenAsk, setSeenAsk] = useState("");
  if (asked !== seenAsk) {
    setSeenAsk(asked);
    if (asked) {
      const wanted = WORK_CHIPS.find((chip) => chip.filter === params.filter);
      if (wanted) setFilter(wanted.filter);
      setOnlyBranch(overview && params.branch ? params.branch : null);
    }
  }
  useEffect(() => {
    if (asked) router.setParams({ branch: undefined, filter: undefined });
  }, [asked]);
  // Picking another scope at the top shows everything in it again.
  const [seenScope, setSeenScope] = useState(scopeKey);
  if (scopeKey !== seenScope) {
    setSeenScope(scopeKey);
    if (!asked) setOnlyBranch(null);
  }
  const onlyBranchName = onlyBranch
    ? (branches.find((branch) => branch.id === onlyBranch)?.name ?? "One branch")
    : null;

  const source: WorkSource = workSource ?? { kind: "branch", branchId: "" };
  const refetchInterval = useIsFocused() ? LIVE_REFRESH_MS : false;
  const work = useQuery({
    ...dailyWorkQuery(api, source, filter),
    enabled: ready && workSource !== null,
    refetchInterval,
  });
  // The counts on the chips come from the "All" list, so they don't jump while a chip loads.
  const all = useQuery({
    ...dailyWorkQuery(api, source, "all"),
    enabled: ready && workSource !== null,
  });
  const counts = (work.data ?? all.data)?.counts;

  const data = work.data;
  const offline = isNetworkError(work.error) && data !== undefined;
  const items = data
    ? onlyBranch
      ? data.items.filter((item) => itemBranchId(item, source) === onlyBranch)
      : data.items
    : [];
  const sections = groupByCategory(items);
  const openedItem = opened ? (data?.items.find((item) => item.id === opened.id) ?? null) : null;

  async function refresh() {
    setRefreshing(true);
    await Promise.allSettled([work.refetch(), all.refetch()]);
    setRefreshing(false);
  }

  const summarySource = all.data ?? data;
  const header = (
    <View style={styles.headerBlock}>
      {summarySource ? <WorkSummaryCard data={summarySource} /> : null}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chips}
      >
        {WORK_CHIPS.map((chip) => (
          <FilterChip
            key={chip.filter}
            label={chip.label}
            count={counts?.[chip.filter]}
            selected={filter === chip.filter}
            onPress={() => setFilter(chip.filter)}
          />
        ))}
      </ScrollView>
      {onlyBranchName ? (
        <View style={styles.onlyBranch}>
          <Feather name="home" size={15} color={colors.textMuted} />
          <Text style={styles.onlyBranchText} numberOfLines={1}>
            Only {onlyBranchName}
          </Text>
          <PressableRow
            feel="button"
            accessibilityRole="button"
            accessibilityLabel="Show every branch"
            onPress={() => setOnlyBranch(null)}
            style={styles.onlyBranchClear}
          >
            <Text style={styles.onlyBranchClearText}>Show all</Text>
          </PressableRow>
        </View>
      ) : null}
      {offline ? <OfflineBanner at={work.dataUpdatedAt} /> : null}
    </View>
  );

  return (
    <View style={styles.root}>
      <ScreenHeader
        title="Daily work"
        status={data ? <UpdatedLabel at={work.dataUpdatedAt} /> : null}
      />
      {!ready || (work.isPending && !work.error) ? (
        <>
          {header}
          <ActivityIndicator color={colors.accent} style={styles.loading} />
        </>
      ) : !data ? (
        <>
          {header}
          <LoadProblem
            message={
              work.error instanceof Error && work.error.message
                ? work.error.message
                : "Couldn't load Daily work."
            }
            onRetry={() => void refresh()}
          />
        </>
      ) : (
        <SectionList
          sections={sections.map((section) => ({ ...section, data: section.items }))}
          keyExtractor={(item) => item.id}
          ListHeaderComponent={header}
          contentContainerStyle={styles.list}
          stickySectionHeadersEnabled={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void refresh()}
              colors={[colors.accent]}
            />
          }
          renderSectionHeader={({ section }) => (
            <View style={styles.sectionTitle}>
              <SectionTitle>{section.title}</SectionTitle>
            </View>
          )}
          renderItem={({ item, index, section }) => (
            <EnterRow index={index}>
              <WorkRow
                item={item}
                data={data}
                showBranch={overview}
                first={index === 0}
                last={index === section.data.length - 1}
                onOpen={(mode) => setOpened({ id: item.id, mode })}
              />
            </EnterRow>
          )}
          ListEmptyComponent={<Text style={styles.empty}>Nothing here right now.</Text>}
          ListFooterComponent={<ListFooter data={data} />}
        />
      )}

      <WorkItemSheet
        item={openedItem}
        branchId={openedItem ? itemBranchId(openedItem, source) : ""}
        initialMode={opened?.mode}
        onClose={() => setOpened(null)}
      />
    </View>
  );
}

function WorkSummaryCard({ data }: { data: DailyWorkResponse }) {
  const styles = useStyles();
  const summary = workSummary(data);
  return (
    <View style={styles.summaryCard}>
      <Text style={styles.summaryCount}>
        {summary.open === 1 ? "1 task open" : `${summary.open} tasks open`}
      </Text>
      <View style={styles.summaryPills}>
        {summary.overdue > 0 ? (
          <Pill tone="danger" icon="alert-circle" text={`${summary.overdue} overdue`} />
        ) : null}
        {summary.dueToday > 0 ? (
          <Pill tone="warn" icon="clock" text={`${summary.dueToday} due today`} />
        ) : null}
        {summary.approvals > 0 ? (
          <PressableRow
            feel="button"
            accessibilityRole="link"
            accessibilityLabel={`${summary.approvals} approvals waiting. Open Approvals`}
            onPress={() => router.navigate("/approvals")}
          >
            <Pill tone="plain" icon="shield" text={`${summary.approvals} approvals`} />
          </PressableRow>
        ) : null}
        {summary.overdue + summary.dueToday + summary.approvals === 0 ? (
          <Text style={styles.metaText}>Nothing late or due today.</Text>
        ) : null}
      </View>
    </View>
  );
}

function WorkRow({
  item,
  data,
  showBranch,
  first,
  last,
  onOpen,
}: {
  item: DailyWorkItem;
  data: DailyWorkResponse;
  showBranch: boolean;
  first: boolean;
  last: boolean;
  onOpen: (mode: "details" | "assign" | "escalate") => void;
}) {
  const styles = useStyles();
  const { colors, palette } = useTheme();
  const due = dueLabel(item, data.asOf, data.timezone);
  const action = cardAction(item);
  const owner = ownerText(item);
  const line = [item.reference, item.detail].filter(Boolean).join(" · ");
  return (
    <SwipeRow
      // Swipe right to escalate, left to assign; both open the same sheet as the buttons.
      left={
        action === "escalate"
          ? { ...ESCALATE_SWIPE, onAction: () => onOpen("escalate") }
          : undefined
      }
      right={
        action === "assign" ? { ...ASSIGN_SWIPE, onAction: () => onOpen("assign") } : undefined
      }
      style={[first && styles.swipeFirst, last && styles.swipeLast]}
    >
      <PressableRow
        accessibilityRole="button"
        accessibilityLabel={`${item.title} ${item.reference}. ${due.text}. ${owner}`}
        onPress={() => onOpen("details")}
        style={[
          styles.row,
          first && styles.rowFirst,
          last && styles.rowLast,
          !first && styles.rowDivider,
        ]}
      >
        <View style={[styles.icon, { backgroundColor: palette.info }]}>
          <Feather name={categoryIcon(item.category)} size={17} color={colors.textMuted} />
        </View>
        <View style={styles.rowText}>
          <View style={styles.lineOne}>
            <Text style={styles.title} numberOfLines={1}>
              {item.title}
            </Text>
            {due.tone === "plain" ? (
              <Text style={styles.metaText}>{due.text}</Text>
            ) : (
              <Pill tone={due.tone} text={due.text} />
            )}
          </View>
          {line ? (
            <Text style={styles.detail} numberOfLines={1}>
              {line}
            </Text>
          ) : null}
          <View style={styles.lineOne}>
            <View style={styles.owner}>
              {action === "counter" ? (
                <Feather name="monitor" size={13} color={colors.textMuted} />
              ) : item.assignee ? (
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>{initialsOf(item.assignee.name)}</Text>
                </View>
              ) : null}
              <Text style={styles.metaText} numberOfLines={1}>
                {showBranch && item.branchName ? `${owner} · ${item.branchName}` : owner}
              </Text>
            </View>
            {action === "assign" || action === "escalate" ? (
              <PressableRow
                feel="button"
                accessibilityRole="button"
                onPress={() => onOpen(action)}
                style={styles.smallButton}
              >
                <Text style={styles.smallButtonText}>
                  {action === "assign" ? "Assign" : "Escalate"}
                </Text>
              </PressableRow>
            ) : null}
          </View>
        </View>
      </PressableRow>
    </SwipeRow>
  );
}

const ESCALATE_SWIPE = { label: "Escalate", icon: "arrow-up-circle", tone: "warn" } as const;
const ASSIGN_SWIPE = { label: "Assign", icon: "user-plus", tone: "plain" } as const;

function ListFooter({ data }: { data: DailyWorkResponse }) {
  const more = data.truncated || data.total > data.items.length;
  return (
    <Footnote
      text={
        more
          ? `Showing ${data.items.length} of ${data.total} tasks. The rest are in Daily work on the web.`
          : "Tasks are done on the web or at the counter. Here you can assign or escalate them, or swipe a row to do it."
      }
      path="/dashboard"
    />
  );
}

const useStyles = makeStyles(({ colors, palette }) => ({
  root: { flex: 1, backgroundColor: colors.canvas },
  headerBlock: { gap: 12, paddingBottom: 4 },
  chips: { gap: 8, paddingVertical: 2 },
  loading: { marginTop: 48 },
  list: { padding: 16, gap: 0 },
  summaryCard: {
    gap: 10,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  summaryCount: { fontSize: 18, fontWeight: "700", color: colors.text },
  summaryPills: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  sectionTitle: { paddingTop: 8, paddingBottom: 8 },
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: colors.surface,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: colors.line,
  },
  rowFirst: { borderTopWidth: 1, borderTopLeftRadius: 16, borderTopRightRadius: 16 },
  rowLast: {
    borderBottomWidth: 1,
    borderBottomLeftRadius: 16,
    borderBottomRightRadius: 16,
  },
  // The swipe wrapper clips to the same corners, so the action underneath stays inside the card.
  swipeFirst: { borderTopLeftRadius: 16, borderTopRightRadius: 16 },
  swipeLast: { borderBottomLeftRadius: 16, borderBottomRightRadius: 16, marginBottom: 4 },
  rowDivider: { borderTopWidth: 1, borderTopColor: colors.line },
  icon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  rowText: { flex: 1, gap: 3 },
  lineOne: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  title: { flex: 1, fontSize: 15, fontWeight: "600", color: colors.text },
  detail: { fontSize: 13, color: colors.textMuted, lineHeight: 18 },
  owner: { flex: 1, flexDirection: "row", alignItems: "center", gap: 6 },
  avatar: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: palette.accentSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { fontSize: 10, fontWeight: "700", color: colors.accent },
  metaText: { flexShrink: 1, fontSize: 12, color: colors.textMuted },
  smallButton: {
    minHeight: 32,
    paddingHorizontal: 14,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.accent,
    justifyContent: "center",
  },
  smallButtonText: { fontSize: 13, fontWeight: "600", color: colors.accent },
  empty: { fontSize: 15, color: colors.textMuted, textAlign: "center", paddingVertical: 32 },
  onlyBranch: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: palette.accentSoft,
  },
  onlyBranchText: { flex: 1, fontSize: 14, fontWeight: "600", color: colors.text },
  onlyBranchClear: { paddingHorizontal: 8, paddingVertical: 4 },
  onlyBranchClearText: { fontSize: 14, fontWeight: "600", color: colors.accent },
}));
