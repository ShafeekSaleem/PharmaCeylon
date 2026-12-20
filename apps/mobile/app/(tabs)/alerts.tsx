import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ownerDigestOf } from "@pharmaceylon/shared";
import { router, useIsFocused, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  Switch,
  Text,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { alertsWords as words } from "../../src/alerts/alerts.words";
import {
  alertActions,
  ALERT_CHIPS,
  alertFullText,
  alertHeadline,
  alertIcon,
  alertSummary,
  type AlertTone,
  alertTone,
  chipCount,
  decisionTargetOf,
  emptyText,
  groupByDay,
  pushNote,
  withOpened,
} from "../../src/alerts/presentation";
import { api, connection, isNetworkError, useConnection } from "../../src/api";
import { LIVE_REFRESH_MS } from "../../src/api/dashboard";
import { localDateWords, t } from "../../src/i18n";
import { appWords } from "../../src/i18n/app.words";
import {
  type AlertAction,
  alertPagesQuery,
  type AlertsView,
  changeAlert,
  markAllAlertsRead,
  type NotificationItem,
  notificationKeys,
  notificationQuery,
  notificationsQuery,
  pushPreferenceQuery,
  setPushEnabled,
} from "../../src/api/notifications";
import { pushDevice } from "../../src/push";
import { pushNoticeText } from "../../src/push/opening";
import { useScope } from "../../src/scope";
import { makeStyles, useTheme } from "../../src/theme";
import {
  FilterChip,
  Footnote,
  LoadProblem,
  OfflineBanner,
  SectionTitle,
  useWebUrl,
} from "../../src/ui/bits";
import { shortWhen } from "../../src/ui/format";
import { animateNextLayout, EnterRow, PressableRow } from "../../src/ui/motion";
import { SwipeRow } from "../../src/ui/SwipeRow";
import { ScreenHeader } from "../../src/ui/ScreenHeader";

/**
 * Alerts (M2 #398 Phase 2): the web's notification inbox for the scope picked at the top. Tap an
 * alert to open it on the web, snooze it for an hour or archive it; an alert asking for a decision
 * opens the decision screen (Phase 3). A tapped push that isn't a decision opens here, on that
 * alert (`?open=<id>`), and the switch at the top turns push alerts on or off (Phase 3 part 2).
 *
 * Dec 15: alerts are grouped by day in one card each, with an icon for what they are about, one
 * line of headline and one short line under it. Opening an alert shows its full words in place.
 */
export default function AlertsScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { ready, scopeKey } = useScope();
  const queryClient = useQueryClient();
  const [view, setView] = useState<AlertsView>("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // A tapped push opens its alert here. It shows first even when the picked branch hides it.
  const { open, notice: noticeParam } = useLocalSearchParams<{ open?: string; notice?: string }>();
  // Phone phase 2: the line after "Snooze 1 h" on a push, shown for a few seconds.
  const [notice, setNotice] = useState<string | null>(null);
  const [seenNotice, setSeenNotice] = useState<string | undefined>(undefined);
  if (noticeParam !== seenNotice) {
    setSeenNotice(noticeParam);
    if (noticeParam) setNotice(pushNoticeText(noticeParam));
  }
  useEffect(() => {
    if (!noticeParam) return;
    router.setParams({ notice: undefined });
  }, [noticeParam]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_SHOW_MS);
    return () => clearTimeout(timer);
  }, [notice]);
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const [seenOpen, setSeenOpen] = useState<string | undefined>(undefined);
  if (open !== seenOpen) {
    setSeenOpen(open);
    if (open) {
      setView("all");
      setOpenId(open);
      setPinnedId(open);
    }
  }
  // Cleared once applied, so the same push tapped again opens it again.
  useEffect(() => {
    if (open) router.setParams({ open: undefined });
  }, [open]);
  const pinned = useQuery({
    ...notificationQuery(api, pinnedId ?? ""),
    enabled: Boolean(pinnedId),
  });

  const refetchInterval = useIsFocused() ? LIVE_REFRESH_MS : false;
  const list = useInfiniteQuery({
    ...alertPagesQuery(api, scopeKey, view),
    enabled: ready,
    refetchInterval,
  });
  const firstPage = list.data?.pages[0];
  const items = list.data?.pages.flatMap((page) => page.items);
  const counts = useQuery({ ...notificationsQuery(api, scopeKey, "all"), enabled: ready });
  const summary = firstPage ?? counts.data;
  const unreachable = useConnection(connection) === "offline";
  const offline = (unreachable || isNetworkError(list.error)) && list.data !== undefined;

  const changed = () => void queryClient.invalidateQueries({ queryKey: notificationKeys.all() });
  const failed = (error: unknown) =>
    setProblem(error instanceof Error && error.message ? error.message : t(words.didntWork));

  const change = useMutation({
    mutationFn: ({ id, action }: { id: string; action: AlertAction }) =>
      changeAlert(api, id, action),
    onSuccess: (_, { action }) => {
      if (action !== "read") setOpenId(null);
      changed();
    },
    onError: failed,
  });
  const readAll = useMutation({
    mutationFn: () => markAllAlertsRead(api),
    onSuccess: changed,
    onError: failed,
  });

  // Opening an alert from a push reads it, as tapping it in the list does.
  const markedFromPush = useRef<string | null>(null);
  const pinnedItem = pinned.data;
  useEffect(() => {
    if (!pinnedItem || markedFromPush.current === pinnedItem.id) return;
    markedFromPush.current = pinnedItem.id;
    if (!pinnedItem.readAt && !pinnedItem.archivedAt) {
      change.mutate({ id: pinnedItem.id, action: "read" });
    }
  }, [pinnedItem, change]);

  const pushPreference = useQuery({ ...pushPreferenceQuery(api), enabled: ready });
  const pushOn = pushPreference.data?.pushEnabled !== false;
  const togglePush = useMutation({
    mutationFn: (on: boolean) => setPushEnabled(api, on),
    onSuccess: (saved) => queryClient.setQueryData(notificationKeys.preferences(), saved),
    onError: failed,
  });
  const note = pushNote(pushDevice.lastSetup(), pushOn);

  function toggle(item: NotificationItem) {
    setProblem(null);
    animateNextLayout();
    if (openId === item.id) {
      setOpenId(null);
      return;
    }
    setOpenId(item.id);
    if (!item.readAt && !item.archivedAt) change.mutate({ id: item.id, action: "read" });
  }

  async function refresh() {
    setRefreshing(true);
    await Promise.allSettled([list.refetch(), counts.refetch()]);
    setRefreshing(false);
  }

  const header = (
    <View style={styles.headerBlock}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chips}
      >
        {ALERT_CHIPS.map((chip) => (
          <FilterChip
            key={chip.view}
            label={chip.label}
            count={chipCount(chip.view, summary)}
            selected={view === chip.view}
            onPress={() => {
              setView(chip.view);
              setOpenId(null);
            }}
          />
        ))}
      </ScrollView>
      {pushPreference.data ? (
        <View style={styles.pushRow}>
          <View style={styles.pushText}>
            <Text style={styles.pushLabel}>{t(words.pushLabel)}</Text>
            {note ? <Text style={styles.pushNote}>{note}</Text> : null}
          </View>
          <Switch
            accessibilityLabel={t(words.pushLabel)}
            value={togglePush.isPending ? togglePush.variables : pushOn}
            disabled={togglePush.isPending}
            onValueChange={(on) => {
              setProblem(null);
              togglePush.mutate(on);
            }}
            trackColor={{ true: colors.accent }}
          />
        </View>
      ) : null}
      {offline ? <OfflineBanner at={list.dataUpdatedAt} /> : null}
      {problem ? <Text style={styles.problem}>{problem}</Text> : null}
      {notice ? (
        <Text style={styles.notice} accessibilityLiveRegion="polite">
          {notice}
        </Text>
      ) : null}
    </View>
  );

  return (
    <View style={styles.root}>
      <ScreenHeader
        title={t(appWords.tabAlerts)}
        status={
          summary && summary.unread > 0 ? (
            <Pressable
              accessibilityRole="button"
              disabled={readAll.isPending}
              onPress={() => {
                setProblem(null);
                readAll.mutate();
              }}
              style={styles.readAll}
            >
              <Text style={styles.link}>{t(words.markAllRead)}</Text>
            </Pressable>
          ) : null
        }
      />
      {!ready || (list.isPending && !list.error) ? (
        <>
          <View style={styles.pad}>{header}</View>
          <ActivityIndicator color={colors.accent} style={styles.loading} />
        </>
      ) : !items ? (
        <>
          <View style={styles.pad}>{header}</View>
          <LoadProblem
            message={
              list.error instanceof Error && list.error.message
                ? list.error.message
                : t(words.loadFailed)
            }
            onRetry={() => void refresh()}
          />
        </>
      ) : (
        <FlatList
          data={listEntries(withOpened(items, openId === pinnedId ? pinned.data : undefined))}
          keyExtractor={(entry) => entry.key}
          ListHeaderComponent={header}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void refresh()}
              colors={[colors.accent]}
            />
          }
          renderItem={({ item: entry }) =>
            entry.type === "day" ? (
              <View style={styles.dayTitle}>
                <SectionTitle>{entry.label}</SectionTitle>
              </View>
            ) : (
              <EnterRow index={entry.index}>
                <AlertRow
                  item={entry.item}
                  first={entry.first}
                  last={entry.last}
                  open={openId === entry.item.id}
                  busy={change.isPending && change.variables?.id === entry.item.id}
                  onToggle={() => toggle(entry.item)}
                  onAction={(action) => {
                    setProblem(null);
                    animateNextLayout();
                    change.mutate({ id: entry.item.id, action });
                  }}
                />
              </EnterRow>
            )
          }
          ListEmptyComponent={<Text style={styles.empty}>{emptyText(view)}</Text>}
          ListFooterComponent={
            <>
              {list.hasNextPage ? (
                <Pressable
                  accessibilityRole="button"
                  style={styles.older}
                  disabled={list.isFetchingNextPage}
                  onPress={() => void list.fetchNextPage()}
                >
                  {list.isFetchingNextPage ? (
                    <ActivityIndicator color={colors.accent} />
                  ) : (
                    <Text style={styles.link}>
                      {t(words.showOlder, {
                        count: (firstPage?.filteredTotal ?? 0) - items.length,
                      })}
                    </Text>
                  )}
                </Pressable>
              ) : null}
              <Footnote text={t(words.footnote)} />
            </>
          }
        />
      )}
    </View>
  );
}

type ListEntry =
  | { type: "day"; key: string; label: string }
  | {
      type: "alert";
      key: string;
      item: NotificationItem;
      first: boolean;
      last: boolean;
      index: number;
    };

/** The list as day headings and rows; each day's rows draw as one card. */
function listEntries(items: NotificationItem[]): ListEntry[] {
  const entries: ListEntry[] = [];
  let index = 0;
  for (const day of groupByDay(items)) {
    entries.push({ type: "day", key: `day:${day.key}`, label: day.label });
    day.items.forEach((item, i) => {
      entries.push({
        type: "alert",
        key: item.id,
        item,
        first: i === 0,
        last: i === day.items.length - 1,
        index: index++,
      });
    });
  }
  return entries;
}

function AlertRow({
  item,
  first,
  last,
  open,
  busy,
  onToggle,
  onAction,
}: {
  item: NotificationItem;
  first: boolean;
  last: boolean;
  open: boolean;
  busy: boolean;
  onToggle: () => void;
  onAction: (action: AlertAction) => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const unread = !item.readAt && !item.archivedAt;
  const headline = alertHeadline(item);
  const summary = alertSummary(item);
  const actions = alertActions(item);
  const url = useWebUrl(item.actionHref);
  const decision = item.archivedAt ? null : decisionTargetOf(item);
  // Phone plan Phase 3: a morning or day-close summary opens on the phone, not the web.
  const digest = ownerDigestOf(item.metadata);
  const tone = alertTone(item);
  const tint = useToneColors(tone);

  return (
    <View
      style={[
        styles.row,
        first && styles.rowFirst,
        last && styles.rowLast,
        !first && styles.rowDivider,
      ]}
    >
      <SwipeRow
        enabled={!open && !busy}
        left={
          actions.snooze
            ? { ...SNOOZE_SWIPE, label: t(words.snooze), onAction: () => onAction("snooze") }
            : undefined
        }
        right={
          actions.archive
            ? { ...ARCHIVE_SWIPE, label: t(words.archive), onAction: () => onAction("archive") }
            : actions.restore
              ? { ...RESTORE_SWIPE, label: t(words.restore), onAction: () => onAction("restore") }
              : undefined
        }
        style={[first && styles.rowTopFirst, last && !open && styles.rowTopLast]}
      >
        <PressableRow
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={`${unread ? `${t(words.unread)} ` : ""}${headline}. ${summary}`}
          onPress={onToggle}
          style={[styles.rowTop, first && styles.rowTopFirst, last && !open && styles.rowTopLast]}
        >
          <View style={[styles.icon, { backgroundColor: tint.bg }]}>
            <Feather name={alertIcon(item)} size={18} color={tint.ink} />
          </View>
          <View style={styles.rowText}>
            <View style={styles.lineOne}>
              <Text style={[styles.rowTitle, unread && styles.rowTitleUnread]} numberOfLines={1}>
                {headline}
              </Text>
              <Text style={styles.when}>{localDateWords(shortWhen(item.createdAt))}</Text>
            </View>
            <View style={styles.lineTwo}>
              <Text style={styles.rowBody} numberOfLines={1}>
                {summary}
              </Text>
              {unread ? <View style={styles.dot} accessibilityElementsHidden /> : null}
            </View>
          </View>
        </PressableRow>
      </SwipeRow>
      {open ? (
        <View style={styles.opened}>
          <Text style={styles.fullText}>{alertFullText(item)}</Text>
          <View style={styles.rowActions}>
            {busy ? <ActivityIndicator color={colors.accent} /> : null}
            {decision ? (
              <PressableRow
                feel="button"
                accessibilityRole="button"
                style={[styles.action, styles.actionFilled]}
                onPress={() =>
                  router.push({
                    pathname: "/decide",
                    params: {
                      kind: decision.kind,
                      id: decision.entityId,
                      branch: decision.branchId,
                    },
                  })
                }
              >
                <Text style={styles.actionFilledText}>{t(words.reviewAndDecide)}</Text>
              </PressableRow>
            ) : digest ? (
              <PressableRow
                feel="button"
                accessibilityRole="button"
                style={[styles.action, styles.actionFilled]}
                onPress={() =>
                  router.push({
                    pathname: "/digest",
                    params: { kind: digest.kind, date: digest.dateKey },
                  })
                }
              >
                <Text style={styles.actionFilledText}>{t(words.openSummary)}</Text>
              </PressableRow>
            ) : url ? (
              <PressableRow
                feel="button"
                accessibilityRole="link"
                style={[styles.action, styles.actionFilled]}
                onPress={() => void Linking.openURL(url)}
              >
                <Text style={styles.actionFilledText}>{item.actionLabel || t(words.open)}</Text>
              </PressableRow>
            ) : null}
            {actions.snooze ? (
              <ActionButton
                label={t(words.snooze)}
                disabled={busy}
                onPress={() => onAction("snooze")}
              />
            ) : null}
            {actions.archive ? (
              <ActionButton
                label={t(words.archive)}
                disabled={busy}
                onPress={() => onAction("archive")}
              />
            ) : null}
            {actions.restore ? (
              <ActionButton
                label={t(words.restore)}
                disabled={busy}
                onPress={() => onAction("restore")}
              />
            ) : null}
          </View>
        </View>
      ) : null}
    </View>
  );
}

/** How long the line after a snooze from a push stays (phone phase 2). */
const NOTICE_SHOW_MS = 6_000;

// Swipe right to snooze, left to archive (Dec 15 mockups, option 3). Each label is put in when
// the row draws, in the language chosen then.
const SNOOZE_SWIPE = { icon: "clock", tone: "warn" } as const;
const ARCHIVE_SWIPE = { icon: "archive", tone: "plain" } as const;
const RESTORE_SWIPE = { icon: "rotate-ccw", tone: "plain" } as const;

/** The icon's circle and ink for each tone, in the theme in use. */
function useToneColors(tone: AlertTone): { bg: string; ink: string } {
  const { colors, palette, tones } = useTheme();
  switch (tone) {
    case "decide":
      return { bg: palette.accentSoft, ink: colors.accent };
    case "critical":
      return { bg: tones.dangerBg, ink: tones.dangerInk };
    case "warning":
      return { bg: tones.warnBg, ink: tones.warnInk };
    default:
      return { bg: palette.info, ink: colors.textMuted };
  }
}

function ActionButton({
  label,
  disabled,
  onPress,
}: {
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();
  return (
    <PressableRow
      feel="button"
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[styles.action, disabled && styles.dim]}
    >
      <Text style={styles.actionText}>{label}</Text>
    </PressableRow>
  );
}

const useStyles = makeStyles(({ colors, palette }) => ({
  root: { flex: 1, backgroundColor: colors.canvas },
  pad: { padding: 16 },
  headerBlock: { gap: 12, paddingBottom: 12 },
  chips: { gap: 8, paddingVertical: 2 },
  pushRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: 12,
    backgroundColor: colors.surface,
  },
  pushText: { flex: 1, gap: 2 },
  pushLabel: { fontSize: 15, fontWeight: "500", color: colors.text },
  pushNote: { fontSize: 13, color: colors.textMuted, lineHeight: 18 },
  loading: { marginTop: 48 },
  list: { padding: 16, paddingBottom: 8 },
  readAll: { minHeight: 40, justifyContent: "center" },
  link: { fontSize: 14, fontWeight: "600", color: colors.accent },
  older: { minHeight: 48, alignItems: "center", justifyContent: "center", marginTop: 8 },
  problem: { fontSize: 14, color: palette.danger, lineHeight: 20 },
  notice: { fontSize: 14, fontWeight: "600", color: colors.accent, lineHeight: 20 },
  dayTitle: { paddingTop: 4, paddingBottom: 8 },
  row: {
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
    marginBottom: 12,
  },
  rowDivider: { borderTopWidth: 1, borderTopColor: colors.line },
  rowTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    // Covers the swipe action underneath until the row moves.
    backgroundColor: colors.surface,
  },
  rowTopFirst: { borderTopLeftRadius: 15, borderTopRightRadius: 15 },
  rowTopLast: { borderBottomLeftRadius: 15, borderBottomRightRadius: 15 },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  rowText: { flex: 1, gap: 2 },
  lineOne: { flexDirection: "row", alignItems: "baseline", gap: 8 },
  lineTwo: { flexDirection: "row", alignItems: "center", gap: 8 },
  rowTitle: { flex: 1, fontSize: 15, color: colors.text, lineHeight: 20 },
  rowTitleUnread: { fontWeight: "600" },
  rowBody: { flex: 1, fontSize: 13, color: colors.textMuted, lineHeight: 18 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accent },
  when: { fontSize: 12, color: colors.textMuted },
  opened: { paddingLeft: 66, paddingRight: 14, paddingBottom: 14, gap: 10 },
  fullText: { fontSize: 14, color: colors.text, lineHeight: 20 },
  rowActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
  },
  action: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: palette.field,
    justifyContent: "center",
    backgroundColor: colors.surface,
  },
  actionFilled: { backgroundColor: colors.accent, borderColor: colors.accent },
  actionFilledText: { fontSize: 14, fontWeight: "600", color: colors.accentInk },
  actionText: { fontSize: 14, fontWeight: "600", color: colors.text },
  dim: { opacity: 0.6 },
  empty: { fontSize: 15, color: colors.textMuted, textAlign: "center", paddingVertical: 32 },
}));
