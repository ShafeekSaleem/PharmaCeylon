import { Feather } from "@expo/vector-icons";
import { type DailyWorkItem, type DailyWorkResponse } from "@pharmaceylon/shared";
import { useQuery } from "@tanstack/react-query";
import { useIsFocused } from "expo-router";
import { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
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
  useCardStyle,
  FilterChip,
  Footnote,
  LoadProblem,
  OfflineBanner,
  Pill,
  SectionTitle,
  UpdatedLabel,
} from "../../src/ui/bits";
import { ScreenHeader } from "../../src/ui/ScreenHeader";
import {
  cardAction,
  dueLabel,
  groupByCategory,
  WORK_CHIPS,
  type WorkChipFilter,
} from "../../src/work/presentation";
import { WorkItemSheet } from "../../src/work/WorkItemSheet";

type Opened = { id: string; mode: "details" | "assign" | "escalate" };

/**
 * Daily work (M2 #398 Phase 2): the same task list as the web's Daily work, for the branch picked
 * or every branch. Tasks can be assigned or escalated here; the work itself is done on the web or
 * at the counter.
 */
export default function DailyWorkScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { ready, workSource, overview } = useScope();
  const [filter, setFilter] = useState<WorkChipFilter>("all");
  const [opened, setOpened] = useState<Opened | null>(null);
  const [refreshing, setRefreshing] = useState(false);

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
  const sections = data ? groupByCategory(data.items) : [];
  const openedItem = opened ? (data?.items.find((item) => item.id === opened.id) ?? null) : null;

  async function refresh() {
    setRefreshing(true);
    await Promise.allSettled([work.refetch(), all.refetch()]);
    setRefreshing(false);
  }

  const header = (
    <View style={styles.headerBlock}>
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
          renderSectionHeader={({ section }) => <SectionTitle>{section.title}</SectionTitle>}
          renderItem={({ item }) => (
            <WorkCard
              item={item}
              data={data}
              showBranch={overview}
              onOpen={(mode) => setOpened({ id: item.id, mode })}
            />
          )}
          ItemSeparatorComponent={() => <View style={styles.gap} />}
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

function WorkCard({
  item,
  data,
  showBranch,
  onOpen,
}: {
  item: DailyWorkItem;
  data: DailyWorkResponse;
  showBranch: boolean;
  onOpen: (mode: "details" | "assign" | "escalate") => void;
}) {
  const cardStyle = useCardStyle();
  const styles = useStyles();
  const { colors } = useTheme();
  const due = dueLabel(item, data.asOf, data.timezone);
  const action = cardAction(item);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${item.title} ${item.reference}`}
      onPress={() => onOpen("details")}
      style={[cardStyle, styles.card]}
    >
      <View style={styles.titleRow}>
        <Text style={styles.title}>{item.title}</Text>
        <Text style={styles.reference}>{item.reference}</Text>
      </View>
      {item.detail ? (
        <Text style={styles.detail} numberOfLines={2}>
          {item.detail}
        </Text>
      ) : null}
      {showBranch && item.branchName ? (
        <View style={styles.meta}>
          <Feather name="map-pin" size={14} color={colors.textMuted} />
          <Text style={styles.metaText}>{item.branchName}</Text>
        </View>
      ) : null}
      <View style={styles.bottomRow}>
        {due.tone === "plain" ? (
          <Text style={styles.metaText}>{due.text}</Text>
        ) : (
          <Pill tone={due.tone} text={due.text} />
        )}
        {action === "counter" ? (
          <View style={styles.meta}>
            <Feather name="monitor" size={14} color={colors.textMuted} />
            <Text style={styles.metaText}>Done at the counter</Text>
          </View>
        ) : action ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => onOpen(action)}
            style={styles.smallButton}
          >
            <Text style={styles.smallButtonText}>
              {action === "assign" ? "Assign" : "Escalate"}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </Pressable>
  );
}

function ListFooter({ data }: { data: DailyWorkResponse }) {
  const more = data.truncated || data.total > data.items.length;
  return (
    <Footnote
      text={
        more
          ? `Showing ${data.items.length} of ${data.total} tasks. The rest are in Daily work on the web.`
          : "Tasks are done on the web or at the counter. Here you can assign or escalate them."
      }
      path="/dashboard"
    />
  );
}

const useStyles = makeStyles(({ colors }) => ({
  root: { flex: 1, backgroundColor: colors.canvas },
  headerBlock: { gap: 12, paddingBottom: 4 },
  chips: { gap: 8, paddingVertical: 2 },
  loading: { marginTop: 48 },
  list: { padding: 16, gap: 0 },
  gap: { height: 10 },
  card: { gap: 6, marginTop: 0 },
  titleRow: { flexDirection: "row", alignItems: "baseline", gap: 8, flexWrap: "wrap" },
  title: { fontSize: 16, fontWeight: "600", color: colors.text, flexShrink: 1 },
  reference: { fontFamily: "monospace", fontSize: 13, color: colors.textMuted },
  detail: { fontSize: 14, color: colors.textMuted, lineHeight: 20 },
  meta: { flexDirection: "row", alignItems: "center", gap: 6 },
  metaText: { fontSize: 13, color: colors.textMuted },
  bottomRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 4,
    gap: 8,
  },
  smallButton: {
    minHeight: 36,
    paddingHorizontal: 16,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: colors.accent,
    justifyContent: "center",
  },
  smallButtonText: { fontSize: 14, fontWeight: "600", color: colors.accent },
  empty: { fontSize: 15, color: colors.textMuted, textAlign: "center", paddingVertical: 32 },
}));
