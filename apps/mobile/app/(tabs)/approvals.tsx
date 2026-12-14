import { Feather } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { router, useIsFocused } from "expo-router";
import { useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from "react-native";
import { api, isNetworkError } from "../../src/api";
import { dailyWorkQuery, LIVE_REFRESH_MS, type WorkSource } from "../../src/api/dashboard";
import { type DecidedEntry, useDecidedRecently } from "../../src/approvals/decided";
import { KIND_WORDS } from "../../src/approvals/decisions";
import {
  APPROVAL_CHIPS,
  type ApprovalChip,
  type ApprovalRow,
  chipCounts,
  filterRows,
  splitApprovals,
  waitingSummary,
  waitingText,
  webOnlyText,
} from "../../src/approvals/presentation";
import { useBlockScreenshots } from "../../src/privacy/screen-capture";
import { useScope } from "../../src/scope";
import { makeStyles, useTheme } from "../../src/theme";
import {
  useCardStyle,
  FilterChip,
  Footnote,
  LoadProblem,
  SectionTitle,
  UpdatedLabel,
  useNow,
} from "../../src/ui/bits";
import { clockText } from "../../src/ui/format";
import { ScreenHeader } from "../../src/ui/ScreenHeader";

/**
 * Approvals (M2 #398 Phase 3): refunds, purchase orders, transfers and write-offs waiting for
 * this person, for the branch picked or every branch. A card opens the decision screen, where
 * Approve asks for the phone's fingerprint, face or PIN first. Other approvals stay on the web.
 */
export default function ApprovalsScreen() {
  const styles = useStyles();
  const { colors, tones } = useTheme();
  // Approval screens show amounts and names; keep them out of screenshots (Phase 4).
  useBlockScreenshots("approvals");
  const { ready, workSource, overview } = useScope();
  const [chip, setChip] = useState<ApprovalChip>("all");
  const [refreshing, setRefreshing] = useState(false);
  const now = useNow();
  const decided = useDecidedRecently();

  const source: WorkSource = workSource ?? { kind: "branch", branchId: "" };
  const work = useQuery({
    ...dailyWorkQuery(api, source, "approvals"),
    enabled: ready && workSource !== null,
    refetchInterval: useIsFocused() ? LIVE_REFRESH_MS : false,
  });

  const data = work.data;
  const offline = isNetworkError(work.error) && data !== undefined;
  const decidedIds = new Set(decided.map((entry) => entry.entityId));
  const split = data ? splitApprovals(data.items, source) : { rows: [], webOnly: 0 };
  // A decision made here leaves the list at once, before the next read confirms it.
  const waiting = split.rows.filter((row) => !decidedIds.has(row.target.entityId));
  const counts = chipCounts(waiting);
  const shown = filterRows(waiting, chip);
  const webOnly = webOnlyText(split.webOnly);

  async function refresh() {
    setRefreshing(true);
    await work.refetch();
    setRefreshing(false);
  }

  function open(row: ApprovalRow) {
    router.push({
      pathname: "/decide",
      params: {
        kind: row.target.kind,
        id: row.target.entityId,
        branch: row.target.branchId,
        ...(row.item.requester?.name ? { who: row.item.requester.name } : {}),
      },
    });
  }

  const header = (
    <View style={styles.headerBlock}>
      {data ? <Text style={styles.subtitle}>{waitingSummary(waiting, now)}</Text> : null}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chips}
      >
        {APPROVAL_CHIPS.map((option) => (
          <FilterChip
            key={option.chip}
            label={option.label}
            count={data ? counts[option.chip] : undefined}
            selected={chip === option.chip}
            onPress={() => setChip(option.chip)}
          />
        ))}
      </ScrollView>
      {offline ? (
        <View style={styles.offline}>
          <Feather name="wifi-off" size={18} color={tones.warnInk} />
          <Text style={styles.offlineText}>
            Offline. You can read requests, but approving needs a connection.
          </Text>
        </View>
      ) : null}
    </View>
  );

  return (
    <View style={styles.root}>
      <ScreenHeader
        title="Approvals"
        status={data ? <UpdatedLabel at={work.dataUpdatedAt} /> : null}
      />
      {!ready || (work.isPending && !work.error) ? (
        <View style={styles.pad}>
          {header}
          <ActivityIndicator color={colors.accent} style={styles.loading} />
        </View>
      ) : !data ? (
        <View style={styles.pad}>
          {header}
          <LoadProblem
            message={
              work.error instanceof Error && work.error.message
                ? work.error.message
                : "Couldn't load approvals."
            }
            onRetry={() => void refresh()}
          />
        </View>
      ) : (
        <FlatList
          data={shown}
          keyExtractor={(row) => row.item.id}
          ListHeaderComponent={header}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void refresh()}
              colors={[colors.accent]}
            />
          }
          renderItem={({ item: row }) => (
            <ApprovalCard row={row} now={now} showBranch={overview} onOpen={() => open(row)} />
          )}
          ItemSeparatorComponent={() => <View style={styles.gap} />}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Feather name="check-circle" size={28} color={colors.accent} />
              <Text style={styles.emptyText}>Nothing waiting here. You&apos;re all caught up.</Text>
            </View>
          }
          ListFooterComponent={
            <View style={styles.footer}>
              {decided.length ? (
                <>
                  <SectionTitle>Decided just now</SectionTitle>
                  {decided.map((entry) => (
                    <DecidedRow key={entry.entityId} entry={entry} />
                  ))}
                </>
              ) : null}
              {webOnly ? <Footnote text={webOnly} path="/dashboard?filter=approvals" /> : null}
            </View>
          }
        />
      )}
    </View>
  );
}

function ApprovalCard({
  row,
  now,
  showBranch,
  onOpen,
}: {
  row: ApprovalRow;
  now: number;
  showBranch: boolean;
  onOpen: () => void;
}) {
  const cardStyle = useCardStyle();
  const styles = useStyles();
  const { colors } = useTheme();
  const words = KIND_WORDS[row.target.kind];
  const wait = waitingText(row.item.createdAt, now);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${words.label} ${row.item.reference}. ${row.item.title}. ${wait.text}`}
      onPress={onOpen}
      style={[cardStyle, styles.card]}
    >
      <View style={styles.cardTop}>
        <View style={styles.icon}>
          <Feather name={words.icon} size={18} color={colors.accent} />
        </View>
        <View style={styles.cardTitles}>
          <Text style={styles.kind}>{words.label}</Text>
          <Text style={styles.reference}>{row.item.reference}</Text>
        </View>
        <Feather name="chevron-right" size={20} color={colors.textMuted} />
      </View>
      <Text style={styles.summary} numberOfLines={2}>
        {row.item.detail || row.item.title}
      </Text>
      <View style={styles.metaRow}>
        {showBranch && row.item.branchName ? (
          <View style={styles.meta}>
            <Feather name="map-pin" size={14} color={colors.textMuted} />
            <Text style={styles.metaText}>{row.item.branchName}</Text>
          </View>
        ) : row.item.requester ? (
          <Text style={styles.metaText}>Raised by {row.item.requester.name}</Text>
        ) : (
          <View />
        )}
        <Text style={[styles.metaText, wait.long && styles.longWait]}>{wait.text}</Text>
      </View>
    </Pressable>
  );
}

function DecidedRow({ entry }: { entry: DecidedEntry }) {
  const styles = useStyles();
  const { palette } = useTheme();
  const approved = entry.outcome === "approved";
  return (
    <View style={styles.decided}>
      <Feather
        name={approved ? "check-circle" : "x-circle"}
        size={18}
        color={approved ? palette.success : palette.danger}
      />
      <Text style={styles.decidedText} numberOfLines={1}>
        {entry.subject}
      </Text>
      <Text style={styles.metaText}>
        {approved ? "Approved" : "Rejected"} {clockText(entry.at)}
      </Text>
    </View>
  );
}

const useStyles = makeStyles(({ colors, palette, tones }) => ({
  root: { flex: 1, backgroundColor: colors.canvas },
  pad: { padding: 16 },
  headerBlock: { gap: 12, paddingBottom: 12 },
  subtitle: { fontSize: 14, color: colors.textMuted },
  chips: { gap: 8, paddingVertical: 2 },
  loading: { marginTop: 48 },
  list: { padding: 16 },
  gap: { height: 10 },
  card: { gap: 8, marginTop: 0 },
  cardTop: { flexDirection: "row", alignItems: "center", gap: 10 },
  icon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: palette.accentSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  cardTitles: { flex: 1, flexDirection: "row", alignItems: "baseline", gap: 8, flexWrap: "wrap" },
  kind: { fontSize: 16, fontWeight: "600", color: colors.text },
  reference: { fontFamily: "monospace", fontSize: 13, color: colors.textMuted },
  summary: { fontSize: 14, color: colors.text, lineHeight: 20 },
  metaRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  meta: { flexDirection: "row", alignItems: "center", gap: 6 },
  metaText: { fontSize: 13, color: colors.textMuted },
  longWait: { color: tones.warnInk, fontWeight: "500" },
  offline: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    backgroundColor: tones.warnBg,
    borderColor: tones.warnLine,
  },
  offlineText: { flex: 1, fontSize: 14, color: tones.warnInk, lineHeight: 20 },
  empty: { alignItems: "center", gap: 10, paddingVertical: 40 },
  emptyText: { fontSize: 15, color: colors.textMuted, textAlign: "center" },
  footer: { gap: 10, paddingTop: 16 },
  decided: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  decidedText: { flex: 1, fontSize: 14, color: colors.text },
}));
