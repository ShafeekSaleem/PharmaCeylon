import { Feather } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { router, useIsFocused } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, FlatList, RefreshControl, ScrollView, Text, View } from "react-native";
import { api, isNetworkError } from "../../src/api";
import { dailyWorkQuery, LIVE_REFRESH_MS, type WorkSource } from "../../src/api/dashboard";
import { type DecidedEntry, useDecidedRecently } from "../../src/approvals/decided";
import { KIND_WORDS } from "../../src/approvals/decisions";
import {
  APPROVAL_CHIPS,
  type ApprovalChip,
  approvalDetail,
  approvalFigure,
  type ApprovalRow,
  approvalWho,
  chipCounts,
  filterRows,
  longWaitCount,
  splitApprovals,
  waitingSummary,
  waitingText,
  webOnlyText,
} from "../../src/approvals/presentation";
import { useBlockScreenshots } from "../../src/privacy/screen-capture";
import { useScope } from "../../src/scope";
import { makeStyles, useTheme } from "../../src/theme";
import {
  FilterChip,
  Footnote,
  LoadProblem,
  Pill,
  SectionTitle,
  UpdatedLabel,
  useNow,
} from "../../src/ui/bits";
import { clockText } from "../../src/ui/format";
import { EnterRow, PressableRow } from "../../src/ui/motion";
import { ScreenHeader } from "../../src/ui/ScreenHeader";

/**
 * Approvals (M2 #398 Phase 3): refunds, purchase orders, transfers and write-offs waiting for
 * this person, for the branch picked or every branch. A row opens the decision screen, where
 * Approve asks for the phone's fingerprint, face or PIN first. Other approvals stay on the web.
 *
 * Dec 15: the requests are compact rows in one card, with the amount (or units) on the right and
 * who raised it under the kind, and a summary at the top with how many have waited a day.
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
      {data ? <WaitingSummary rows={waiting} now={now} /> : null}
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
          renderItem={({ item: row, index }) => (
            <EnterRow index={index}>
              <ApprovalListRow
                row={row}
                now={now}
                showBranch={overview}
                first={index === 0}
                last={index === shown.length - 1}
                onOpen={() => open(row)}
              />
            </EnterRow>
          )}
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

function WaitingSummary({ rows, now }: { rows: ApprovalRow[]; now: number }) {
  const styles = useStyles();
  const long = longWaitCount(rows, now);
  return (
    <View style={styles.summaryCard}>
      <View style={styles.summaryText}>
        <Text style={styles.summaryCount}>
          {rows.length ? `${rows.length} waiting` : "Nothing waiting"}
        </Text>
        {rows.length ? <Text style={styles.subtitle}>{waitingSummary(rows, now)}</Text> : null}
      </View>
      {long > 0 ? <Pill tone="warn" icon="clock" text={`${long} over a day`} /> : null}
    </View>
  );
}

function ApprovalListRow({
  row,
  now,
  showBranch,
  first,
  last,
  onOpen,
}: {
  row: ApprovalRow;
  now: number;
  showBranch: boolean;
  first: boolean;
  last: boolean;
  onOpen: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const words = KIND_WORDS[row.target.kind];
  const wait = waitingText(row.item.createdAt, now);
  const figure = approvalFigure(row.item);
  const detail = approvalDetail(row.item);
  const who = approvalWho(row.item, showBranch);
  return (
    <PressableRow
      accessibilityRole="button"
      accessibilityLabel={[`${words.label} ${row.item.reference}`, figure, detail, who, wait.text]
        .filter(Boolean)
        .join(". ")}
      onPress={onOpen}
      style={[
        styles.row,
        first && styles.rowFirst,
        last && styles.rowLast,
        !first && styles.rowDivider,
      ]}
    >
      <View style={styles.icon}>
        <Feather name={words.icon} size={18} color={colors.accent} />
      </View>
      <View style={styles.rowText}>
        <View style={styles.lineOne}>
          <Text style={styles.kind} numberOfLines={1}>
            {words.label} <Text style={styles.reference}>{row.item.reference}</Text>
          </Text>
          {figure ? <Text style={styles.figure}>{figure}</Text> : null}
        </View>
        {detail ? (
          <Text style={styles.detail} numberOfLines={1}>
            {detail}
          </Text>
        ) : null}
        <View style={styles.lineOne}>
          <Text style={styles.metaText} numberOfLines={1}>
            {who}
          </Text>
          <Text style={[styles.metaText, wait.long && styles.longWait]}>{wait.text}</Text>
        </View>
      </View>
    </PressableRow>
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
  summaryCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  summaryText: { flex: 1, gap: 2 },
  summaryCount: { fontSize: 18, fontWeight: "700", color: colors.text },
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
  rowLast: { borderBottomWidth: 1, borderBottomLeftRadius: 16, borderBottomRightRadius: 16 },
  rowDivider: { borderTopWidth: 1, borderTopColor: colors.line },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: palette.accentSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  rowText: { flex: 1, gap: 2 },
  lineOne: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 8,
  },
  kind: { flexShrink: 1, fontSize: 15, fontWeight: "600", color: colors.text },
  reference: { fontFamily: "monospace", fontSize: 12, fontWeight: "400", color: colors.textMuted },
  figure: { fontSize: 15, fontWeight: "600", color: colors.text, fontVariant: ["tabular-nums"] },
  detail: { fontSize: 13, color: colors.text, lineHeight: 18 },
  metaText: { flexShrink: 1, fontSize: 12, color: colors.textMuted },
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
