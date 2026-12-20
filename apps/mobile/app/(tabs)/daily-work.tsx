import { Feather } from "@expo/vector-icons";
import {
  type DailyWorkDoneEntry,
  type DailyWorkItem,
  type DailyWorkResponse,
} from "@pharmaceylon/shared";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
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
import { api, connection, isNetworkError, myPermissionsQuery, useConnection } from "../../src/api";
import {
  type DecidedEntry,
  decidedMatchTitle,
  decidedTitle,
  useDecidedRecently,
} from "../../src/approvals/decided";
import { entityIdOf, isDecisionKind, KIND_WORDS } from "../../src/approvals/decisions";
import {
  assignWork,
  dailyWorkQuery,
  isConflict,
  itemBranchId,
  LIVE_REFRESH_MS,
  type WorkSource,
  workDoneQuery,
} from "../../src/api/dashboard";
import { markWorkDone, undoWorkDone } from "../../src/api/work-todos";
import { t } from "../../src/i18n";
import { canDecide } from "../../src/navigation/tabs";
import { useBlockScreenshots } from "../../src/privacy/screen-capture";
import { useScope } from "../../src/scope";
import { makeStyles, useTheme } from "../../src/theme";
import {
  FilterChip,
  Footnote,
  LoadProblem,
  OfflineBanner,
  SectionTitle,
  UpdatedLabel,
  useNow,
} from "../../src/ui/bits";
import { clockText } from "../../src/ui/format";
import { EnterRow, PressableRow } from "../../src/ui/motion";
import { ScreenHeader } from "../../src/ui/ScreenHeader";
import {
  categoryIcon,
  groupBySection,
  rowButton,
  WORK_CHIPS,
  type WorkChipFilter,
  workCounts,
  type WorkRowView,
  undoAssignment,
  startRoute,
} from "../../src/work/presentation";
import { NewWorkMenu } from "../../src/work/NewWorkMenu";
import { type Assigned, WorkItemSheet } from "../../src/work/WorkItemSheet";
import { workWords as words } from "../../src/work/work.words";

/** How long "Assigned to Nimal · Undo" stays at the bottom of Work. */
const UNDO_MS = 5_000;

type Opened = { id: string; mode: "details" | "assign" };

/** One line in "Done today": something this phone decided, or the day's record from the API. */
type DoneLine = { key: string; title: string; detail: string; at: number; match: string };

/**
 * Work (17 Dec 2026, phase 1 of the Daily work plan): one list of what needs doing, with what
 * used to be the Approvals tab as its first part, "Needs your decision". Each row says what it
 * is, the facts that matter and why it is here now, and has one button. There are no swipes.
 * Below the list, "Done today" shows what got done.
 */
export default function DailyWorkScreen() {
  // Decision rows show amounts and names; keep them out of screenshots, as Approvals did.
  useBlockScreenshots("work");
  const styles = useStyles();
  const { colors } = useTheme();
  const { ready, workSource, overview, branches, shownBranches, branchId, scopeKey, me } =
    useScope();
  const [filter, setFilter] = useState<WorkChipFilter>("all");
  const [opened, setOpened] = useState<Opened | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [showDone, setShowDone] = useState(false);
  // Phase 3: "+ New" opens what this person may start at the branch.
  const [newOpen, setNewOpen] = useState(false);
  const now = useNow();
  const decided = useDecidedRecently();
  const queryClient = useQueryClient();
  // Phase 2: after a pick the sheet closes and "Assigned to Nimal · Undo" shows for 5 seconds.
  const [undo, setUndo] = useState<(Assigned & { branchId: string }) | null>(null);
  const [undoNote, setUndoNote] = useState<string | null>(null);
  const [undoing, setUndoing] = useState(false);
  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [undo]);
  // Phase 4: a to-do marked done leaves the list at once, with "Marked done · Undo" for 5 seconds.
  const [markedDone, setMarkedDone] = useState<ReadonlySet<string>>(new Set());
  const [doneUndo, setDoneUndo] = useState<{ itemId: string; branchId: string } | null>(null);
  useEffect(() => {
    if (!doneUndo) return;
    const timer = setTimeout(() => setDoneUndo(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [doneUndo]);
  function showAgain(itemId: string) {
    setMarkedDone((now) => {
      const next = new Set(now);
      next.delete(itemId);
      return next;
    });
  }
  useEffect(() => {
    if (!undoNote) return;
    const timer = setTimeout(() => setUndoNote(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [undoNote]);

  async function runUndo() {
    if (!undo || undoing) return;
    const { before, after, branchId: at } = undo;
    const back = undoAssignment(before, Date.now());
    setUndoing(true);
    try {
      await assignWork(api, at, after, back.assigneeId, { note: back.note, dueAt: back.dueAt });
      setUndoNote(t(words.putBack));
    } catch (failure) {
      setUndoNote(
        isConflict(failure)
          ? t(words.undoConflict)
          : t(words.undoAssignFailed),
      );
    } finally {
      setUndo(null);
      setUndoing(false);
      void queryClient.invalidateQueries({ queryKey: ["daily-work"] });
    }
  }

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
    ? (branches.find((branch) => branch.id === onlyBranch)?.name ?? t(words.oneBranch))
    : null;

  // "Needs my decision" shows only to someone who may decide something (it was the Approvals tab).
  const permissions = useQuery({ ...myPermissionsQuery(api, branchId), enabled: ready });
  const decides = canDecide(permissions.data?.keys ?? []);
  const chips = WORK_CHIPS.filter((chip) => chip.filter !== "approvals" || decides);

  const source: WorkSource = workSource ?? { kind: "branch", branchId: "" };
  const refetchInterval = useIsFocused() ? LIVE_REFRESH_MS : false;
  const work = useQuery({
    ...dailyWorkQuery(api, source, filter),
    enabled: ready && workSource !== null,
    refetchInterval,
  });
  // The counts on the chips and the summary come from the "All" list, so they don't jump while
  // a chip loads.
  const all = useQuery({
    ...dailyWorkQuery(api, source, "all"),
    enabled: ready && workSource !== null,
  });
  const doneBranchIds = overview ? shownBranches.map((branch) => branch.id) : [branchId ?? ""];
  const doneQueries = useQueries({
    queries: doneBranchIds.map((id) => ({
      ...workDoneQuery(api, id),
      enabled: ready && id !== "",
      refetchInterval,
    })),
  });

  const data = work.data;
  const unreachable = useConnection(connection) === "offline";
  const offline = (unreachable || isNetworkError(work.error)) && data !== undefined;
  const viewerId = me?.id ?? null;
  // A decision made on this phone leaves the list at once, before the next read confirms it.
  const decidedIds = new Set(decided.map((entry) => entry.entityId));
  const stillWaiting = (item: DailyWorkItem) =>
    !(isDecisionKind(item.kind) && decidedIds.has(entityIdOf(item.id))) && !markedDone.has(item.id);
  const items = (data?.items ?? []).filter(
    (item) => (!onlyBranch || itemBranchId(item, source) === onlyBranch) && stillWaiting(item),
  );
  const groups = groupBySection(items, { now, timeZone: data?.timezone, viewerId });

  const everything = all.data ?? data;
  const allRows = groupBySection((everything?.items ?? []).filter(stillWaiting), {
    now,
    timeZone: everything?.timezone,
    viewerId,
  }).flatMap((group) => group.rows);
  const apiDone = doneQueries.flatMap((query) => query.data?.items ?? []);
  const doneLines = mergeDone(decided, apiDone);
  const apiDoneCount = doneQueries.reduce((sum, query) => sum + (query.data?.count ?? 0), 0);
  // The API's count, plus decisions made here that its record doesn't show yet.
  const doneCount = apiDoneCount + Math.max(0, doneLines.length - apiDone.length);
  const summary = workCounts(allRows, doneCount);
  const openedItem = opened ? (data?.items.find((item) => item.id === opened.id) ?? null) : null;

  async function refresh() {
    setRefreshing(true);
    await Promise.allSettled([
      work.refetch(),
      all.refetch(),
      ...doneQueries.map((query) => query.refetch()),
    ]);
    setRefreshing(false);
  }

  function press(row: WorkRowView) {
    const button = rowButton(row.item, row.view);
    if (button?.go === "decide") {
      router.push({
        pathname: "/decide",
        params: {
          kind: row.item.kind,
          id: entityIdOf(row.item.id),
          branch: itemBranchId(row.item, source),
          ...(row.item.requester?.name ? { who: row.item.requester.name } : {}),
        },
      });
      return;
    }
    // Phase 3b: a suggestion's row opens its sheet (with "Not now" or "Decline"); its button starts.
    setOpened({ id: row.item.id, mode: button?.go === "assign" ? "assign" : "details" });
  }

  function start(item: DailyWorkItem) {
    const route = startRoute(item, itemBranchId(item, source));
    if (!route) return;
    setOpened(null);
    router.push(route);
  }

  async function markDone(item: DailyWorkItem) {
    const at = itemBranchId(item, source);
    setOpened(null);
    setUndo(null);
    setDoneUndo(null);
    setUndoNote(null);
    setMarkedDone((now) => new Set(now).add(item.id));
    try {
      await markWorkDone(api, at, item.id);
      setDoneUndo({ itemId: item.id, branchId: at });
    } catch (failure) {
      if (isConflict(failure)) {
        setUndoNote(t(words.doneConflict));
      } else {
        showAgain(item.id);
        setUndoNote(
          isNetworkError(failure)
            ? t(words.doneOffline)
            : t(words.doneFailed),
        );
      }
    } finally {
      void queryClient.invalidateQueries({ queryKey: ["daily-work"] });
    }
  }

  async function runDoneUndo() {
    if (!doneUndo || undoing) return;
    const { itemId, branchId: at } = doneUndo;
    setUndoing(true);
    try {
      await undoWorkDone(api, at, itemId);
      showAgain(itemId);
      setUndoNote(t(words.backOnList));
    } catch {
      setUndoNote(t(words.undoDoneFailed));
    } finally {
      setDoneUndo(null);
      setUndoing(false);
      void queryClient.invalidateQueries({ queryKey: ["daily-work"] });
    }
  }

  const header = (
    <View style={styles.headerBlock}>
      <View style={styles.summaryRow}>
        <Text style={styles.summary}>{everything ? summaryText(summary) : ""}</Text>
        {ready && shownBranches.length > 0 ? (
          <PressableRow
            feel="button"
            accessibilityRole="button"
            accessibilityLabel={t(words.newButton)}
            onPress={() => setNewOpen(true)}
            style={styles.newButton}
          >
            <Feather name="plus" size={18} color={colors.accentInk} />
            <Text style={styles.newButtonText}>{t(words.newButton)}</Text>
          </PressableRow>
        ) : null}
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chips}
      >
        {chips.map((chip) => (
          <FilterChip
            key={chip.filter}
            label={chip.label}
            count={everything?.counts?.[chip.filter]}
            selected={filter === chip.filter}
            onPress={() => setFilter(chip.filter)}
          />
        ))}
      </ScrollView>
      {onlyBranchName ? (
        <View style={styles.onlyBranch}>
          <Feather name="home" size={15} color={colors.textMuted} />
          <Text style={styles.onlyBranchText} numberOfLines={1}>
            {t(words.onlyBranch, { branch: onlyBranchName })}
          </Text>
          <PressableRow
            feel="button"
            accessibilityRole="button"
            accessibilityLabel={t(words.showEveryBranch)}
            onPress={() => setOnlyBranch(null)}
            style={styles.onlyBranchClear}
          >
            <Text style={styles.onlyBranchClearText}>{t(words.showAll)}</Text>
          </PressableRow>
        </View>
      ) : null}
      {offline ? <OfflineBanner at={work.dataUpdatedAt} /> : null}
    </View>
  );

  return (
    <View style={styles.root}>
      <ScreenHeader
        title={t(words.screenTitle)}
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
                : t(words.loadFailed)
            }
            onRetry={() => void refresh()}
          />
        </>
      ) : (
        <SectionList
          sections={groups.map((group) => ({ ...group, key: group.section, data: group.rows }))}
          keyExtractor={(row) => row.item.id}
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
              <SectionTitle>{`${section.title} · ${section.rows.length}`}</SectionTitle>
            </View>
          )}
          renderItem={({ item: row, index, section }) => (
            <EnterRow index={index}>
              <WorkRow
                row={row}
                showBranch={overview}
                first={index === 0}
                last={index === section.data.length - 1}
                onPress={() => press(row)}
                onStart={() => start(row.item)}
                onDone={() => void markDone(row.item)}
              />
            </EnterRow>
          )}
          ListEmptyComponent={<Text style={styles.empty}>{t(words.emptyList)}</Text>}
          ListFooterComponent={
            <View style={styles.footer}>
              <DoneToday
                lines={doneLines}
                count={doneCount}
                open={showDone}
                onToggle={() => setShowDone((shown) => !shown)}
                now={now}
              />
              <ListFooter data={data} />
            </View>
          }
        />
      )}

      <NewWorkMenu
        visible={newOpen}
        onClose={() => setNewOpen(false)}
        branches={shownBranches}
        defaultBranchId={onlyBranch ?? branchId}
      />
      <WorkItemSheet
        item={openedItem}
        branchId={openedItem ? itemBranchId(openedItem, source) : ""}
        timeZone={data?.timezone}
        initialMode={opened?.mode}
        onClose={() => setOpened(null)}
        onAssigned={(assigned) => {
          const at = itemBranchId(assigned.before, source);
          setOpened(null);
          setUndoNote(null);
          setDoneUndo(null);
          setUndo({ ...assigned, branchId: at });
        }}
        onStart={start}
        onGone={(text) => {
          setOpened(null);
          setUndo(null);
          setDoneUndo(null);
          setUndoNote(text);
        }}
        onMarkDone={(item) => void markDone(item)}
      />
      {undo || doneUndo || undoNote ? (
        <View style={styles.toast} accessibilityLiveRegion="polite">
          <Text style={styles.toastText} numberOfLines={2}>
            {undo ? undo.text : doneUndo ? t(words.markedDone) : undoNote}
          </Text>
          {undo || doneUndo ? (
            <PressableRow
              feel="button"
              accessibilityRole="button"
              accessibilityLabel={t(words.undo)}
              disabled={undoing}
              onPress={() => void (undo ? runUndo() : runDoneUndo())}
              style={styles.toastButton}
            >
              {undoing ? (
                <ActivityIndicator color={colors.accent} />
              ) : (
                <Text style={styles.toastButtonText}>{t(words.undo)}</Text>
              )}
            </PressableRow>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/** "3 to do now · 5 today · 7 done today", leaving out the parts that are zero. */
function summaryText(counts: { now: number; today: number; done: number }): string {
  const parts = [
    counts.now ? t(words.summaryNow, { count: counts.now }) : "",
    counts.today ? t(words.summaryToday, { count: counts.today }) : "",
    counts.done ? t(words.summaryDone, { count: counts.done }) : "",
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : t(words.summaryNothing);
}

/** This phone's own decisions and the API's record, newest first, without repeats. */
function mergeDone(
  decided: readonly DecidedEntry[],
  done: readonly DailyWorkDoneEntry[],
): DoneLine[] {
  const lines: DoneLine[] = [
    ...done.map((entry) => ({
      key: `done:${entry.id}`,
      title: entry.title,
      detail: [entry.reference, entry.actorName].filter(Boolean).join(" · "),
      at: Date.parse(entry.at),
      match: entry.title.toLowerCase(),
    })),
    ...decided.map((entry) => ({
      key: `decided:${entry.entityId}`,
      title: decidedTitle(entry),
      detail: entry.subject,
      at: entry.at,
      match: decidedMatchTitle(entry),
    })),
  ];
  // A decision made here shows up in the API's record a moment later; the record wins.
  const seen = new Set<string>();
  return lines
    .filter((line) => {
      const same = `${line.match}|${line.detail.split(" · ")[0]}`;
      if (seen.has(same)) return false;
      seen.add(same);
      return true;
    })
    .sort((a, b) => b.at - a.at);
}

function WorkRow({
  row,
  showBranch,
  first,
  last,
  onPress,
  onStart,
  onDone,
}: {
  row: WorkRowView;
  showBranch: boolean;
  first: boolean;
  last: boolean;
  onPress: () => void;
  /** Phase 3b: the row's "Create order", "Send" or "Review" button. */
  onStart: () => void;
  /** Phase 4: a to-do's "Mark done". */
  onDone: () => void;
}) {
  const styles = useStyles();
  const { colors, palette, tones } = useTheme();
  const { item, view } = row;
  const button = rowButton(item, view);
  const facts = view.facts.join(" · ");
  // These buttons act on their own; the others say what tapping the row does.
  const ownButton = button?.go === "start" || button?.go === "done";
  const whyColor =
    view.tone === "late"
      ? tones.dangerInk
      : view.tone === "soon"
        ? tones.warnInk
        : colors.textMuted;
  const why = showBranch && item.branchName ? `${view.why} · ${item.branchName}` : view.why;
  return (
    <PressableRow
      accessibilityRole="button"
      accessibilityLabel={[item.title, facts, why, ownButton ? null : button?.label]
        .filter(Boolean)
        .join(". ")}
      onPress={onPress}
      style={[
        styles.row,
        first && styles.rowFirst,
        last && styles.rowLast,
        !first && styles.rowDivider,
      ]}
    >
      <View style={[styles.icon, { backgroundColor: palette.info }]}>
        <Feather name={rowIcon(item)} size={17} color={colors.textMuted} />
      </View>
      <View style={styles.rowText}>
        <Text style={styles.title} numberOfLines={1}>
          {item.title}
        </Text>
        {facts ? (
          <Text style={styles.detail} numberOfLines={2}>
            {facts}
          </Text>
        ) : null}
        <Text style={[styles.why, { color: whyColor }]} numberOfLines={1}>
          {why}
        </Text>
        {view.note ? (
          <Text style={styles.note} numberOfLines={1}>
            “{view.note}”
          </Text>
        ) : null}
      </View>
      {ownButton ? (
        <PressableRow
          feel="button"
          accessibilityRole="button"
          accessibilityLabel={button.label}
          onPress={button.go === "done" ? onDone : onStart}
          style={styles.button}
        >
          <Text style={styles.buttonText}>{button.label}</Text>
        </PressableRow>
      ) : button ? (
        <View style={styles.button}>
          <Text style={styles.buttonText}>{button.label}</Text>
        </View>
      ) : null}
    </PressableRow>
  );
}

function rowIcon(item: DailyWorkItem): React.ComponentProps<typeof Feather>["name"] {
  return isDecisionKind(item.kind) ? KIND_WORDS[item.kind].icon : categoryIcon(item.category);
}

function DoneToday({
  lines,
  count,
  open,
  onToggle,
  now,
}: {
  lines: DoneLine[];
  count: number;
  open: boolean;
  onToggle: () => void;
  now: number;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  if (count === 0) return null;
  return (
    <View style={styles.done}>
      <PressableRow
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={t(open ? words.doneTodayHide : words.doneTodayShow, { count })}
        onPress={onToggle}
        style={styles.doneHeader}
      >
        <SectionTitle>{t(words.doneToday, { count })}</SectionTitle>
        <Feather name={open ? "chevron-up" : "chevron-down"} size={18} color={colors.textMuted} />
      </PressableRow>
      {open
        ? lines.map((line) => (
            <View key={line.key} style={styles.doneRow}>
              <Feather name="check-circle" size={15} color={colors.textMuted} />
              <View style={styles.rowText}>
                <Text style={styles.doneTitle} numberOfLines={1}>
                  {line.title}
                </Text>
                {line.detail ? (
                  <Text style={styles.detail} numberOfLines={1}>
                    {line.detail}
                  </Text>
                ) : null}
              </View>
              <Text style={styles.doneTime}>{clockText(line.at, now)}</Text>
            </View>
          ))
        : null}
    </View>
  );
}

function ListFooter({ data }: { data: DailyWorkResponse }) {
  const more = data.truncated || data.total > data.items.length;
  return (
    <Footnote
      text={
        more
          ? t(words.footShowing, { shown: data.items.length, total: data.total })
          : t(words.footNote)
      }
      path="/dashboard"
    />
  );
}

const useStyles = makeStyles(({ colors, palette }) => ({
  root: { flex: 1, backgroundColor: colors.canvas },
  headerBlock: { gap: 12, paddingBottom: 4 },
  summaryRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  summary: { flex: 1, fontSize: 18, fontWeight: "700", color: colors.text },
  newButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 20,
    backgroundColor: colors.accent,
  },
  newButtonText: { fontSize: 15, fontWeight: "600", color: colors.accentInk },
  chips: { gap: 8, paddingVertical: 2 },
  loading: { marginTop: 48 },
  list: { padding: 16, gap: 0 },
  sectionTitle: { paddingTop: 12, paddingBottom: 8 },
  row: {
    flexDirection: "row",
    alignItems: "center",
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
    marginBottom: 4,
  },
  rowDivider: { borderTopWidth: 1, borderTopColor: colors.line },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  rowText: { flex: 1, gap: 2 },
  title: { fontSize: 15, fontWeight: "600", color: colors.text },
  detail: { fontSize: 13, color: colors.textMuted, lineHeight: 18 },
  why: { fontSize: 13, fontWeight: "600" },
  note: { fontSize: 13, fontStyle: "italic", color: colors.textMuted },
  toast: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 16,
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingLeft: 16,
    paddingRight: 8,
    borderRadius: 14,
    backgroundColor: colors.text,
  },
  toastText: { flex: 1, fontSize: 15, fontWeight: "600", color: colors.surface },
  toastButton: { minHeight: 44, minWidth: 64, paddingHorizontal: 12, justifyContent: "center" },
  toastButtonText: { fontSize: 15, fontWeight: "700", color: palette.accentSoft },
  button: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: colors.accent,
    justifyContent: "center",
  },
  buttonText: { fontSize: 14, fontWeight: "600", color: colors.accent },
  empty: { fontSize: 15, color: colors.textMuted, textAlign: "center", paddingVertical: 32 },
  footer: { gap: 12, paddingTop: 8 },
  done: { gap: 6 },
  doneHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 8,
  },
  doneRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6 },
  doneTitle: { fontSize: 14, fontWeight: "600", color: colors.text },
  doneTime: { fontSize: 12, color: colors.textMuted },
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
